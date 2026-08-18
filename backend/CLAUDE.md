# Mobile Insight Platform — Claude Code Bağlamı

## Proje Özeti

iOS ve Android uygulamalardan gerçek zamanlı ekran event'lerini toplayan, web portalinde
canlı olarak gösteren ve operatörlerin belirli cihazlara anlık "actionable insight" (banner,
bildirim, deeplink) göndermesine olanak tanıyan bir platform.

## Mimari Katmanlar

```
[iOS SDK] ──┐                        ┌── [Web Portal (React)]
             ├── WebSocket / HTTP2 ──┤
[Android SDK]┘      [Backend]        └── (Admin UI)
                   (Node.js / Fastify)
                        │
              ┌─────────┼─────────┐
         [PostgreSQL] [TimescaleDB] [Redis]  [ClickHouse]
```

## Tech Stack

### Backend (bu klasör: `backend/`)
- **Runtime:** Node.js 20+ / TypeScript 5
- **HTTP Framework:** Fastify 4 (HTTP/2 desteği için)
- **ORM:** Drizzle ORM (type-safe, migration yönetimi)
- **Validation:** Zod
- **WebSocket:** `ws` paketi (uWS'e geçiş hazırlıklı)
- **Queue:** Redis Streams (ioredis)
- **Veritabanları:**
  - PostgreSQL 15 — app, device, funnel, insight metadata
  - TimescaleDB — screen_events time-series (PG extension)
  - Redis 7 — session cache, streams, rate limit
  - ClickHouse — funnel analitik (ilerleyen fazda)

### Web Portal (`web/`)
- React 18 + TypeScript + Vite
- TanStack Query (REST calls)
- Zustand (global state)
- WebSocket hook (live feed)

### SDK
- iOS: Swift 5.9, Swift Package Manager
- Android: Kotlin, Gradle

## Klasör Yapısı (Backend)

```
backend/
├── src/
│   ├── api/
│   │   ├── routes/
│   │   │   ├── apps.ts          # App CRUD + SDK config endpoint
│   │   │   ├── events.ts        # Event ingest (HTTP batch)
│   │   │   ├── insights.ts      # Insight tanımla & gönder
│   │   │   ├── funnels.ts       # Funnel/journey CRUD
│   │   │   └── devices.ts       # Device listele & filtrele
│   │   ├── middleware/
│   │   │   ├── auth.ts          # JWT + App API key doğrulama
│   │   │   ├── rateLimiter.ts
│   │   │   └── validator.ts
│   │   └── server.ts            # Fastify instance, plugin register
│   ├── websocket/
│   │   ├── wsServer.ts          # WS sunucu kurulumu
│   │   ├── sdkConnectionManager.ts   # SDK bağlantı havuzu (device → socket)
│   │   ├── portalConnectionManager.ts # Web portal WS bağlantıları
│   │   └── messageRouter.ts     # Gelen WS mesajını ilgili servise yönlendir
│   ├── services/
│   │   ├── appService.ts        # App iş mantığı
│   │   ├── eventService.ts      # Event normalize + persist + broadcast
│   │   ├── insightEngine.ts     # Funnel match, trigger hesaplama
│   │   ├── pushService.ts       # Insight → hedef cihaz push
│   │   ├── configService.ts     # SDK config build & cache
│   │   └── deviceService.ts     # Device registry & last-seen güncelle
│   ├── workers/
│   │   ├── eventProcessor.ts    # Redis Streams consumer worker
│   │   └── funnelMatcher.ts     # Gerçek zamanlı funnel değerlendirme
│   ├── db/
│   │   ├── postgres/
│   │   │   ├── client.ts        # Drizzle + pg pool kurulumu
│   │   │   ├── schema.ts        # Tüm tablo tanımları
│   │   │   └── migrations/      # SQL migration dosyaları (drizzle-kit üretir)
│   │   ├── timescale/
│   │   │   └── client.ts        # TimescaleDB bağlantısı (ayrı pool)
│   │   └── redis/
│   │       └── client.ts        # ioredis singleton
│   ├── shared/
│   │   ├── types/
│   │   │   ├── event.types.ts
│   │   │   ├── insight.types.ts
│   │   │   ├── device.types.ts
│   │   │   └── ws.protocol.ts   # WS mesaj şemaları (SDK ↔ Server)
│   │   ├── errors.ts            # AppError sınıfı + hata kodları
│   │   └── logger.ts            # pino logger
│   └── index.ts                 # Entry point
├── drizzle.config.ts
├── package.json
├── tsconfig.json
├── .env.example
└── docker-compose.yml
```

## WebSocket Mesaj Protokolü

### SDK → Server
```json
// Ekran görüntülenme eventi
{
  "type": "screen_event",
  "api_key": "app_xxx",
  "device_id": "uuid",
  "payload": {
    "screen": "ProductDetailScreen",
    "event": "screen_view",
    "ts": 1713700000000,
    "props": {}
  }
}

// SDK ilk bağlantı (handshake)
{
  "type": "sdk_init",
  "api_key": "app_xxx",
  "device": {
    "id": "uuid",
    "platform": "ios",
    "os_version": "17.4",
    "app_version": "2.1.0",
    "model": "iPhone 15"
  }
}
```

### Server → SDK
```json
// Insight push
{
  "type": "insight",
  "insight_id": "uuid",
  "title": "Özel fırsat!",
  "body": "Bugün %20 indirim",
  "action": { "type": "deeplink", "url": "app://promo/summer" },
  "display": { "style": "banner", "duration_ms": 5000 }
}

// Config güncelleme
{
  "type": "config_update",
  "config": { "flush_interval_ms": 3000, "batch_size": 20 }
}
```

### Server → Portal (live broadcast)
```json
{
  "type": "live_event",
  "app_id": "uuid",
  "device": {
    "id": "...",
    "platform": "ios",
    "os_version": "17.4",
    "model": "iPhone 15",
    "app_version": "2.1.0"
  },
  "screen": "CheckoutScreen",
  "ts": 1713700000000
}
```

## Veritabanı Şeması (Özet)

### PostgreSQL tabloları
- `apps` — uygulama tanımı, api_key, platform, config
- `screens` — hiyerarşik ekran tanımları (parent_id ile ağaç yapısı)
- `devices` — cihaz kaydı, last_seen, os/version bilgisi
- `funnels` — funnel/journey tanımı (steps JSONB)
- `insights` — insight içeriği, hedef, durum

### TimescaleDB
- `screen_events` — hypertable, zaman bazlı ekran event'leri

### Redis
- `session:{token}` — JWT session cache (TTL: 24h)
- `device_conn:{device_id}` — hangi WS socket'a bağlı
- `app_config:{api_key}` — SDK config cache (TTL: 5m)
- Stream: `events:{app_id}` — event processing queue

## Geliştirme Fazları

- [x] **Faz 1** — Backend temel (Fastify + DB + `/apps` CRUD)
- [ ] **Faz 2** — WebSocket gateway (SDK bağlantı yönetimi)
- [ ] **Faz 3** — iOS SDK
- [ ] **Faz 4** — Android SDK
- [ ] **Faz 5** — Web portal (React)
- [ ] **Faz 6** — Insight Engine (funnel matcher + push)

## Önemli Kurallar

1. **Her route Zod ile validate edilmeli** — hiçbir gelen veri doğrudan DB'ye yazılmamalı
2. **API key her SDK isteğinde header'da gelmeli** — `X-API-Key: app_xxx`
3. **JWT portal kullanıcıları için** — `Authorization: Bearer <token>`
4. **Tüm hata yanıtları AppError sınıfından geçmeli** — tutarlı format
5. **DB sorgularında her zaman app_id filtresi** — tenant izolasyonu kritik
6. **WS mesajları MessagePack encode, fallback JSON** — SDK tarafı belirler
7. **Drizzle migration'ları `drizzle-kit generate` ile üretilmeli**, elle yazılmamalı

## Environment Variables

```env
# Server
PORT=3000
NODE_ENV=development

# PostgreSQL (TimescaleDB da aynı port, farklı DB)
DATABASE_URL=postgresql://insight:password@localhost:5432/insight_platform
TIMESCALE_URL=postgresql://insight:password@localhost:5432/insight_events

# Redis
REDIS_URL=redis://localhost:6379

# Auth
JWT_SECRET=change-me-in-production
JWT_EXPIRES_IN=24h

# WebSocket
WS_PORT=3001
```

## Sık Kullanılan Komutlar

```bash
# Geliştirme
npm run dev              # ts-node-dev ile hot reload

# Migration
npm run db:generate      # drizzle-kit generate (schema değişince)
npm run db:migrate       # migration'ları uygula
npm run db:studio        # Drizzle Studio (DB UI)

# Test
npm run test             # vitest
npm run test:watch

# Build
npm run build
npm run start
```

## Faz 1 Tamamlanma Kriterleri

- [ ] `docker-compose up` ile PostgreSQL + TimescaleDB extension + Redis ayağa kalkar
- [ ] `npm run db:migrate` migration'ları hatasız uygular
- [ ] `POST /api/apps` — yeni uygulama oluşturur, api_key üretir
- [ ] `GET /api/apps` — sayfalı liste döner
- [ ] `GET /api/apps/:id` — tek app detayı
- [ ] `PATCH /api/apps/:id` — günceller
- [ ] `DELETE /api/apps/:id` — soft delete
- [ ] `GET /api/apps/:id/sdk-config` — SDK'nın çekeceği config döner
- [ ] Tüm route'lar Zod validation içerir
- [ ] Hata yanıtları tutarlı format: `{ error: { code, message, details? } }`
- [ ] `npm run test` geçiyor (app route'ları için)
