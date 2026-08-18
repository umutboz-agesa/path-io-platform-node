# Faz 2 — WebSocket Gateway

## Ne İnşa Ediyoruz

```
[iOS/Android SDK]
       │
       │  ws://host:3001
       │  msg: sdk_init → cihazı kaydet, bağlantıyı havuza al
       │  msg: screen_event → Redis Stream'e yaz
       ▼
[WS Server :3001]
       │
       ├── sdkConnectionManager   → device_id ↔ socket map
       ├── messageRouter          → type'a göre handler'a yönlendir
       │
       ▼
[Redis Stream: events:{app_id}]
       │
       ▼
[eventProcessor Worker]          → Stream'den oku
       │
       ├── TimescaleDB            → screen_events hypertable'a yaz
       └── portalBroadcast        → bağlı portal WS'lerine live_event gönder
```

---

## Dosya Yapısı (sadece bu fazda üretilecekler)

```
backend/src/
├── websocket/
│   ├── wsServer.ts                 ← WS sunucu, upgrade handler
│   ├── sdkConnectionManager.ts     ← device→socket map, connect/disconnect
│   ├── portalConnectionManager.ts  ← portal tab'ları için WS havuzu
│   ├── messageRouter.ts            ← type discriminator, handler dispatch
│   └── handlers/
│       ├── sdkInitHandler.ts       ← sdk_init mesajını işle
│       └── screenEventHandler.ts   ← screen_event → Redis Stream
│
├── workers/
│   └── eventProcessor.ts           ← Redis Streams consumer
│
├── services/
│   ├── deviceService.ts            ← upsert device, last_seen güncelle
│   └── eventService.ts             ← TimescaleDB'ye yaz, portal'a broadcast
│
└── db/
    └── timescale/
        └── client.ts               ← TimescaleDB pool (ayrı ya da aynı PG pool)
```

---

## Adım 1 — TimescaleDB Bağlantısı & screen_events Tablosu

### `src/db/timescale/client.ts`

```typescript
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'

const pool = new Pool({
  connectionString: process.env.TIMESCALE_URL,
  max: 10,
})

export const tsdb = drizzle(pool)
export const tsdbPool = pool
```

### Migration — `screen_events` hypertable

Drizzle raw SQL migration olarak ekle (`src/db/postgres/migrations/0002_screen_events.sql`):

```sql
CREATE TABLE IF NOT EXISTS screen_events (
  time          TIMESTAMPTZ        NOT NULL,
  app_id        UUID               NOT NULL,
  device_id     TEXT               NOT NULL,
  screen_name   TEXT               NOT NULL,
  event_type    TEXT               NOT NULL DEFAULT 'screen_view',
  duration_ms   INTEGER,
  platform      TEXT,
  os_version    TEXT,
  app_version   TEXT,
  properties    JSONB              DEFAULT '{}'
);

-- Hypertable'a dönüştür (TimescaleDB)
SELECT create_hypertable(
  'screen_events',
  'time',
  if_not_exists => TRUE
);

-- Sorgular için index'ler
CREATE INDEX IF NOT EXISTS idx_screen_events_app_time
  ON screen_events (app_id, time DESC);

CREATE INDEX IF NOT EXISTS idx_screen_events_device
  ON screen_events (device_id, time DESC);

CREATE INDEX IF NOT EXISTS idx_screen_events_screen
  ON screen_events (app_id, screen_name, time DESC);
```

---

## Adım 2 — Shared WS Protokol Tipleri

### `src/shared/types/ws.protocol.ts`

