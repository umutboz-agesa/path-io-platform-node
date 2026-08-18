# GCL Funnel Mimarisi — Tartışma ve Tasarım

**Tarih:** 2026-04-27  
**Konu:** Google Cloud Logging → AppInsight Funnel Engine entegrasyon mimarisi

---

## 1. Mevcut Durum

### Mevcut FunnelStep Yapısı

```typescript
interface FunnelStep {
  order: number
  screen: string
  matchType: 'exact' | 'prefix' | 'regex'
  conditions?: {
    minDurationMs?: number
    eventType?: 'appeared' | 'disappeared'
  }
  timeoutMs?: number
}
```

**Kısıt:** Her adım yalnızca SDK ekran eventi (appeared/disappeared/dwell). GCL eventi tanımlanamıyor.

---

## 2. GCL Log Yapısı

### 2.1 Hata Logu (severity: ERROR, type: NETWORK)

```json
{
  "jsonPayload": {
    "category": "customer-lead",
    "type": "NETWORK",
    "statusCode": 422,
    "data": {
      "dataModel": {
        "serviceName": "lead-count",
        "statusCode": 422,
        "url": "https://mobileapp.agesa.com.tr/.../lead-count"
      },
      "deviceId": "D4720578-225B-479A-A98A-79657626109D"
    }
  },
  "severity": "ERROR",
  "timestamp": "2026-04-26T23:19:38.072Z"
}
```

**Kritik alanlar:**
| Alan | Path | Örnek |
|------|------|-------|
| deviceId | `jsonPayload.data.deviceId` | `D4720578-...` |
| servis adı | `jsonPayload.data.dataModel.serviceName` | `lead-count` |
| HTTP status | `jsonPayload.data.dataModel.statusCode` | `422` |
| kategori | `jsonPayload.category` | `customer-lead` |
| severity | root `severity` | `ERROR` |

---

### 2.2 BES Satın Alma Akış Logu (severity: INFO, type: BUSINESS)

```json
{
  "jsonPayload": {
    "category": "BES",
    "type": "BUSINESS",
    "data": {
      "action": "event",
      "screenName": "birikim_hesaplama",
      "transactionId": "BES-hizli_satin_al-20260427-E5B9AC",
      "transactionOrigin": "hizli_satin_al",
      "event": "input",
      "order": 2,
      "deviceId": "519498A9-29C9-4A67-BFBA-1E4C10DC7E6F",
      "payload": {
        "content": "katki_payi_tutari",
        "value": 1000
      }
    }
  },
  "severity": "INFO",
  "timestamp": "2026-04-26T23:50:23.912Z"
}
```

**Kritik alanlar:**
| Alan | Path | Örnek |
|------|------|-------|
| deviceId | `jsonPayload.data.deviceId` | `519498A9-...` |
| ekran adı | `jsonPayload.data.screenName` | `birikim_hesaplama` |
| event tipi | `jsonPayload.data.event` | `screen:enter / screen:exit / input` |
| adım no | `jsonPayload.data.order` | `2` (2.1 gibi alt adımlar da var) |
| transaction | `jsonPayload.data.transactionId` | `BES-hizli_satin_al-20260427-E5B9AC` |
| akış tipi | `jsonPayload.data.transactionOrigin` | `hizli_satin_al` |
| kategori | `jsonPayload.category` | `BES` |

---

### 2.3 Örnek BES Akışı (Screenshot)

```
02:44:37  bes_satis_acilis        screen:enter  order:1    ← satın alma başladı
02:50:11  bes_satis_acilis        screen:enter  order:1
02:50:16  birikim_hesaplama       screen:enter  order:2    ← adım 2
02:50:23  birikim_hesaplama       event:input   order:2    ← katkı payı değiştirdi (1000 TL)
02:50:24  birikim_hesaplama_detay screen:enter  order:2.1  ← detay ekranı
02:50:36  birikim_hesaplama_detay screen:exit   order:2.1
02:50:36  birikim_hesaplama       screen:exit   order:2
02:52:16  bes_satis_acilis        screen:enter  order:1    ← geri döndü / yeniden başladı
02:52:19  bes_satis_acilis        screen:exit   order:1
02:52:20  bes_satis_acilis        screen:enter  order:1
02:52:22  bes_satis_acilis        screen:exit   order:1
```

**Gözlem:** `order` ile adım sırası izlenebilir. `transactionId` aynı satın alma oturumunu bağlar.

---

## 3. Mimari Tasarım

### 3.1 Mevcut vs Yeni Funnel Adımı

| | Mevcut | Yeni |
|--|--------|------|
| Kaynak | Sadece SDK | SDK **veya** GCL |
| Eşleştirme | sessionId + deviceId | sessionId + deviceId (SDK) / transactionId + deviceId (GCL) / sadece deviceId (hybrid) |
| Ekran | SDK screenName | SDK screenName (SDK) veya GCL screenName (GCL) |
| Tetikleyici | appeared/disappeared/dwell | + GCL event tipleri |

---

### 3.2 Yeni FunnelStep Şeması

