# Google Cloud Logging → AppInsight Entegrasyonu

## Vizyon

Kullanıcının mobil uygulama içi hareketleri (SDK screen events) **+** backend'de kayıt altına alınan web servis hataları ve satın alma akışı adımları (Google Cloud Logging), **aynı deviceId üzerinden birleştirilip** funnel engine'e beslenecek. Böylece örneğin "kullanıcı ödeme adımında hata aldı → 3 saniye sonra banner göster" gibi karma senaryolar mümkün olacak.

---

## Mevcut Mimari (Baseline)

```
[iOS SDK] ──WS──► [Backend :3001]
                      │
                   Redis Stream
                   events:{appId}
                      │
                   [funnelMatcher]──► [insightEngine]──► WS push ──► SDK
```

**Funnel step kaynağı:** yalnızca SDK screen events (appeared / disappeared / dwell)

---

## Hedef Mimari

```
[iOS SDK] ──WS──► [Backend :3001]
                      │
           ┌──────────┴──────────┐
      Redis Stream           Redis Stream
      events:{appId}         ext_events:{appId}
      (SDK ekran)            (GCL dış event)
           └──────────┬──────────┘
                  [funnelMatcher]
                  (her iki stream'i dinler)
                      │
                  [insightEngine]──► WS push ──► SDK

[Google Cloud Logging]
    └─► Log Router Sink
            └─► Pub/Sub Topic: appinsight-events
                    └─► [Backend: Pub/Sub Subscriber]
                              └─► ext_events:{appId}
```

**Yeni Redis Key:**
```
active_event_types:{appId}   — aktif GCL event tipi seti (SET), 60s TTL, gclBridge cache'i
```

---

## Faz Planı

---

### FAZ 1 — GCP Altyapısı & Pipeline (Backend Only)

**Tahmini süre:** 1-2 gün  
**Bağımlılık:** GCP proje erişimi, `@google-cloud/pubsub` paketi

#### 1.1 GCP Tarafı Kurulum (Manuel, Bir Kez)

```
GCL → Log Router → Pub/Sub Topic
```

- GCL'de Log Router Sink oluştur:
  - Hedef: Pub/Sub topic `projects/{PROJECT}/topics/appinsight-events`
  - Filtre: `jsonPayload.device_id!=""` (deviceId olan tüm loglar)
  - Daha spesifik filtre örneği:
    ```
    jsonPayload.event_type=("purchase_step" OR "payment_error" OR "api_error")
    AND jsonPayload.device_id!=""
    ```
- Pub/Sub Subscription oluştur: `appinsight-events-sub` (pull mode)

#### 1.2 Backend: Yeni Servis — `gclBridge.ts`

`backend/src/services/gclBridge.ts`

```typescript
interface GclEvent {
  appId: string          // GCL logName ya da jsonPayload.app_id'den çözülür
  deviceId: string       // jsonPayload.device_id
  eventType: string      // jsonPayload.event_type  ("payment_error", "purchase_step_1" vs.)
  properties: Record<string, unknown>  // jsonPayload.*
  ts: number             // timestamp ms
}
```

**Sorumluluklar:**
1. Pub/Sub'dan mesaj çek (pull subscription, her 1s)
2. GCL log formatını `GclEvent`'e normalize et
3. `appId` → deviceId eşleştirmesi: `devices` tablosundaki `deviceId` ile eşleş (zaten aynı)
4. `redis.xadd('ext_events:{appId}', ...)` — mevcut stream formatına yaz
5. Mesajı acknowledge et

#### 1.3 Backend: `ext_events` Stream Format

Stream field'ları (mevcut `events:{appId}` ile aynı tip):