```typescript
// ─── SDK → Server ────────────────────────────────────

export interface SdkInitMessage {
  type: 'sdk_init'
  api_key: string
  device: {
    id: string
    platform: 'ios' | 'android'
    os_version: string
    app_version: string
    model: string
  }
}

export interface ScreenEventMessage {
  type: 'screen_event'
  api_key: string
  device_id: string
  payload: {
    screen: string
    event: 'screen_view' | 'screen_exit' | string
    ts: number          // Unix ms (client timestamp)
    duration_ms?: number
    props?: Record<string, unknown>
  }
}

export type SdkIncomingMessage = SdkInitMessage | ScreenEventMessage

// ─── Server → SDK ────────────────────────────────────

export interface InsightPushMessage {
  type: 'insight'
  insight_id: string
  title: string
  body?: string
  action?: {
    type: 'deeplink' | 'url' | 'dismiss'
    url?: string
  }
  display?: {
    style: 'banner' | 'modal' | 'toast'
    duration_ms?: number
  }
}

export interface ConfigUpdateMessage {
  type: 'config_update'
  config: {
    flush_interval_ms?: number
    batch_size?: number
  }
}

export type SdkOutgoingMessage = InsightPushMessage | ConfigUpdateMessage

// ─── Server → Portal ─────────────────────────────────

export interface LiveEventMessage {
  type: 'live_event'
  app_id: string
  device: {
    id: string
    platform: string
    os_version: string
    app_version: string
    model: string
  }
  screen: string
  event_type: string
  ts: number
}

export type PortalOutgoingMessage = LiveEventMessage
```

---

## Adım 3 — SDK Connection Manager

### `src/websocket/sdkConnectionManager.ts`

```typescript
import WebSocket from 'ws'
import { logger } from '../shared/logger'

interface SdkConnection {
  ws: WebSocket
  appId: string
  deviceId: string
  apiKey: string
  connectedAt: Date
}

class SdkConnectionManager {
  // deviceId → bağlantı bilgisi
  private connections = new Map<string, SdkConnection>()
  // appId → deviceId[]  (hangi app'in kaç cihazı bağlı)
  private appIndex = new Map<string, Set<string>>()

  register(deviceId: string, conn: SdkConnection): void {
    // Aynı cihazdan önceki bağlantı varsa temizle
    this.unregister(deviceId)

    this.connections.set(deviceId, conn)

    if (!this.appIndex.has(conn.appId)) {
      this.appIndex.set(conn.appId, new Set())
    }
    this.appIndex.get(conn.appId)!.add(deviceId)

    logger.info({ deviceId, appId: conn.appId }, 'SDK connected')
  }

  unregister(deviceId: string): void {
    const conn = this.connections.get(deviceId)
    if (!conn) return

    this.connections.delete(deviceId)
    this.appIndex.get(conn.appId)?.delete(deviceId)

    logger.info({ deviceId, appId: conn.appId }, 'SDK disconnected')
  }

  getConnection(deviceId: string): SdkConnection | undefined {
    return this.connections.get(deviceId)
  }

  // Belirli bir app'e bağlı tüm cihazlara mesaj gönder
  broadcastToApp(appId: string, message: object): void {
    const deviceIds = this.appIndex.get(appId)
    if (!deviceIds) return

    const payload = JSON.stringify(message)
    for (const deviceId of deviceIds) {
      const conn = this.connections.get(deviceId)
      if (conn?.ws.readyState === WebSocket.OPEN) {
        conn.ws.send(payload)
      }
    }
  }

  // Belirli cihazlara mesaj gönder
  sendToDevices(deviceIds: string[], message: object): void {
    const payload = JSON.stringify(message)
    for (const deviceId of deviceIds) {
      const conn = this.connections.get(deviceId)
      if (conn?.ws.readyState === WebSocket.OPEN) {
        conn.ws.send(payload)
      }
    }
  }

  stats() {
    return {
      totalConnections: this.connections.size,
      connectedApps: this.appIndex.size,
    }
  }
}

// Singleton
export const sdkConnManager = new SdkConnectionManager()
```

---

## Adım 4 — Portal Connection Manager

### `src/websocket/portalConnectionManager.ts`

