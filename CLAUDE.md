# AppInsight Platform — CLAUDE.md

Son güncelleme: 2026-11-30 | Backend: v1.0.0 | iOS SDK: v1.5.0 | API: v1

---

## Proje Özeti

iOS SDK'dan gerçek zamanlı ekran eventleri toplar, web portalinde gösterir ve operatörlerin
belirli cihazlara anlık banner/modal/toast (actionable insight) göndermesini sağlar.
Funnel engine, kullanıcı davranışlarını (ekran geçişleri, dwell süresi) izleyerek otomatik
insight tetikler.

---

## Mimari

```
[iOS App]
  └── AppInsight SDK (Swift Package — SPM)
        ├── WebSocketManager      — sürekli WS bağlantısı, exponential backoff
        ├── AppInsight (singleton) — ekran tracking, event kuyruğu, opt-out
        ├── DefaultInsightPresenter — banner / modal / toast (UIKit)
        └── InsightBannerView / InsightModalView / InsightToastView

[Backend] Node.js 25 / TypeScript / Fastify 4
  ├── REST API   port 3000  — /api/v1/...
  ├── WebSocket  port 3001  — /sdk (SDK), /portal (web)
  ├── Workers
  │     ├── funnelMatcher   — Redis Stream tüketicisi, consumer: matcher-main
  │     └── eventProcessor  — ekran eventlerini TimescaleDB'ye yazar, consumer: worker-main
  └── Services
        ├── insightEngine   — frekans, opt-out, push, pending delivery (500ms loop)
        ├── funnelService   — CRUD + restart + history
        └── sdkConnManager  — aktif WS bağlantı haritası (in-memory, restart'ta sıfırlanır)

[Web Portal] React 18 + Vite + TailwindCSS + TanStack Query
  └── port 5173

[Altyapı]
  ├── PostgreSQL 15 + Drizzle ORM   — kalıcı veri
  ├── TimescaleDB (hypertable)      — screen_events zaman serisi
  └── Redis 7
        ├── events:{appId}                       — SDK event stream
        ├── funnel_state:{funnelId}:{deviceId}   — aktif funnel durumu (TTL: kısa, tamamlanınca siliniyor)
        ├── funnel_visit_fired:{funnelId}:{deviceId}[:{sessionId}] — tetikleme dedup
        ├── insight_sent:{insightId}:{deviceId}  — frekans kontrolü
        ├── insight_optout:{insightId}:{deviceId} — kalıcı opt-out
        ├── pending_insight:{deviceId}:{insightId} — offline cihaz kuyruğu (24h TTL)
        └── funnels_cache:{appId}                — funnel listesi cache (60s TTL)
```

---

## Dizin Yapısı

```
actionable-insight-app/
├── backend/
│   └── src/
│       ├── api/
│       │   ├── server.ts               — Fastify, route prefix /api/v1
│       │   └── routes/
│       │       ├── apps.ts
│       │       ├── funnels.ts          — CRUD + restart + history endpoints
│       │       ├── insights.ts
│       │       ├── devices.ts
│       │       ├── screens.ts
│       │       ├── templates.ts
│       │       └── deeplinkPages.ts
│       ├── websocket/
│       │   ├── wsServer.ts
│       │   ├── sdkConnectionManager.ts
│       │   ├── portalConnectionManager.ts
│       │   └── messageRouter.ts        — WS mesaj yönlendirme
│       ├── services/
│       │   ├── insightEngine.ts        — push, frekans, pending loop (500ms)
│       │   ├── funnelService.ts        — DB CRUD + restart + history
│       │   └── ...
│       ├── workers/
│       │   ├── funnelMatcher.ts        — matcher-main consumer
│       │   └── eventProcessor.ts       — worker-main consumer
│       ├── shared/types/
│       │   └── engine.types.ts         — FunnelStep, FunnelDefinition, TriggerContext
│       └── db/postgres/
│           ├── schema.ts
│           └── migrations/             — 0000...0007 (en son: deeplink_pages)
├── web/
│   └── src/
│       ├── api/                        — TanStack Query hooks (/api/v1/... URL'leri)
│       └── pages/
│           ├── FunnelsPage.tsx
│           ├── FunnelHistoryPage.tsx   — cihaz bazlı özet
│           ├── FunnelDeviceHistoryPage.tsx — cihaz detay
│           └── InsightsPage.tsx
├── docs/
│   ├── feature_list_v1.0.0_2026-04-28.md  — tüm özellik listesi
│   └── gcl_funnel_architecture.md          — GCL entegrasyon mimari tartışması
├── start.sh   — Docker + migration + backend + web
└── stop.sh    — pkill -9 (zombie ts-node-dev temizliği dahil)
```

---

