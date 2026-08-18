# AppInsight — Özellik Listesi & Mimari Özeti

**Tarih:** 2026-04-28  
**Döküman Versiyonu:** 1.0.0  
**iOS SDK:** v1.2.13 (git tag)  
**Backend:** 1.0.0 (package.json — aktif versiyonlama yok)  
**Web Portal:** 0.0.0 (package.json — aktif versiyonlama yok)  
**API:** versiyonlama yok (`/api` prefix, `/api/v1` yok)

---

## Versiyonlama Durumu

| Bileşen | Mevcut | Yöntem | Öneri |
|---------|--------|--------|-------|
| iOS SDK | ✅ v1.2.13 | Git tag (`v1.x.y`) + SPM | Devam et |
| Backend | ❌ sabit 1.0.0 | package.json, güncellenmez | Git tag + CHANGELOG |
| Web Portal | ❌ sabit 0.0.0 | package.json, güncellenmez | Git tag ile backend'e eşle |
| REST API | ❌ yok | `/api/route` — versiyonsuz | `/api/v1/route` prefix'e geç |
| WebSocket Protokolü | ⚠️ implicit | Mesaj `type` field'ları | Major değişimde `protocol_version` field ekle |

---

## Mimari Genel Bakış

```
[iOS App]
  └── AppInsight SDK (Swift Package)
        ├── WebSocketManager  — sürekli WS bağlantısı, exponential backoff
        ├── AppInsight (singleton) — ekran tracking, event kuyruğu, opt-out
        ├── DefaultInsightPresenter — banner / modal / toast (UIKit)
        └── InsightBannerView / InsightModalView / InsightToastView

[Backend] (Node.js / TypeScript / Fastify)
  ├── REST API  (port 3000)  — CRUD: apps, funnels, insights, screens, devices
  ├── WebSocket Server (port 3001) — SDK bağlantısı, real-time push
  ├── Workers
  │     ├── funnelMatcher   — Redis Stream tüketicisi, funnel adım eşleme
  │     └── eventProcessor  — ekran eventlerini TimescaleDB'ye yazar
  └── Services
        ├── insightEngine   — frekans, opt-out, push, pending delivery
        ├── funnelService   — CRUD + restart + history
        └── sdkConnManager  — aktif WS bağlantı haritası (in-memory)

[Web Portal] (React / Vite / TailwindCSS)
  └── Sayfalar: Apps, Funnels, Insights, Funnel History, Device History

[Altyapı]
  ├── PostgreSQL + Drizzle ORM  — kalıcı veri
  ├── TimescaleDB (hypertable)  — ekran eventi zaman serisi
  └── Redis
        ├── events:{appId}           — SDK event stream (Redis Streams)
        ├── funnel_state:…           — aktif funnel durumu
        ├── funnel_visit_fired:…     — tetikleme dedup
        ├── insight_sent:…           — frekans kontrolü
        ├── insight_optout:…         — kalıcı opt-out
        └── pending_insight:…        — offline cihaz kuyruğu
```

---

## Özellik Listesi

### 1. Temel SDK Altyapısı

| Özellik | Mimari | SDK Tag |
|---------|--------|---------|
| Banner / Modal / Toast UI | UIKit, UIView üzerine window'a ekleme | v1.0.7 |
| Modal backdrop tap dismiss | DimmingView — `touchesEnded` self-check | v1.0.8 |
| SwiftUI renk uyumluluğu | Color extension | v1.1.0 |
| Closure tip düzeltmesi | Swift type inference | v1.1.1 |
| "Bir daha gösterme" | UserDefaults opt-out + WS `insight_optout` | v1.1.2 |
| WS crash-safe reconnect | Exponential backoff, `urlSession:didCompleteWithError` | v1.1.3 / v1.1.5 |
| Raw class name tracking | Suffix stripping kaldırıldı (`HomeViewController` as-is) | v1.1.4 |
| Persistent WS bağlantısı | `timeoutIntervalForRequest = 0` | v1.1.6 |
| Stale session delegate fix | `guard session === self.session` tüm callback'lerde | v1.1.7 |

---

### 2. Funnel Engine