```typescript
import WebSocket from 'ws'

interface PortalConnection {
  ws: WebSocket
  userId: string
  // Hangi app'lerin event'lerini dinliyor
  subscribedAppIds: Set<string>
}

class PortalConnectionManager {
  private connections = new Map<string, PortalConnection>()

  register(connId: string, conn: PortalConnection): void {
    this.connections.set(connId, conn)
  }

  unregister(connId: string): void {
    this.connections.delete(connId)
  }

  subscribe(connId: string, appId: string): void {
    this.connections.get(connId)?.subscribedAppIds.add(appId)
  }

  // Belirli app'i dinleyen tüm portal tab'larına broadcast
  broadcastLiveEvent(appId: string, message: object): void {
    const payload = JSON.stringify(message)
    for (const conn of this.connections.values()) {
      if (
        conn.subscribedAppIds.has(appId) &&
        conn.ws.readyState === WebSocket.OPEN
      ) {
        conn.ws.send(payload)
      }
    }
  }
}

export const portalConnManager = new PortalConnectionManager()
```

---

## Adım 5 — Message Handlers

### `src/websocket/handlers/sdkInitHandler.ts`

```typescript
import { SdkInitMessage } from '../../shared/types/ws.protocol'
import { sdkConnManager } from '../sdkConnectionManager'
import { deviceService } from '../../services/deviceService'
import { configService } from '../../services/configService'
import { AppError } from '../../shared/errors'
import WebSocket from 'ws'

export async function handleSdkInit(
  ws: WebSocket,
  msg: SdkInitMessage
): Promise<void> {
  // 1. api_key doğrula, app'i bul
  const app = await configService.getAppByApiKey(msg.api_key)
  if (!app) throw new AppError('UNAUTHORIZED', 'Invalid api_key', 401)

  // 2. Cihazı DB'ye kaydet / güncelle (upsert)
  await deviceService.upsert({
    appId: app.id,
    deviceId: msg.device.id,
    platform: msg.device.platform,
    osVersion: msg.device.os_version,
    appVersion: msg.device.app_version,
    model: msg.device.model,
  })

  // 3. Bağlantıyı havuza al
  sdkConnManager.register(msg.device.id, {
    ws,
    appId: app.id,
    deviceId: msg.device.id,
    apiKey: msg.api_key,
    connectedAt: new Date(),
  })

  // 4. SDK'ya güncel config gönder
  const config = await configService.getSdkConfig(app.id)
  ws.send(JSON.stringify({ type: 'config_update', config }))
}
```

### `src/websocket/handlers/screenEventHandler.ts`

```typescript
import { ScreenEventMessage } from '../../shared/types/ws.protocol'
import { sdkConnManager } from '../sdkConnectionManager'
import { redis } from '../../db/redis/client'
import { AppError } from '../../shared/errors'
import { logger } from '../../shared/logger'

export async function handleScreenEvent(
  msg: ScreenEventMessage
): Promise<void> {
  // Bağlantıdan appId'yi al (init sırasında kaydedildi)
  const conn = sdkConnManager.getConnection(msg.device_id)
  if (!conn) {
    // init olmadan event gelirse yoksay (log)
    logger.warn({ deviceId: msg.device_id }, 'screen_event from unregistered device')
    return
  }

  // Redis Stream'e yaz — worker async işleyecek
  await redis.xadd(
    `events:${conn.appId}`,   // her app'in kendi stream'i
    '*',                       // auto-generated ID
    'app_id',    conn.appId,
    'device_id', msg.device_id,
    'screen',    msg.payload.screen,
    'event',     msg.payload.event,
    'ts',        String(msg.payload.ts),
    'duration',  String(msg.payload.duration_ms ?? 0),
    'platform',  conn.deviceInfo?.platform ?? '',
    'props',     JSON.stringify(msg.payload.props ?? {})
  )
}
```

---

## Adım 6 — Message Router

### `src/websocket/messageRouter.ts`

```typescript
import WebSocket from 'ws'
import { SdkIncomingMessage } from '../shared/types/ws.protocol'
import { handleSdkInit } from './handlers/sdkInitHandler'
import { handleScreenEvent } from './handlers/screenEventHandler'
import { sdkConnManager } from './sdkConnectionManager'
import { logger } from '../shared/logger'

export async function routeMessage(
  ws: WebSocket,
  raw: string | Buffer
): Promise<void> {
  let msg: SdkIncomingMessage

  try {
    msg = JSON.parse(raw.toString()) as SdkIncomingMessage
  } catch {
    ws.send(JSON.stringify({ error: 'Invalid JSON' }))
    return
  }

  try {
    switch (msg.type) {
      case 'sdk_init':
        await handleSdkInit(ws, msg)
        break

      case 'screen_event':
        await handleScreenEvent(msg)
        break

      default:
        logger.warn({ type: (msg as any).type }, 'Unknown WS message type')
    }
  } catch (err: any) {
    logger.error({ err, type: msg.type }, 'WS handler error')
    ws.send(JSON.stringify({
      error: err.message ?? 'Internal error',
      code: err.code ?? 'INTERNAL'
    }))
  }
}
```