## Başlatma / Durdurma

```bash
# Proje kökü: /Users/umutboz/Desktop/agesa/codes/actionable-insight/actionable-insight-app
bash stop.sh && bash start.sh

# Sadece backend/DB değişikliğinde:
bash stop.sh && bash start.sh
```

> Her backend veya web değişikliğinden sonra restart gerekir.

---

## Versiyonlama

| Bileşen | Versiyon | Yöntem |
|---------|----------|--------|
| iOS SDK | **v1.5.0** | Git tag (`v1.x.y`) + SPM |
| Backend | **v1.0.0** | `package.json` + git tag |
| Web Portal | **v1.0.0** | `package.json` + git tag |
| REST API | **v1** | `/api/v1/` prefix |
| WebSocket | implicit | `type` field'ı ile mesaj versiyonlama yok |

```bash
# Versiyon kontrolü:
GET /api/version  →  { "api": "v1", "backend": "1.0.0", "env": "development" }
```

---

## iOS SDK

**Repo:** `https://github.com/umutboz-agesa/app-insight-ios-sdk`
**Mevcut:** v1.5.0 | Min iOS 15 | Swift 5.7+ | SPM | Sıfır bağımlılık

### Kritik Tasarım Kararları
- `timeoutIntervalForRequest = 0` — WS bağlantısı 10s'de kopuyordu (v1.1.6 fix)
- `guard session === self.session` — stale URLSession delegate callback'leri yeni WS'i kesiyordu (v1.1.7 fix)
- `CONSUMER_NAME = "matcher-main"` — PID bazlı isim zombie consumer birikimine yol açıyordu
- Funnel tamamlanınca `funnel_state` key hemen siliniyor — 6dk cooldown bug fix
- `targetScreen` bypass: funnel-triggered push'ta `skip_target_screen: true`
- `pending_insight` 24h TTL — offline cihaz için retry, `sdk_init`'te flush

### SDK Versiyon Geçmişi (Önemli)
| Tag | Kritik Değişiklik |
|-----|-------------------|
| v1.1.6 | `timeoutIntervalForRequest = 0` — persistent WS |
| v1.1.7 | Stale session delegate fix |
| v1.1.8 | Aksiyon tracking (auto/user/action/permanent) |
| v1.1.9 | Banner countdown + progress bar |
| v1.2.7 | action_clicked → local opt-out |
| v1.2.12 | Redirect confirmation custom bottom sheet |
| v1.2.13 | `rootVC.dismiss` → redirect delegate |
| v1.3.0 | `target_screens` dizisi — bir insight birden çok ekranda |
| v1.4.0 | `set_value` aksiyonu + member registry |
| v1.4.3 | Aynı anda birden fazla aktif ekran takibi |
| v1.5.0 | **SwiftUI `InsightBaseView` + `scenePhase`** (mevcut) |

---

## WebSocket Protokolü

### SDK → Backend
```json
// İlk bağlantı
{ "type": "sdk_init", "api_key": "...", "device_id": "uuid", "session_id": "uuid",
  "platform": "ios", "bundle_id": "tr.com.agesa.mobile", "app_version": "3.6.0",
  "os_version": "18.3", "model": "iPhone16,2" }

// Ekran eventi
{ "type": "screen_event", "api_key": "...", "device_id": "uuid", "session_id": "uuid",
  "payload": { "screen": "HomeViewController", "event": "appeared|disappeared|dwell",
               "ts": 1713700000000, "duration_ms": 10000 } }

// Aksiyon
{ "type": "insight_action", "api_key": "...", "device_id": "uuid",
  "insight_id": "uuid", "action": "auto_closed|user_closed|action_clicked|permanent_dismiss" }

// Opt-out
{ "type": "insight_optout", "api_key": "...", "device_id": "uuid", "insight_id": "uuid" }
```

### Backend → SDK
```json
{ "type": "init_ok", "app_id": "uuid", "session_id": "uuid" }
{ "type": "insight_push", "insight_id": "uuid", "title": "...", "body": "...",
  "target_screen": "HomeViewController", "force": false,
  "display": { "style": "banner|modal|toast", "duration_ms": 5000 },
  "action": { "type": "redirect|deeplink|dismiss", "page": 101, "params": {} } }
{ "type": "force_clear_optout", "insight_ids": ["uuid"] }
{ "type": "data_push", "event": "event_name", "data": {} }
```

---

## Veritabanı Şeması