| Field | Değer |
|-------|-------|
| `source` | `gcl` |
| `device_id` | deviceId |
| `session_id` | `""` (GCL'den session bilgisi yok) |
| `screen` | `""` (ekran yok, event bazlı) |
| `event` | `payment_error` / `purchase_step_completed` vb. |
| `event_name` | orijinal GCL event type (uzun format) |
| `ts` | Unix ms |
| `duration` | `0` |
| `platform` | GCL'deki platform alanı |
| `props` | `{"amount": 1500, "errorCode": "TIMEOUT", ...}` JSON |

#### 1.4 Backend: `startGclBridge(appIds)` Worker

`backend/src/workers/gclBridge.ts`

- `startFunnelMatcher` / `startEventProcessor` gibi `index.ts`'den başlatılır
- Her 1000ms'de Pub/Sub'dan max 100 mesaj çeker
- Normalize → `ext_events:{appId}` stream'e yaz → ack
- Hata olursa nack (retry Pub/Sub'a döner)

**Konfigürasyon (`.env`):**
```env
GCL_ENABLED=true
GCL_PROJECT_ID=your-gcp-project
GCL_SUBSCRIPTION=appinsight-events-sub
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
```

---

### FAZ 2 — Funnel Engine Genişletme

**Tahmini süre:** 1 gün

#### 2.1 Funnel Step Schema Güncelleme

`backend/src/shared/types/engine.types.ts`

```typescript
interface FunnelStep {
  order: number
  screen: string          // SDK event için ekran adı; external event için ""
  matchType: 'exact' | 'prefix' | 'regex'
  source?: 'sdk' | 'external'   // YENİ — default: 'sdk'
  conditions?: {
    minDurationMs?: number
    eventType?: string     // SDK: 'appeared'|'dwell'; GCL: 'payment_error' vb.
    eventName?: string     // YENİ — GCL event_type tam adı
    properties?: Record<string, unknown>  // YENİ — property filter (exact match)
  }
  timeoutMs?: number
}
```

#### 2.2 funnelMatcher: ext_events Stream'ini Dinle

`backend/src/workers/funnelMatcher.ts`

```typescript
// Mevcut:
const streamKeys = appIds.map(id => `events:${id}`)

// Yeni:
const sdkStreamKeys  = appIds.map(id => `events:${id}`)
const extStreamKeys  = appIds.map(id => `ext_events:${id}`)
const allStreamKeys  = [...sdkStreamKeys, ...extStreamKeys]
```

`xreadgroup` her iki stream'i aynı `CONSUMER_GROUP` ile dinler.

**`matchesStep` fonksiyonu güncelleme:**

```typescript
function matchesStep(step, screen, eventType, source, props): boolean {
  // External event step
  if (step.source === 'external') {
    if (step.conditions?.eventName && step.conditions.eventName !== eventType) return false
    if (step.conditions?.properties) {
      for (const [k, v] of Object.entries(step.conditions.properties)) {
        if (props?.[k] !== v) return false
      }
    }
    return true
  }

  // SDK screen event (mevcut mantık)
  if (step.conditions?.eventType && step.conditions.eventType !== eventType) return false
  return screenMatches(step, screen)
}
```

#### 2.3 funnelMatcher: `matchEvent` Güncelleme

```typescript
async function matchEvent(appId, event, funnelList) {
  const source     = event.source ?? 'sdk'
  const deviceId   = event.device_id
  const sessionId  = event.session_id ?? ''
  const rawScreen  = event.screen_name ?? event.screen ?? ''
  const eventType  = event.event_name ?? event.event_type ?? event.event
  const props      = JSON.parse(event.props || '{}')
  // ...
  for (const funnel of funnelList) {
    await evaluateFunnel(funnel, deviceId, sessionId, appId, screen, eventType, ts, durationMs, source, props)
  }
}
```

---

### FAZ 3 — DB & API Değişiklikleri

**Tahmini süre:** 0.5 gün

#### 3.1 `external_event_types` Tablosu (Opsiyonel)

Bilinen GCL event tiplerinin listesi — portal UI autocomplete + aktif/pasif yönetimi için.

```sql
CREATE TABLE external_event_types (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id     UUID NOT NULL REFERENCES apps(id),
  event_name TEXT NOT NULL,    -- "payment_error"
  label      TEXT,             -- "Ödeme Hatası"
  source     TEXT NOT NULL DEFAULT 'gcl',
  is_active  BOOLEAN NOT NULL DEFAULT true,   -- YENİ: pasifse ext_events'e yazılmaz
  first_seen TIMESTAMPTZ DEFAULT NOW(),
  last_seen  TIMESTAMPTZ DEFAULT NOW(),       -- YENİ: son tetiklenme zamanı
  count      INTEGER DEFAULT 1,
  UNIQUE(app_id, event_name)
);
```

GCL Bridge, yeni bir event_name gördüğünde `ON CONFLICT DO UPDATE count++, last_seen=NOW()` yapar.

#### 3.2 Yeni API Route'lar

`GET /apps/:appId/external-event-types` — portal UI için event tipi listesi

`PATCH /apps/:appId/external-event-types/:id` — aktif/pasif toggle

```typescript
// Body:
{ is_active: boolean }
// → DB günceller + gclBridge cache'ini invalidate eder
```

`POST /apps/:appId/external-events` — webhook alternatifi (GCL dışı kaynaklar için)

```typescript
// Body:
{ device_id, event_name, properties, ts? }
// → direkt ext_events:{appId} stream'e yazar
```

`GET /apps/:appId/external-events` — tetikleme geçmiş logu

```typescript
// Query params:
// event_name?: string   — belirli event tipine filtrele
// device_id?:  string   — belirli cihaza filtrele
// from?:       ISO date — başlangıç tarihi
// to?:         ISO date — bitiş tarihi
// limit?:      number   — default 100

// Response:
{
  rows: [{
    time:        string,   // ISO timestamp
    device_id:   string,
    event_name:  string,
    properties:  object,
    funnel_match: string | null,  // eşleşen funnel adı (varsa)
    insight_id:  string | null,   // tetiklenen insight (varsa)
    insight_status: 'pushed' | 'pending' | 'skipped' | null
  }]
}
// Kaynağı: external_events hypertable (FAZ 5a)
```

---

### FAZ 4 — Portal UI Güncellemeleri

**Tahmini süre:** 3-4 gün

#### 4.0 Navigasyon — Entegrasyonlar Ekranı

Sol menüye yeni sekme:

```
Uygulamalar
Funnel'lar
Insights
Cihazlar
Ekranlar
─────────────
Entegrasyonlar   ← YENİ
  └── Google Cloud Logging
```

---

#### 4.1 FunnelBuilder — Harici Event Adımı

`FunnelStep` kartına yeni source seçici:

```
[Kaynak]  ○ SDK Ekranı  ● GCL / Harici Event
```

"GCL / Harici Event" seçince:
- Ekran adı alanı gizlenir
- "Event Tipi" dropdown gösterilir (API'den `external_event_types` çekilir)
- "Property Filtresi" key-value ekleme paneli açılır (örn. `errorCode = TIMEOUT`)

#### 4.2 Google Cloud Logging Entegrasyon Ekranı

**Route:** `/integrations/gcl`  
**Bileşen:** `web/src/pages/GclIntegrationPage.tsx`

##### Tetikleyici Listesi (üst panel)

`GET /apps/:appId/external-event-types` ile dolar.

| Kolon | Açıklama |
|-------|----------|
| Event Adı | `event_name` (`payment_error`, `purchase_step_1` vb.) |
| Etiket | `label` (düzenlenebilir) |
| Kaynak | `gcl` badge |
| Aktif/Pasif | Toggle switch → `PATCH .../is_active` |
| Toplam | `count` |
| Son Tetiklenme | `last_seen` (relatif zaman: "3 dk önce") |

- Pasif yapılan tetikleyici: `gclBridge.ts` bu event tipini `ext_events` stream'ine **yazmaz** (Redis cache, 60s TTL ile senkron)
- Yeni bir GCL event_name ilk kez geldiğinde otomatik satır eklenir (is_active=true)

##### Tetikleme Geçmişi Log Paneli (detay drawer)

Bir satıra tıklanınca sağdan açılan drawer:

```
┌──────────────────────────────────────────────┐
│  payment_error  —  Tetikleme Geçmişi          │
│  [Filtre: Cihaz ID]  [Tarih Aralığı]          │
├──────────────────────────────────────────────┤
│  Tarih              DeviceID      Sonuç       │
│  28 Nis 16:42:01   D4720578…    Funnel: F1 ✓ │
│  28 Nis 14:10:33   519498A9…    Eşleşme yok  │
│  27 Nis 23:19:38   D4720578…    Insight: gönderildi │
│  ...                                          │
│  [Detay ▶]  → Properties + funnel adımları   │
└──────────────────────────────────────────────┘
```

`GET /apps/:appId/external-events?event_name=payment_error&limit=100` ile dolar.  
Her satırın detayı: `properties`, eşleşen `funnel_name`, `insight_status`.

##### Durum Akışı (gclBridge ↔ Portal)

```
GCL Log gelir
   │
   ▼
gclBridge.ts
   ├── event_type is_active? (Redis cache: active_event_types:{appId}, 60s TTL)
   │       ├── HAYIR → yalnızca external_event_types.count++ (stream'e yazılmaz)
   │       └── EVET  →
   │               ├── ext_events:{appId} XADD
   │               └── external_events hypertable INSERT (log için)
   └── external_event_types UPSERT (count++, last_seen)
```

---

#### 4.4 Örnek Karma Funnel Tanımı (UI'da oluşturulabilir)

```json
{
  "name": "Ödeme Hatası → Destek Banner",
  "steps": [
    {
      "order": 1,
      "source": "external",
      "screen": "",
      "matchType": "exact",
      "conditions": {
        "eventName": "payment_error",
        "properties": { "errorCode": "TIMEOUT" }
      }
    }
  ],
  "globalTimeoutMs": 60000,
  "triggerMode": "screen_visit"
}
```

**Sonuç:** Kullanıcı ödeme adımında TIMEOUT hatası aldığında 1 dakika içinde ekranda banner çıkar.

#### 4.5 Mixed (Karma) Funnel Örneği

```json
{
  "name": "Satın Alma Drop-off Recovery",
  "steps": [
    {
      "order": 1,
      "source": "sdk",
      "screen": "CheckoutScreen",
      "matchType": "exact",
      "conditions": { "eventType": "appeared" }
    },
    {
      "order": 2,
      "source": "external",
      "screen": "",
      "matchType": "exact",
      "conditions": {
        "eventName": "purchase_abandoned",
        "properties": { "step": "payment" }
      },
      "timeoutMs": 300000
    }
  ],
  "globalTimeoutMs": 600000,
  "triggerMode": "session_once"
}
```

**Sonuç:** Kullanıcı checkout ekranına girip 5 dakika içinde ödeme adımında işlemi bırakırsa insight tetiklenir.

---

### FAZ 5 — TimescaleDB & Analitik

**Tahmini süre:** 0.5-1 gün

#### 5.1 `ext_events` Hypertable

```sql
CREATE TABLE external_events (
  time        TIMESTAMPTZ NOT NULL,
  app_id      UUID NOT NULL,
  device_id   TEXT NOT NULL,
  event_name  TEXT NOT NULL,
  source      TEXT NOT NULL DEFAULT 'gcl',
  properties  JSONB DEFAULT '{}',
  session_id  TEXT
);
SELECT create_hypertable('external_events', 'time');
```

GCL Bridge, stream'e yazarken aynı zamanda bu tabloya da insert atar (EventProcessor pattern).

#### 5.2 Portal Dashboard

- **Hata → Insight Conversion Rate:** X event tetikledi, Y'si insight'ı gördü, Z'si aksiyona geçti
- **En sık GCL event'leri:** hangi hata/akış adımı en çok tetikleniyor
- **Cihaz bazlı GCL event timeline:** deviceId ile tüm SDK + GCL event'leri zaman çizelgesinde

---

## Teknik Riskler & Kararlar

| Risk | Çözüm |
|------|-------|
| Pub/Sub gecikmesi (GCL → AppInsight) | Pull mode + 1s polling → ~1-2s gecikme, kabul edilebilir |
| GCL'de deviceId olmayan loglar | Filter'da `jsonPayload.device_id!=""` zorunlu kıl |
| `ext_events` stream birikiyor (consumer lag) | funnelMatcher'ın ext_events için ayrı consumer group'u yönetmesi |
| Session bilgisi yok (GCL'den) | Multi-step funnellarda ext→sdk sırasında session match'i atla; sadece deviceId bazlı |
| GCP credential yönetimi | Workload Identity (prod) / Service Account JSON (dev) |

---

## Yapılacaklar Listesi (Faz Sırası)

### FAZ 1 — GCP Altyapısı & Pipeline
- [ ] **FAZ 1a** — GCP: Log Router sink + Pub/Sub topic + subscription oluştur
- [ ] **FAZ 1b** — Backend: `@google-cloud/pubsub` ekle, `gclBridge.ts` servisi yaz
- [ ] **FAZ 1c** — Backend: `startGclBridge` worker'ı `index.ts`'e ekle
- [ ] **FAZ 1d** — Test: GCL'den gelen event'in `ext_events` stream'ine yazıldığını doğrula

### FAZ 2 — Funnel Engine Genişletme
- [ ] **FAZ 2a** — `FunnelStep` type'ına `source` ve `properties` field'ları ekle
- [ ] **FAZ 2b** — `funnelMatcher`: ext_events stream'ini dinle, `matchesStep` güncelle
- [ ] **FAZ 2c** — DB migration: `source` field'ını `funnels.steps` JSONB'ye ekle

### FAZ 3 — DB & API
- [ ] **FAZ 3a** — `external_event_types` tablosu migration (`is_active`, `last_seen` dahil)
- [ ] **FAZ 3b** — `GET /apps/:appId/external-event-types` — liste endpoint'i
- [ ] **FAZ 3c** — `PATCH /apps/:appId/external-event-types/:id` — aktif/pasif toggle endpoint'i
- [ ] **FAZ 3d** — `GET /apps/:appId/external-events` — tetikleme geçmiş logu endpoint'i (filter: event_name, device_id, from, to)
- [ ] **FAZ 3e** — `gclBridge.ts`: `active_event_types:{appId}` Redis cache (60s TTL) + pasif event'leri filtrele

### FAZ 4 — Web Portal Entegrasyonu

#### Google Cloud Logging Ekranı
- [ ] **FAZ 4a** — Sol menüye "Entegrasyonlar" navigasyon grubu + "Google Cloud Logging" linki ekle
- [ ] **FAZ 4b** — `GclIntegrationPage.tsx`: tetikleyici listesi tablosu (event adı, etiket, aktif/pasif toggle, toplam, son tetiklenme)
- [ ] **FAZ 4c** — Aktif/pasif toggle → `PATCH` API bağlantısı + optimistic UI güncelleme
- [ ] **FAZ 4d** — Tetikleme geçmişi drawer: satıra tıklanınca açılır, tarih/deviceId/properties/funnel/insight kolonları
- [ ] **FAZ 4e** — Geçmiş logunda filtre: cihaz ID, tarih aralığı

#### FunnelBuilder Entegrasyonu
- [ ] **FAZ 4f** — FunnelBuilder'da harici event adımı: source seçici (SDK / GCL), event type dropdown (`external-event-types` API'den), property filter key-value paneli
- [ ] **FAZ 4g** — Funnel oluşturulurken yalnızca `is_active=true` tetikleyiciler dropdown'da gösterilsin

### FAZ 5 — TimescaleDB & Analitik
- [ ] **FAZ 5a** — `external_events` hypertable migration + GCL Bridge'e insert ekle (tetikleme log kaynağı)
- [ ] **FAZ 5b** — `funnelMatcher`: `external_events` kaydına `funnel_match` ve `insight_id` alanlarını güncelle
- [ ] **FAZ 5c** — Portal dashboard: conversion rate widget (X event tetikledi → Y insight gördü → Z aksiyona geçti)

---

## Örnek GCL Log → Normalized Event Dönüşümü

**GCL'den gelen raw log:**
```json
{
  "timestamp": "2026-04-26T02:15:00Z",
  "logName": "projects/agesa/logs/mobile-api",
  "jsonPayload": {
    "device_id": "41305D96-90C8-47B9-9B8B-5ECF262880FE",
    "event_type": "payment_error",
    "screen": "PaymentViewController",
    "error_code": "TIMEOUT",
    "amount": 1500,
    "bundle_id": "tr.com.agesa.AgeSA-Pilot"
  }
}
```

**Normalize edilmiş `GclEvent`:**
```json
{
  "appId": "164e1f56-7c40-4079-84af-5884c908678a",
  "deviceId": "41305D96-90C8-47B9-9B8B-5ECF262880FE",
  "eventType": "payment_error",
  "properties": { "errorCode": "TIMEOUT", "amount": 1500 },
  "ts": 1745633700000
}
```

**Redis `ext_events:{appId}` stream entry:**
```
source:    gcl
device_id: 41305D96-...
event:     payment_error
props:     {"errorCode":"TIMEOUT","amount":1500}
ts:        1745633700000
```