---

## Adım 7 — WS Server

### `src/websocket/wsServer.ts`

```typescript
import { WebSocketServer, WebSocket } from 'ws'
import { IncomingMessage } from 'http'
import { nanoid } from 'nanoid'          // npm install nanoid
import { routeMessage } from './messageRouter'
import { sdkConnManager } from './sdkConnectionManager'
import { portalConnManager } from './portalConnectionManager'
import { logger } from '../shared/logger'

export function createWsServer(): WebSocketServer {
  const wss = new WebSocketServer({
    port: Number(process.env.WS_PORT) || 3001,
    // SDK ve Portal için aynı port, path ile ayır
  })

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const url = req.url ?? '/'
    const isPortal = url.startsWith('/portal')
    const isSdk = url.startsWith('/sdk')

    if (isSdk) {
      handleSdkConnection(ws)
    } else if (isPortal) {
      handlePortalConnection(ws, req)
    } else {
      ws.close(1008, 'Unknown connection type')
    }
  })

  wss.on('listening', () => {
    logger.info(`WebSocket server on port ${process.env.WS_PORT || 3001}`)
  })

  return wss
}

// ─── SDK Bağlantısı ──────────────────────────────────────────────────────────

function handleSdkConnection(ws: WebSocket): void {
  ws.on('message', (data) => routeMessage(ws, data as string | Buffer))

  ws.on('close', () => {
    // Hangi device bu socket'a aitti? Connection manager'dan bul
    for (const [deviceId, conn] of (sdkConnManager as any).connections) {
      if (conn.ws === ws) {
        sdkConnManager.unregister(deviceId)
        break
      }
    }
  })

  ws.on('error', (err) => {
    logger.error({ err }, 'SDK WS error')
  })

  // Ping/pong heartbeat — 30sn cevap vermeyeni kopar
  ;(ws as any).isAlive = true
  ws.on('pong', () => { (ws as any).isAlive = true })
}

// ─── Portal Bağlantısı ───────────────────────────────────────────────────────

function handlePortalConnection(ws: WebSocket, req: IncomingMessage): void {
  const connId = nanoid()
  // TODO Faz 5'te JWT doğrulaması eklenecek

  portalConnManager.register(connId, {
    ws,
    userId: 'anonymous',   // Faz 5'te JWT'den alınacak
    subscribedAppIds: new Set(),
  })

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString())
      // Portal'dan tek mesaj bekliyoruz: hangi app'i izlemek istiyor
      if (msg.type === 'subscribe' && msg.app_id) {
        portalConnManager.subscribe(connId, msg.app_id)
        ws.send(JSON.stringify({ type: 'subscribed', app_id: msg.app_id }))
      }
    } catch { /* ignore */ }
  })

  ws.on('close', () => portalConnManager.unregister(connId))
}

// Heartbeat interval — ölü bağlantıları temizle
export function startHeartbeat(wss: WebSocketServer): NodeJS.Timer {
  return setInterval(() => {
    wss.clients.forEach((ws) => {
      if (!(ws as any).isAlive) {
        ws.terminate()
        return
      }
      ;(ws as any).isAlive = false
      ws.ping()
    })
  }, 30_000)
}
```

---

## Adım 8 — Event Processor Worker (Redis Streams Consumer)

### `src/workers/eventProcessor.ts`