| Özellik | Mimari | Notlar |
|---------|--------|--------|
| Funnel tanımı (adım, timeout) | PostgreSQL JSONB (`steps` kolonu) | `FunnelStep` şeması |
| Ekran eventi matching | Redis Streams, consumer group `funnel-matchers` | funnelMatcher.ts |
| Single-step funnel fix | Doğrudan `completed=true` tek yazı | Önceden stuck state |
| Funnel cooldown fix | Tamamlanınca `funnel_state` key siliniyor | Frekans → insightEngine |
| Zombie consumer temizliği | `matcher-main` sabit isim, startup'ta stale cleanup | `xautoclaim` + `DELCONSUMER` |
| startsAt / expiresAt | PostgreSQL timestamptz, auto-deactivate | migration `0004`, `0005` |
| Trigger mode | `session_once` / `screen_visit` | Redis key pattern farkı |
| Funnel restart | Redis cleanup + `insight_deliveries` silme + cache invalidate | funnelService.restart() |
| targetScreen bypass | Funnel push'ta `skip_target_screen: true` | Gecikmeli push kaybı önleme |

---

### 3. Insight Delivery

| Özellik | Mimari | Notlar |
|---------|--------|--------|
| Real-time push | WS `insight_push` mesajı, sdkConnManager in-memory | — |
| Frekans kontrolü | `insight_sent:{id}:{device}` Redis key, TTL = windowHours | insightEngine |
| Kalıcı opt-out | `insight_optout:{id}:{device}` Redis key | WS `insight_optout` mesajı |
| Offline pending delivery | `pending_insight:{device}:{insight}` 24h TTL | sdk_init'te flushPending |
| Pending delivery loop | 500ms interval, `runPendingDeliveryLoop` | insightEngine.ts |
| force flag | Restart'ta opt-out sıfırlama, SDK UserDefaults temizle | v1.2.x |
| force_clear_optout | Portal restart → bağlı cihazlara anlık WS mesajı | funnelRoutes.ts |
| targetScreen önbellek | Cihaz hedef ekranda değilse `cachedInsights` dizisi | AppInsight.swift |

---

### 4. Kullanıcı Aksiyonu Takibi

| Özellik | Mimari | SDK Tag |
|---------|--------|---------|
| `auto_closed` tracking | Banner animate timeout'ta WS `insight_action` | v1.1.8 |
| `user_closed` tracking | × butonu, backdrop tap | v1.1.8 |
| `action_clicked` tracking | Aksiyon butonuna tıklama | v1.1.8 |
| `permanent_dismiss` tracking | "Bir daha gösterme" butonu | v1.1.8 |
| action_clicked → opt-out | Backend Redis + SDK UserDefaults | Backend + v1.2.7 |
| DB history | `insight_deliveries.user_action` + `interacted_at` | migration `0005` |

---

### 5. Banner & Modal UI

| Özellik | Mimari | SDK Tag |
|---------|--------|---------|
| Countdown timer (banner) | `Timer`, `monospacedDigitSystemFont`, son 2s turuncu | v1.1.9 |
| Progress bar (banner) | `UIProgressView`, `UIView.animate .curveLinear` | v1.1.9 |
| Modal redirect label | `action.type` → "Sayfaya Git →" / "Devam Et" / "Aç" | v1.2.8 |
| Modal "Kapat" sadece aksiyonsuzsa | `hasAction` flag | v1.2.8 |
| "Bir daha gösterme" sol hizalı kırmızı | `.contentHorizontalAlignment = .leading`, `.systemRed` | v1.2.9 |
| user_closed tracking (modal) | × butonu ve backdrop tap | v1.2.10 |
| Redirect confirmation bottom sheet | Custom UIView, spring animasyon, handle, confirm/cancel | v1.2.12 |
| Auto-dismiss presented VC stack | `rootVC.dismiss` → completion'da delegate | v1.2.13 |

---

### 6. Yönlendirme (Redirect / Deeplink)

| Özellik | Mimari | Notlar |
|---------|--------|--------|
| `redirect` tipi | `AppInsightRedirectionDelegate` protokolü | AppInsight.swift |
| `deeplink` tipi | `onInsightAction` closure | AppInsight.swift |
| Redirect confirmation sheet | SDK-internal bottom sheet, app'e dokunmaz | v1.2.12 |
| VC stack otomatik dismiss | `rootVC.dismiss(animated:completion:)` | v1.2.13 |
| Sayfa bazlı redirect | `action.page` + `action.params` | DeeplinkPages tablosu |