### PostgreSQL Tabloları
| Tablo | Kritik Kolonlar |
|-------|----------------|
| `apps` | `id`, `api_key`, `bundle_ids jsonb`, `platforms text[]` |
| `screens` | `app_id`, `name`, `display_name`, unique(app_id, name) |
| `devices` | `app_id`, `device_id`, `platform`, `last_seen` |
| `sessions` | `id` (SDK UUID), `app_id`, `device_id`, `started_at`, `ended_at` |
| `funnels` | `app_id`, `name`, `steps jsonb`, `global_timeout_ms`, `target_filter jsonb`, `trigger_mode`, `starts_at`, `expires_at`, `is_active` |
| `insights` | `app_id`, `funnel_id`, `title`, `body`, `display jsonb`, `action jsonb`, `target_screen`, `frequency jsonb`, `force` |
| `insight_deliveries` | `insight_id`, `device_id`, `status`, `funnel_id`, `user_action`, `delivered_at`, `interacted_at`, `action_clicked_at` |
| `deeplink_pages` | `app_id`, `name`, `page_code int`, `platform`, `param_schema jsonb` |

### Migrations (sıralı)
```
0000 — temel tablolar
0001 — screen_events TimescaleDB hypertable
0002 — funnel + insight engine tabloları
0003 — screens.platform kolonu
0004 — funnels.expires_at
0005 — funnels.starts_at, insight_deliveries.user_action, insight_deliveries.interacted_at
0006 — funnels.trigger_mode (session_once | screen_visit)
0007 — deeplink_pages tablosu
```

### Funnel Step Yapısı (JSONB)
```json
{
  "order": 1,
  "source": "sdk",
  "screen": "HomeViewController",
  "matchType": "exact|prefix|regex",
  "conditions": { "minDurationMs": 3000, "eventType": "appeared|disappeared" },
  "timeoutMs": 300000
}
```

### Redis Key Referansı
```
events:{appId}                           — SDK event Redis Stream
funnel_state:{funnelId}:{deviceId}       — funnel durumu (completed sonrası silinir)
funnel_visit_fired:{funnelId}:{deviceId}[:{sessionId}]  — dedup
insight_sent:{insightId}:{deviceId}      — frekans TTL
insight_optout:{insightId}:{deviceId}    — kalıcı opt-out
pending_insight:{deviceId}:{insightId}   — offline retry (24h TTL)
funnels_cache:{appId}                    — 60s TTL
```

---

## Önemli Kurallar

1. **Screen name = raw class adı** — iOS SDK suffix stripping yok (v1.1.4+). Funnel step'te `"HomeViewController"` yaz, `"Home"` değil.
2. **Consumer group ismi sabittir** — `matcher-main` ve `worker-main`. Asla PID bazlı isim ekleme.
3. **Stop script**: `pkill -9 -f` kullan — `pkill` zombie ts-node-dev bırakır (25s gecikme kökeni).
4. **API prefix**: Tüm REST route'lar `/api/v1/` altında. WebSocket versiyonsuz.
5. **Funnel restart**: `funnelService.restart()` Redis + DB temizler, bağlı cihazlara `force_clear_optout` WS mesajı gönderir.
6. **insight_optout vs insight_sent**: optout = kalıcı "bir daha gösterme". sent = frekans penceresi. İkisi bağımsız.

---

## Bilinen Bug / Davranış Notları

- **sdkConnManager in-memory**: Backend restart'ta sıfırlanır. `flushPending` ile `sdk_init` sonrası retry yapılır.
- **action_clicked** → hem backend Redis optout (`insight_optout:id:device`) hem SDK UserDefaults optout set edilir.
- **force = true**: Funnel restart'ta gönderilir, SDK UserDefaults optout'u temizler.
- **Modal redirect**: `rootVC.dismiss(animated:completion:)` ile SDK presented stack'i temizler, delegate çağrılır (v1.2.13).

---

## Planlanan: GCL Entegrasyonu

Google Cloud Logging → AppInsight funnel engine.

```
GCL (projects/agesa-mobil-log) → Pub/Sub → gclBridge.ts → Redis ext_events:{appId} → funnelMatcher
```

**GCL Log Tipleri:**
- `severity: ERROR, type: NETWORK` → servis hata funnelları (`statusCode`, `serviceName`)
- `severity: INFO, type: BUSINESS` → BES satın alma akışı (`screenName`, `order`, `transactionId`)
- DeviceId: `jsonPayload.data.deviceId`

**FunnelStep değişikliği (planlandı):** `source: 'sdk' | 'gcl'` field eklenir.
Detay: `docs/gcl_funnel_architecture.md`

---

## iOS SDK Geliştirme Notu

Xcode'da SDK güncellemesi için:
`File → Packages → Update to Latest Package Versions`

Yeni SDK versiyonu yayınlama:
```bash
cd /Users/umutboz/Desktop/agesa/codes/actionable-insight/app-insight-ios-sdk
git add . && git commit -m "feat: ..."
git tag v1.x.y && git push origin main --tags
```