```typescript
import { redis } from '../db/redis/client'
import { eventService } from '../services/eventService'
import { logger } from '../shared/logger'

const CONSUMER_GROUP = 'event-processors'
const CONSUMER_NAME = `worker-${process.pid}`
const BLOCK_MS = 2000

/**
 * Redis Streams'ten event okur, TimescaleDB'ye yazar,
 * bağlı portal tab'larına broadcast eder.
 */
export async function startEventProcessor(appIds: string[]): Promise<void> {
  // Her app için consumer group oluştur (varsa hata yoksay)
  for (const appId of appIds) {
    const streamKey = `events:${appId}`
    try {
      await redis.xgroup('CREATE', streamKey, CONSUMER_GROUP, '0', 'MKSTREAM')
    } catch (err: any) {
      if (!err.message.includes('BUSYGROUP')) throw err
    }
  }

  logger.info({ appIds }, 'Event processor started')

  while (true) {
    try {
      // Tüm stream'lerden birden oku
      const streamKeys = appIds.map(id => `events:${id}`)
      const groupIds = appIds.map(() => '>')

      const results = await redis.xreadgroup(
        'GROUP', CONSUMER_GROUP, CONSUMER_NAME,
        'COUNT', '50',
        'BLOCK', String(BLOCK_MS),
        'STREAMS', ...streamKeys, ...groupIds
      ) as any

      if (!results) continue  // timeout, devam

      for (const [streamKey, messages] of results) {
        const appId = streamKey.split(':')[1]

        for (const [msgId, fields] of messages) {
          try {
            await processEvent(appId, fields)
            // İşlendi olarak işaretle
            await redis.xack(streamKey, CONSUMER_GROUP, msgId)
          } catch (err) {
            logger.error({ err, appId, msgId }, 'Failed to process event')
            // xack yapmıyoruz → retry edilecek
          }
        }
      }
    } catch (err) {
      logger.error({ err }, 'Event processor loop error')
      await sleep(1000)
    }
  }
}

async function processEvent(appId: string, fields: string[]): Promise<void> {
  // Redis fields düz array olarak gelir: [key, val, key, val, ...]
  const data: Record<string, string> = {}
  for (let i = 0; i < fields.length; i += 2) {
    data[fields[i]] = fields[i + 1]
  }

  await eventService.process({
    appId,
    deviceId:   data.device_id,
    screenName: data.screen,
    eventType:  data.event,
    ts:         new Date(Number(data.ts)),
    durationMs: Number(data.duration) || undefined,
    platform:   data.platform,
    properties: JSON.parse(data.props || '{}'),
  })
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
```

---

## Adım 9 — Event Service (TimescaleDB + Broadcast)

### `src/services/eventService.ts`

```typescript
import { tsdbPool } from '../db/timescale/client'
import { portalConnManager } from '../websocket/portalConnectionManager'
import { LiveEventMessage } from '../shared/types/ws.protocol'
import { deviceService } from './deviceService'
import { logger } from '../shared/logger'

interface ProcessEventInput {
  appId: string
  deviceId: string
  screenName: string
  eventType: string
  ts: Date
  durationMs?: number
  platform?: string
  properties: Record<string, unknown>
}

export const eventService = {
  async process(input: ProcessEventInput): Promise<void> {
    // 1. TimescaleDB'ye yaz
    await tsdbPool.query(
      `INSERT INTO screen_events
         (time, app_id, device_id, screen_name, event_type, duration_ms, platform, properties)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        input.ts,
        input.appId,
        input.deviceId,
        input.screenName,
        input.eventType,
        input.durationMs ?? null,
        input.platform ?? null,
        JSON.stringify(input.properties),
      ]
    )

    // 2. Cihazın last_seen'ini güncelle
    await deviceService.updateLastSeen(input.appId, input.deviceId)

    // 3. Portal'a broadcast
    const device = await deviceService.get(input.appId, input.deviceId)

    const liveEvent: LiveEventMessage = {
      type: 'live_event',
      app_id: input.appId,
      device: {
        id: input.deviceId,
        platform: input.platform ?? device?.platform ?? '',
        os_version: device?.osVersion ?? '',
        app_version: device?.appVersion ?? '',
        model: device?.model ?? '',
      },
      screen: input.screenName,
      event_type: input.eventType,
      ts: input.ts.getTime(),
    }

    portalConnManager.broadcastLiveEvent(input.appId, liveEvent)

    logger.debug({ appId: input.appId, screen: input.screenName }, 'Event processed')
  },
}
```

---

## Adım 10 — index.ts'e WS Server & Worker Ekle

`src/index.ts`'e şunu ekle:

```typescript
import { createWsServer, startHeartbeat } from './websocket/wsServer'
import { startEventProcessor } from './workers/eventProcessor'
import { appService } from './services/appService'