---

### 7. Web Portal

| Özellik | Mimari | Notlar |
|---------|--------|--------|
| App yönetimi | REST CRUD, React Query | AppsPage |
| Funnel builder | JSON adım editörü, matchType, dwell koşulları | FunnelBuilder.tsx |
| Funnel startsAt/expiresAt picker | datetime-local, kırmızı = geçmiş | FunnelsPage |
| Trigger mode UI | "Her ziyarette" / "Session başına 1 kez" | FunnelBuilder + FunnelsPage |
| Insight form edit | Pre-populate, update mutate | InsightsPage |
| Display style / duration | Modal seçildiğinde süre alanı gizlenir | InsightsPage |
| Funnel history (cihaz özeti) | GROUP BY deviceId, raw SQL | FunnelHistoryPage |
| Funnel device detail | Cihaza ait delivery kayıtları, user_action badge | FunnelDeviceHistoryPage |
| Funnel restart butonu | POST restart → Portal'dan Redis temizliği | FunnelHistoryPage |
| Screens auto-refresh | `refetchInterval: 10s` + WS `live_event` invalidate | useScreens hook |
| Insight frequency toggle | InsightCard'da anlık toggle | InsightsPage |

---

### 8. iOS SDK Versiyonlama Özeti

| Tag | Kritik Değişiklik |
|-----|-------------------|
| v1.0.7 | İlk yayın — Banner / Modal / Toast |
| v1.1.2 | "Bir daha gösterme" |
| v1.1.4 | Raw class name tracking |
| v1.1.6 | **ANA FIX** — persistent WS (`timeoutIntervalForRequest=0`) |
| v1.1.7 | Stale session delegate cascade fix |
| v1.1.8 | Aksiyon tracking (auto/user/action/permanent) |
| v1.1.9 | Banner countdown + progress bar |
| v1.2.7 | action_clicked → local opt-out + cachedInsights temizle |
| v1.2.8 | Modal label/buton redesign |
| v1.2.9 | "Bir daha gösterme" sol-kırmızı |
| v1.2.10 | Modal user_closed tracking |
| v1.2.12 | Redirect confirmation custom bottom sheet |
| **v1.2.13** | **Mevcut** — rootVC.dismiss before redirect delegate |

---

### 9. Backend Önemli Bug Fix'ler

| Bug | Kök Neden | Çözüm |
|-----|-----------|-------|
| Push her zaman failed | `timeoutIntervalForRequest=10` WS'i kesiyordu | SDK v1.1.6 |
| Zombie consumer cascade | PID bazlı consumer ismi, 17 zombie | `matcher-main` sabit isim |
| WS delegate loop | Stale session callback yeni session'ı kesiyor | `session === self.session` guard |
| Single-step funnel stuck | İki yazı arasında crash → stuck state | Tek yazı, crash recovery |
| 25s dwell gecikmesi | 9 zombie ts-node-dev process, Redis round-robin | `pkill -9`, stop.sh fix |
| action_clicked userAction null | DB patch eksikti | `userAction: 'action_clicked'` eklendi |

---

## Planlanan: GCL Entegrasyonu

> Detay: `docs/gcl_funnel_architecture.md`

**Hedef:** Google Cloud Logging event'lerini (servis hataları, BES satın alma akışı) funnel adımı olarak kullanmak.

| Faz | İş | Durum |
|-----|----|-------|
| FAZ 1 | Pub/Sub sink + `gclBridge.ts` worker | Planlandı |
| FAZ 2 | `FunnelStep.source: 'gcl'` + funnelMatcher ext_events stream | Planlandı |
| FAZ 3 | `external_event_types` DB tablosu + API | Planlandı |
| FAZ 4 | FunnelBuilder UI: GCL adımı | Planlandı |
| FAZ 5 | TimescaleDB + dashboard widget | Planlandı |

**GCL Log Kaynakları:**
- `severity: ERROR, type: NETWORK` → servis hata funnelları (`statusCode`, `serviceName`)
- `severity: INFO, type: BUSINESS` → BES satın alma akışı (`screenName`, `order`, `transactionId`)