```typescript
interface FunnelStep {
  order: number
  source: 'sdk' | 'gcl'    // YENİ ALAN

  // SDK adımı (mevcut)
  screen?: string
  matchType?: 'exact' | 'prefix' | 'regex'
  conditions?: {
    minDurationMs?: number
    eventType?: 'appeared' | 'disappeared'
  }

  // GCL adımı (yeni)
  gcl?: {
    category?: string          // "BES" | "customer-lead"
    severity?: 'INFO' | 'ERROR' | 'WARNING'
    event?: string             // "screen:enter" | "screen:exit" | "input"
    screenName?: string        // "birikim_hesaplama"
    orderMin?: number          // order >= N (bu adımdan itibaren)
    orderMax?: number          // order <= N (bu adıma kadar)
    serviceName?: string       // hata logları: "lead-count"
    statusCode?: number        // 422, 500 vb.
    transactionOrigin?: string // "hizli_satin_al"
  }

  timeoutMs?: number
}
```

---

### 3.3 Veri Akışı

```
GCL (projects/agesa-mobil-log/logs/my_custom_log)
        │
        │  Log Router Sink
        ▼
    Pub/Sub Topic  (gcl-appinsight-events)
        │
        │  Pull, ~1s polling
        ▼
   gclBridge.ts  (yeni Node.js worker)
        │  normalize → AppInsight event formatı
        ▼
   Redis XADD  ext_events:{appId}
        │
        ▼
   funnelMatcher.ts
   (şu an: sdk_events:{appId}  →  YENİ: her iki stream)
        │
        ▼
   insightEngine.ts  →  insight push  →  SDK
```

---

### 3.4 Normalize Edilmiş GCL Event (Redis'e yazılan)

```json
{
  "type": "gcl_event",
  "deviceId": "519498A9-29C9-4A67-BFBA-1E4C10DC7E6F",
  "appId": "avivasa",
  "ts": 1714172223912,
  "category": "BES",
  "severity": "INFO",
  "event": "screen:enter",
  "screenName": "birikim_hesaplama",
  "transactionId": "BES-hizli_satin_al-20260427-E5B9AC",
  "transactionOrigin": "hizli_satin_al",
  "order": 2,
  "serviceName": null,
  "statusCode": null
}
```

---

## 4. Session Eşleştirme

| Funnel Tipi | Match Anahtarı | Açıklama |
|-------------|----------------|----------|
| Pure SDK | `deviceId + sessionId` | Mevcut davranış |
| Pure GCL / BES akışı | `deviceId + transactionId` | transactionId = BES oturumu |
| Pure GCL / Hata | `deviceId` + zaman penceresi | sessionId yok |
| Hybrid SDK + GCL | `deviceId` | sessionId atlanır, zaman penceresi kullanılır |

---

## 5. Funnel Senaryoları

### Senaryo A — Pure Error Funnel
```
Adım 1 (GCL): category=customer-lead, statusCode=422, serviceName=lead-count
→ Insight: "Ürün başvurunuzda sorun oluştu, size yardımcı olabiliriz."
```

### Senaryo B — BES Terk Funneli
```
Adım 1 (GCL): category=BES, event=screen:enter, orderMin=1, transactionOrigin=hizli_satin_al
Adım 2 (GCL): category=BES, orderMin=5  [timeout: 15dk]
→ Adım 2 gerçekleşmezse: Insight: "BES başvurunuzu tamamlayın"
```

### Senaryo C — Hybrid Funnel
```
Adım 1 (SDK): screen=ProductDetail, minDurationMs=5000
Adım 2 (GCL): category=BES, event=screen:enter, order=1
Adım 3 (GCL): statusCode=422  [timeout: 5dk]
→ Insight: "İşlem sırasında sorun yaşıyorsunuz, yardımcı olalım"
```

### Senaryo D — BES Tamamlama
```
Adım 1 (GCL): category=BES, event=screen:enter, order=1, transactionOrigin=hizli_satin_al
Adım 2 (GCL): category=BES, orderMin=8  [timeout: 30dk]
→ Adım 2 gerçekleşirse: Insight: "BES'inizi tamamladınız! 🎉 Katkı payınızı artırmak ister misiniz?"
```

---

## 6. Uygulama Fazları

| Faz | İş | Bağımlılık |
|-----|----|-----------|
| **FAZ 1** | GCP: Pub/Sub sink kurulumu + `gclBridge.ts` worker | GCP erişimi |
| **FAZ 2** | `FunnelStep` şeması güncelle + `funnelMatcher.ts` ext_events stream desteği | FAZ 1 |
| **FAZ 3** | DB: `external_event_types` tablosu + API route (bilinen event tipleri) | FAZ 2 |
| **FAZ 4** | FunnelBuilder UI: GCL adımı ekleme (kaynak seç, filtre tanımla) | FAZ 3 |
| **FAZ 5** | TimescaleDB + dashboard widget (GCL event istatistikleri) | FAZ 4 |

---

## 7. Açık Sorular (Yanıt Bekliyor)

1. **Öncelik sırası?** Error-based mi, BES terk mi, hybrid mi önce?
2. **appId mapping:** GCL'deki `app: "AvivaSA"` → AppInsight appId nasıl eşleşiyor? Sabit config mi?
3. **GCL Pub/Sub erişimi:** Service account credentials mevcut mu?
4. **FunnelMatcher timeout:** Hybrid funnelda adım 1 SDK, adım 2 GCL ise globalTimeout yeterli mi?
5. **Tarihsel loglar:** Pub/Sub sadece anlık mı, yoksa geçmiş logları da işleyecek mi?