async function main() {
  // ... mevcut Fastify setup ...

  // WebSocket server başlat
  const wss = createWsServer()
  startHeartbeat(wss)

  // Aktif app'lerin ID'lerini al ve worker başlat
  const apps = await appService.listActive()
  const appIds = apps.map(a => a.id)

  if (appIds.length > 0) {
    // Worker'ı ayrı bir async döngüde başlat, main'i bloklamasın
    startEventProcessor(appIds).catch(err => {
      logger.error({ err }, 'Event processor crashed')
    })
  }
}
```

> **Not:** Yeni bir app oluşturulduğunda worker'a yeni stream eklenmesi gerekir.
> Bunu `POST /api/apps` handler'ında Redis'e bir sinyal yayarak (pub/sub) yapacağız.
> Şimdilik uygulama başlangıcında mevcut app'ler için yeterli.

---

## Adım 11 — Manuel Test

### WS bağlantısını test et (wscat ile)

```bash
npm install -g wscat

# SDK bağlantısı aç
wscat -c ws://localhost:3001/sdk

# sdk_init gönder
{"type":"sdk_init","api_key":"<faz1'de üretilen api_key>","device":{"id":"test-device-001","platform":"ios","os_version":"17.4","app_version":"1.0.0","model":"iPhone 15"}}

# screen_event gönder
{"type":"screen_event","api_key":"<api_key>","device_id":"test-device-001","payload":{"screen":"HomeScreen","event":"screen_view","ts":1713700000000}}

# Birkaç event daha
{"type":"screen_event","api_key":"<api_key>","device_id":"test-device-001","payload":{"screen":"ProductDetailScreen","event":"screen_view","ts":1713700005000}}
```

### TimescaleDB'de event'leri kontrol et

```bash
docker exec -it insight_postgres psql -U insight -d insight_platform

SELECT time, device_id, screen_name, event_type
FROM screen_events
ORDER BY time DESC
LIMIT 10;
```

### Portal subscription test et

```bash
# Ayrı terminal
wscat -c ws://localhost:3001/portal

# App'i subscribe et
{"type":"subscribe","app_id":"<app_uuid>"}

# SDK'dan event gönderince burada live_event mesajı görünmeli
```

---

## Faz 2 Kontrol Listesi

- [ ] `ws://localhost:3001/sdk` bağlantısı açılıyor
- [ ] `sdk_init` mesajı cihazı DB'ye kaydediyor, config_update dönüyor
- [ ] `screen_event` mesajı Redis Stream'e yazılıyor
- [ ] Event processor stream'i tüketiyor
- [ ] TimescaleDB `screen_events` tablosunda kayıtlar oluşuyor
- [ ] Portal `/portal` path'ine bağlanıp `subscribe` sonrası `live_event` alıyor
- [ ] 30sn ping/pong heartbeat çalışıyor (ölü bağlantı temizleniyor)
- [ ] Sunucu yeniden başlatılınca worker eski consumer group'u devralıyor

---

## Faz 2 Sonrası Durum

```
✅ Faz 1 — Backend temel (Fastify + DB + /apps CRUD)
✅ Faz 2 — WebSocket gateway (SDK bağlantı + event akışı)
⬜ Faz 3 — iOS SDK
⬜ Faz 4 — Android SDK
⬜ Faz 5 — Web portal (React)
⬜ Faz 6 — Insight Engine (funnel matcher + push)
```

Faz 3'e geçmeden önce Faz 2 kontrol listesinin tamamlandığından emin ol.
Özellikle TimescaleDB'deki veri ve portal live feed testi kritik — bunlar çalışmadan
iOS/Android SDK geliştirilmeye başlanmamalı.
