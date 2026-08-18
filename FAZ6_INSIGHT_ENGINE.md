# Faz 6 — Insight Engine: Funnel Matcher & Push

## Genel Bakış

Insight Engine, platformun en karmaşık parçasıdır. Üç sorumluluğu vardır:

1. **Funnel Matcher** — Her gelen screen_event'i değerlendirir, cihazın tanımlı bir
   funnel'ın hangi adımında olduğunu hesaplar, tamamlama veya timeout durumunu tespit eder.

2. **Trigger Evaluator** — Funnel tamamlanma veya belirli bir ekran eşiğinde,
   operatörün tanımladığı insight'ın tetiklenip tetiklenmeyeceğine karar verir.

3. **Push Dispatcher** — Tetiklenen insight'ı hedef cihaz(lar)a WebSocket üzerinden
   iletir; tüm app, filtreli cihaz listesi veya tek cihaz hedefleme desteklenir.

---

## Sistem Akışı

```
[screen_event gelir]
        │
        ▼
[Redis Stream: events:{app_id}]
        │
        ▼
[funnelMatcher Worker]
        │
        ├─ Aktif funnels'ı Redis cache'ten al
        │
        ├─ Bu cihazın mevcut funnel state'ini al
        │   (Redis: funnel_state:{funnel_id}:{device_id})
        │
        ├─ Ekran, funnel'ın bir sonraki adımıyla eşleşiyor mu?
        │
        ├─ EVET → state'i ilerlet, timeout'u resetle
        │   └─ Son adım mı? → FUNNEL_COMPLETED event'i yayınla
        │
        └─ HAYIR → adım eşleşmedi
            └─ Timeout aşıldı mı? → FUNNEL_TIMEOUT yayınla
                                     state'i sıfırla

[FUNNEL_COMPLETED / FUNNEL_TIMEOUT]
        │
        ▼
[triggerEvaluator]
        │
        ├─ Bu funnel'a bağlı aktif insight var mı?
        ├─ Cihaz hedef kriterlerine giriyor mu?
        │   (platform, os_version, app_version filtresi)
        ├─ Bu cihaza daha önce gönderildi mi? (rate limit)
        │
        └─ Tüm koşullar sağlanıyor → pushDispatcher'ı çağır

[pushDispatcher]
        │
        ├─ sdkConnectionManager'dan socket'ı al
        ├─ WS üzerinden insight mesajı gönder
        └─ insight_deliveries tablosuna kayıt yaz
```

---

## Veritabanı Şeması (Faz 6 ekleri)

### PostgreSQL — yeni tablolar

```sql
-- Funnel'ın her adımı
-- (funnels tablosundaki steps JSONB'yi normalize ediyoruz)
-- Yine de steps JSONB'de kalabilir, aşağıdaki tablo opsiyonel
-- Öneri: JSONB'de tut, query için GIN index ekle

-- Funnel adım structure (JSONB içinde)
-- {
--   "steps": [
--     {
--       "order": 1,
--       "screen": "HomeScreen",           -- ekran adı (tam eşleşme veya pattern)
--       "match_type": "exact|prefix|regex",
--       "conditions": {                   -- opsiyonel ek koşullar
--         "min_duration_ms": 2000,        -- ekranda en az 2 sn
--         "event_type": "screen_exit"     -- view değil exit'i bekle
--       },
--       "timeout_ms": 300000              -- bu adım için max bekleme (5dk)
--     }
--   ],
--   "global_timeout_ms": 1800000         -- tüm funnel için max süre (30dk)
-- }

-- Insight teslim kayıtları
CREATE TABLE insight_deliveries (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  insight_id    UUID NOT NULL REFERENCES insights(id),
  app_id        UUID NOT NULL,
  device_id     TEXT NOT NULL,
  delivered_at  TIMESTAMPTZ DEFAULT now(),
  status        TEXT DEFAULT 'delivered',  -- delivered | failed | dismissed
  funnel_id     UUID REFERENCES funnels(id),
  trigger_ctx   JSONB DEFAULT '{}'         -- hangi adımda, ne zaman tetiklendi
);

CREATE INDEX idx_deliveries_insight ON insight_deliveries (insight_id, device_id);
CREATE INDEX idx_deliveries_device  ON insight_deliveries (device_id, delivered_at DESC);

-- Insight'a önce frekans limiti ekle
ALTER TABLE insights ADD COLUMN IF NOT EXISTS
  frequency JSONB DEFAULT '{"max_per_device": 1, "window_hours": 0}';
-- window_hours: 0 = tüm zamanlarda 1 kez, 24 = her 24 saatte 1 kez
```

### Redis Key Yapısı (Faz 6)

```
funnel_state:{funnel_id}:{device_id}
  Hash alanları:
    current_step    → "2"               (kaçıncı adımda)
    started_at      → "1713700000000"   (funnel başlangıcı, Unix ms)
    step_entered_at → "1713700010000"   (bu adıma girişi)
    completed       → "0" | "1"
  TTL: global_timeout_ms + buffer

funnels_cache:{app_id}
  String (JSON)  → aktif funnels listesi
  TTL: 60 saniye

insight_sent:{insight_id}:{device_id}
  String → "1"
  TTL: frequency.window_hours * 3600  (0 ise TTL yok = kalıcı)

active_apps
  Set → app_id listesi (worker hangi stream'leri dinleyeceğini bilir)
```

---

## Dosya Yapısı

```
backend/src/
├── workers/
│   ├── eventProcessor.ts          (Faz 2'den — genişletilecek)
│   └── funnelMatcher.ts           ← YENİ — funnel state machine
│
├── services/
│   ├── insightEngine.ts           ← YENİ — trigger değerlendirici
│   ├── pushService.ts             ← YENİ — WS push dispatcher
│   └── funnelService.ts           ← YENİ — CRUD + cache invalidation
│
├── api/routes/
│   ├── funnels.ts                 ← YENİ — funnel CRUD endpoint'leri
│   └── insights.ts                ← YENİ — insight CRUD + manual push
│
└── shared/types/
    └── engine.types.ts            ← YENİ — FunnelState, TriggerContext
```

---

## Adım 1 — Shared Types

### `src/shared/types/engine.types.ts`

```typescript
// Bir funnel adımının tanımı (JSONB'den parse edilir)
export interface FunnelStep {
  order: number
  screen: string
  match_type: 'exact' | 'prefix' | 'regex'
  conditions?: {
    min_duration_ms?: number
    event_type?: string        // 'screen_view' | 'screen_exit'
    props?: Record<string, unknown>  // payload.props içinde olmalı
  }
  timeout_ms?: number          // Bu adıma özel timeout
}

export interface FunnelDefinition {
  id: string
  appId: string
  name: string
  steps: FunnelStep[]
  globalTimeoutMs: number
  isActive: boolean
}

// Redis'te saklanan cihaz başına funnel durumu
export interface FunnelState {
  funnelId: string
  deviceId: string
  currentStep: number          // 0-indexed
  startedAt: number            // Unix ms
  stepEnteredAt: number        // Unix ms
  completed: boolean
}

// Trigger değerlendiriciye giden bağlam
export interface TriggerContext {
  funnelId: string
  deviceId: string
  appId: string
  completedAt: number
  stepsCompleted: number
  totalSteps: number
  triggerReason: 'funnel_completed' | 'funnel_timeout' | 'screen_match'
  screenName: string
}

// Push dispatcher'a giden hedef tanımı
export interface InsightTarget {
  type: 'all' | 'device_list' | 'filter'
  deviceIds?: string[]
  filter?: {
    platform?: 'ios' | 'android'
    osVersion?: string          // '17.*' gibi prefix match
    appVersion?: string
  }
}
```

---

## Adım 2 — Funnel Matcher Worker

### `src/workers/funnelMatcher.ts`

```typescript
import { redis } from '../db/redis/client'
import { funnelService } from '../services/funnelService'
import { insightEngine } from '../services/insightEngine'
import { FunnelDefinition, FunnelState, TriggerContext } from '../shared/types/engine.types'
import { logger } from '../shared/logger'

const CONSUMER_GROUP = 'funnel-matchers'
const CONSUMER_NAME  = `matcher-${process.pid}`

export async function startFunnelMatcher(appIds: string[]): Promise<void> {
  // Consumer group'ları oluştur
  for (const appId of appIds) {
    const key = `events:${appId}`
    try {
      await redis.xgroup('CREATE', key, CONSUMER_GROUP, '$', 'MKSTREAM')
      // '$' → sadece yeni mesajları al (eventProcessor zaten eskilerini işliyor)
    } catch (err: any) {
      if (!err.message.includes('BUSYGROUP')) throw err
    }
  }

  logger.info({ appIds }, 'Funnel matcher started')

  while (true) {
    try {
      const streamKeys = appIds.map(id => `events:${id}`)
      const groupIds   = appIds.map(() => '>')

      const results = await redis.xreadgroup(
        'GROUP', CONSUMER_GROUP, CONSUMER_NAME,
        'COUNT', '100',
        'BLOCK', '2000',
        'STREAMS', ...streamKeys, ...groupIds
      ) as any

      if (!results) continue

      for (const [streamKey, messages] of results) {
        const appId = streamKey.split(':')[1]

        // Bu app'in aktif funnel'larını cache'ten al
        const funnels = await funnelService.getActiveFunnels(appId)
        if (funnels.length === 0) {
          // Funnel yoksa mesajları ack et, devam et
          for (const [msgId] of messages) {
            await redis.xack(streamKey, CONSUMER_GROUP, msgId)
          }
          continue
        }

        for (const [msgId, fields] of messages) {
          const data = parseFields(fields)
          await matchEvent(appId, data, funnels)
          await redis.xack(streamKey, CONSUMER_GROUP, msgId)
        }
      }
    } catch (err) {
      logger.error({ err }, 'Funnel matcher loop error')
      await sleep(1000)
    }
  }
}

// ─── Core Matching Logic ──────────────────────────────────────────────────────

async function matchEvent(
  appId: string,
  event: Record<string, string>,
  funnels: FunnelDefinition[]
): Promise<void> {
  const deviceId  = event.device_id
  const screen    = event.screen
  const eventType = event.event
  const ts        = Number(event.ts)

  for (const funnel of funnels) {
    await evaluateFunnel(funnel, deviceId, appId, screen, eventType, ts)
  }
}

async function evaluateFunnel(
  funnel:    FunnelDefinition,
  deviceId:  string,
  appId:     string,
  screen:    string,
  eventType: string,
  ts:        number
): Promise<void> {
  const stateKey = `funnel_state:${funnel.id}:${deviceId}`

  // Mevcut state'i al
  let state = await getFunnelState(stateKey)

  // ─── Global timeout kontrolü ─────────────────────────────
  if (state && !state.completed) {
    const elapsed = ts - state.startedAt
    if (elapsed > funnel.globalTimeoutMs) {
      await handleTimeout(funnel, state, appId, deviceId, screen)
      await deleteFunnelState(stateKey)
      state = null
    }
  }

  // ─── State yoksa: funnel ilk adımını bekle ───────────────
  if (!state) {
    const firstStep = funnel.steps[0]
    if (matchesStep(firstStep, screen, eventType)) {
      if (await checkStepConditions(firstStep, eventType, ts)) {
        state = {
          funnelId: funnel.id,
          deviceId,
          currentStep: 1,              // 0. adımı geçtik, 1. adımı bekliyoruz
          startedAt: ts,
          stepEnteredAt: ts,
          completed: false,
        }
        await saveFunnelState(stateKey, state, funnel.globalTimeoutMs)
        logger.debug({ deviceId, funnel: funnel.name, step: 0 }, 'Funnel started')
      }
    }
    return
  }

  // Zaten tamamlanmışsa işleme
  if (state.completed) return

  // ─── Adım timeout kontrolü ───────────────────────────────
  const currentStepDef = funnel.steps[state.currentStep - 1]
  const stepTimeout    = currentStepDef?.timeout_ms ?? funnel.globalTimeoutMs
  const stepElapsed    = ts - state.stepEnteredAt

  if (stepElapsed > stepTimeout) {
    await handleTimeout(funnel, state, appId, deviceId, screen)
    await deleteFunnelState(stateKey)
    return
  }

  // ─── Sonraki adımla eşleşiyor mu? ────────────────────────
  const nextStep = funnel.steps[state.currentStep]
  if (!nextStep) return

  if (!matchesStep(nextStep, screen, eventType)) return
  if (!await checkStepConditions(nextStep, eventType, ts)) return

  // Adımı ilerlet
  state.currentStep    += 1
  state.stepEnteredAt   = ts

  // ─── Funnel tamamlandı mı? ───────────────────────────────
  if (state.currentStep > funnel.steps.length) {
    state.completed = true
    await saveFunnelState(stateKey, state, 300_000) // 5dk sonra temizle

    const ctx: TriggerContext = {
      funnelId:        funnel.id,
      deviceId,
      appId,
      completedAt:     ts,
      stepsCompleted:  funnel.steps.length,
      totalSteps:      funnel.steps.length,
      triggerReason:   'funnel_completed',
      screenName:      screen,
    }

    logger.info({ deviceId, funnel: funnel.name }, 'Funnel completed')
    await insightEngine.evaluate(ctx)

  } else {
    await saveFunnelState(stateKey, state, funnel.globalTimeoutMs)
    logger.debug(
      { deviceId, funnel: funnel.name, step: state.currentStep },
      'Funnel step advanced'
    )
  }
}

// ─── Step Matching ─────────────────────────────────────────────────────────────

function matchesStep(step: any, screen: string, eventType: string): boolean {
  // event_type kontrolü
  if (step.conditions?.event_type && step.conditions.event_type !== eventType) {
    return false
  }

  switch (step.match_type) {
    case 'exact':
      return screen === step.screen

    case 'prefix':
      return screen.startsWith(step.screen)

    case 'regex':
      try {
        return new RegExp(step.screen).test(screen)
      } catch {
        return false
      }

    default:
      return screen === step.screen
  }
}

async function checkStepConditions(
  step:      any,
  eventType: string,
  ts:        number
): Promise<boolean> {
  // min_duration_ms — sadece screen_exit event'te anlamlı
  if (step.conditions?.min_duration_ms && eventType === 'screen_exit') {
    // duration_ms event payload'ında geliyor,
    // burada event'ten parse etmek gerekiyor — şimdilik true dön
    // Faz 6 refactor'unda event'i tam parse edip geç
  }
  return true
}

// ─── Timeout Handler ───────────────────────────────────────────────────────────

async function handleTimeout(
  funnel:   FunnelDefinition,
  state:    FunnelState,
  appId:    string,
  deviceId: string,
  screen:   string
): Promise<void> {
  logger.debug({ deviceId, funnel: funnel.name }, 'Funnel timeout')

  const ctx: TriggerContext = {
    funnelId:        funnel.id,
    deviceId,
    appId,
    completedAt:     Date.now(),
    stepsCompleted:  state.currentStep,
    totalSteps:      funnel.steps.length,
    triggerReason:   'funnel_timeout',
    screenName:      screen,
  }

  await insightEngine.evaluate(ctx)
}

// ─── Redis State Helpers ──────────────────────────────────────────────────────

async function getFunnelState(key: string): Promise<FunnelState | null> {
  const raw = await redis.hgetall(key)
  if (!raw || !raw.funnel_id) return null
  return {
    funnelId:     raw.funnel_id,
    deviceId:     raw.device_id,
    currentStep:  Number(raw.current_step),
    startedAt:    Number(raw.started_at),
    stepEnteredAt: Number(raw.step_entered_at),
    completed:    raw.completed === '1',
  }
}

async function saveFunnelState(
  key:       string,
  state:     FunnelState,
  ttlMs:     number
): Promise<void> {
  await redis.hset(key, {
    funnel_id:      state.funnelId,
    device_id:      state.deviceId,
    current_step:   String(state.currentStep),
    started_at:     String(state.startedAt),
    step_entered_at: String(state.stepEnteredAt),
    completed:      state.completed ? '1' : '0',
  })
  await redis.pexpire(key, ttlMs + 60_000) // biraz buffer
}

async function deleteFunnelState(key: string): Promise<void> {
  await redis.del(key)
}

const parseFields = (fields: string[]): Record<string, string> => {
  const out: Record<string, string> = {}
  for (let i = 0; i < fields.length; i += 2) out[fields[i]] = fields[i + 1]
  return out
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
```

---

## Adım 3 — Funnel Service (CRUD + Cache)

### `src/services/funnelService.ts`

```typescript
import { db } from '../db/postgres/client'
import { redis } from '../db/redis/client'
import { funnels } from '../db/postgres/schema'
import { eq, and } from 'drizzle-orm'
import { FunnelDefinition } from '../shared/types/engine.types'
import { logger } from '../shared/logger'

const CACHE_TTL = 60 // saniye

export const funnelService = {
  // ─── CRUD ──────────────────────────────────────────────────────────────────

  async create(input: {
    appId: string
    name: string
    steps: FunnelDefinition['steps']
    globalTimeoutMs?: number
  }) {
    const [row] = await db.insert(funnels).values({
      appId: input.appId,
      name: input.name,
      steps: input.steps,
      globalTimeoutMs: input.globalTimeoutMs ?? 1_800_000, // 30dk default
      isActive: true,
    }).returning()

    await this.invalidateCache(input.appId)
    return row
  },

  async update(id: string, appId: string, input: Partial<{
    name: string
    steps: FunnelDefinition['steps']
    globalTimeoutMs: number
    isActive: boolean
  }>) {
    const [row] = await db
      .update(funnels)
      .set({ ...input, updatedAt: new Date() })
      .where(and(eq(funnels.id, id), eq(funnels.appId, appId)))
      .returning()

    await this.invalidateCache(appId)
    return row
  },

  async delete(id: string, appId: string) {
    await db
      .update(funnels)
      .set({ isActive: false })
      .where(and(eq(funnels.id, id), eq(funnels.appId, appId)))

    await this.invalidateCache(appId)
  },

  // ─── Cache ─────────────────────────────────────────────────────────────────

  async getActiveFunnels(appId: string): Promise<FunnelDefinition[]> {
    const cacheKey = `funnels_cache:${appId}`
    const cached   = await redis.get(cacheKey)

    if (cached) {
      return JSON.parse(cached) as FunnelDefinition[]
    }

    const rows = await db
      .select()
      .from(funnels)
      .where(and(eq(funnels.appId, appId), eq(funnels.isActive, true)))

    const result: FunnelDefinition[] = rows.map(r => ({
      id:             r.id,
      appId:          r.appId,
      name:           r.name,
      steps:          r.steps as FunnelDefinition['steps'],
      globalTimeoutMs: r.globalTimeoutMs ?? 1_800_000,
      isActive:       r.isActive,
    }))

    await redis.setex(cacheKey, CACHE_TTL, JSON.stringify(result))
    return result
  },

  async invalidateCache(appId: string): Promise<void> {
    await redis.del(`funnels_cache:${appId}`)
    logger.debug({ appId }, 'Funnel cache invalidated')
  },
}
```

---

## Adım 4 — Insight Engine (Trigger Evaluator)

### `src/services/insightEngine.ts`

```typescript
import { db } from '../db/postgres/client'
import { redis } from '../db/redis/client'
import { insights, insightDeliveries } from '../db/postgres/schema'
import { eq, and } from 'drizzle-orm'
import { pushService } from './pushService'
import { deviceService } from './deviceService'
import { TriggerContext, InsightTarget } from '../shared/types/engine.types'
import { logger } from '../shared/logger'

export const insightEngine = {
  async evaluate(ctx: TriggerContext): Promise<void> {
    // Bu funnel'a bağlı aktif insight'ları bul
    const activeInsights = await db
      .select()
      .from(insights)
      .where(
        and(
          eq(insights.funnelId, ctx.funnelId),
          eq(insights.appId, ctx.appId),
          eq(insights.status, 'active')
        )
      )

    if (activeInsights.length === 0) return

    for (const insight of activeInsights) {
      await this.processInsight(insight, ctx)
    }
  },

  async processInsight(insight: any, ctx: TriggerContext): Promise<void> {
    const target: InsightTarget = insight.target as InsightTarget

    // ─── Cihaz hedef kontrolü ──────────────────────────────────────────────
    const inTarget = await this.isDeviceInTarget(
      ctx.deviceId,
      ctx.appId,
      target
    )
    if (!inTarget) {
      logger.debug(
        { deviceId: ctx.deviceId, insightId: insight.id },
        'Device not in target, skipping'
      )
      return
    }

    // ─── Rate limit / frekans kontrolü ───────────────────────────────────
    const canSend = await this.checkFrequency(insight)
    if (!canSend) {
      logger.debug(
        { deviceId: ctx.deviceId, insightId: insight.id },
        'Frequency limit hit, skipping'
      )
      return
    }

    // ─── Push et ──────────────────────────────────────────────────────────
    await pushService.send({
      insightId: insight.id,
      appId: ctx.appId,
      target,
      payload: {
        type: 'insight',
        insight_id: insight.id,
        title: insight.title,
        body: insight.body ?? undefined,
        action: insight.action ?? undefined,
        display: (insight.action as any)?.display ?? { style: 'banner', duration_ms: 5000 },
      },
      triggerCtx: ctx,
    })
  },

  // ─── Hedef kontrolü ──────────────────────────────────────────────────────

  async isDeviceInTarget(
    deviceId: string,
    appId:    string,
    target:   InsightTarget
  ): Promise<boolean> {
    if (target.type === 'all') return true

    if (target.type === 'device_list') {
      return target.deviceIds?.includes(deviceId) ?? false
    }

    if (target.type === 'filter' && target.filter) {
      const device = await deviceService.get(appId, deviceId)
      if (!device) return false

      const f = target.filter

      if (f.platform && device.platform !== f.platform) return false

      if (f.osVersion) {
        // Prefix match: '17.*' → '17.' ile başlıyorsa
        const prefix = f.osVersion.replace('*', '')
        if (!device.osVersion.startsWith(prefix)) return false
      }

      if (f.appVersion) {
        const prefix = f.appVersion.replace('*', '')
        if (!device.appVersion.startsWith(prefix)) return false
      }

      return true
    }

    return false
  },

  // ─── Frekans kontrolü ────────────────────────────────────────────────────

  async checkFrequency(insight: any): Promise<boolean> {
    const freq = insight.frequency as {
      max_per_device: number
      window_hours: number
    } | null

    if (!freq) return true

    const key = `insight_sent:${insight.id}:${insight.device_id ?? 'global'}`
    const current = await redis.get(key)

    if (current && Number(current) >= freq.max_per_device) return false

    return true
  },

  // ─── Manuel (operatör tetiklemeli) insight gönderimi ─────────────────────

  async sendManual(input: {
    insightId: string
    appId:     string
    target:    InsightTarget
  }): Promise<{ sent: number; failed: number }> {
    const [insight] = await db
      .select()
      .from(insights)
      .where(
        and(
          eq(insights.id, input.insightId),
          eq(insights.appId, input.appId)
        )
      )

    if (!insight) throw new Error('Insight not found')

    return pushService.send({
      insightId: insight.id,
      appId: input.appId,
      target: input.target,
      payload: {
        type: 'insight',
        insight_id: insight.id,
        title: insight.title,
        body: insight.body ?? undefined,
        action: insight.action ?? undefined,
        display: { style: 'banner', duration_ms: 5000 },
      },
      triggerCtx: null,
    })
  },
}
```

---

## Adım 5 — Push Service (Dispatcher)

### `src/services/pushService.ts`

```typescript
import { sdkConnManager } from '../websocket/sdkConnectionManager'
import { deviceService } from './deviceService'
import { db } from '../db/postgres/client'
import { redis } from '../db/redis/client'
import { insightDeliveries } from '../db/postgres/schema'
import { InsightTarget, TriggerContext } from '../shared/types/engine.types'
import { InsightPushMessage } from '../shared/types/ws.protocol'
import { logger } from '../shared/logger'

interface SendInput {
  insightId:  string
  appId:      string
  target:     InsightTarget
  payload:    InsightPushMessage
  triggerCtx: TriggerContext | null
}

export const pushService = {
  async send(input: SendInput): Promise<{ sent: number; failed: number }> {
    // Hedef cihazları belirle
    const deviceIds = await this.resolveTargetDevices(
      input.appId,
      input.target
    )

    if (deviceIds.length === 0) {
      logger.warn({ insightId: input.insightId }, 'No target devices found')
      return { sent: 0, failed: 0 }
    }

    let sent = 0
    let failed = 0
    const payload = JSON.stringify(input.payload)

    for (const deviceId of deviceIds) {
      const success = await this.pushToDevice(deviceId, payload)

      // Teslim kaydı yaz
      await db.insert(insightDeliveries).values({
        insightId:  input.insightId,
        appId:      input.appId,
        deviceId,
        status:     success ? 'delivered' : 'failed',
        funnelId:   input.triggerCtx?.funnelId ?? null,
        triggerCtx: input.triggerCtx ?? {},
      })

      // Rate limit key'ini güncelle
      await this.recordSent(input.insightId, deviceId)

      if (success) sent++
      else failed++
    }

    logger.info(
      { insightId: input.insightId, sent, failed },
      'Insight push complete'
    )

    return { sent, failed }
  },

  // ─── Cihaz listesini çöz ──────────────────────────────────────────────────

  async resolveTargetDevices(
    appId:  string,
    target: InsightTarget
  ): Promise<string[]> {
    switch (target.type) {
      case 'all': {
        // Tüm bağlı cihazlar (şu an WS üzerinde olan)
        // Önce online olanları dene, sonra tüm registered devices
        const connected = sdkConnManager.getConnectedDeviceIds(appId)
        return connected
      }

      case 'device_list':
        return target.deviceIds ?? []

      case 'filter': {
        const devices = await deviceService.listByFilter(appId, target.filter ?? {})
        return devices.map(d => d.deviceId)
      }

      default:
        return []
    }
  },

  // ─── Tek cihaza push ──────────────────────────────────────────────────────

  async pushToDevice(deviceId: string, payload: string): Promise<boolean> {
    const conn = sdkConnManager.getConnection(deviceId)

    if (!conn || conn.ws.readyState !== 1 /* OPEN */) {
      // Cihaz offline — şimdilik false dön
      // TODO: offline queue (Faz 7 opsiyonel)
      logger.debug({ deviceId }, 'Device offline, insight not delivered')
      return false
    }

    try {
      conn.ws.send(payload)
      return true
    } catch (err) {
      logger.error({ err, deviceId }, 'Failed to send insight via WS')
      return false
    }
  },

  // ─── Gönderim kaydı (rate limit) ─────────────────────────────────────────

  async recordSent(insightId: string, deviceId: string): Promise<void> {
    const key = `insight_sent:${insightId}:${deviceId}`
    await redis.incr(key)
    // TTL yoksa 365 gün koy (kalıcı gibi davranır)
    const ttl = await redis.ttl(key)
    if (ttl === -1) {
      await redis.expire(key, 365 * 24 * 3600)
    }
  },
}
```

> `sdkConnectionManager`'a `getConnectedDeviceIds(appId)` metodu eklenecek:
>
> ```typescript
> getConnectedDeviceIds(appId: string): string[] {
>   return Array.from(this.appIndex.get(appId) ?? [])
> }
> ```

---

## Adım 6 — API Route'ları

### `src/api/routes/funnels.ts`

```typescript
import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { funnelService } from '../../services/funnelService'
import { AppError } from '../../shared/errors'

const FunnelStepSchema = z.object({
  order:       z.number().int().min(1),
  screen:      z.string().min(1),
  match_type:  z.enum(['exact', 'prefix', 'regex']).default('exact'),
  conditions:  z.object({
    min_duration_ms: z.number().optional(),
    event_type:      z.string().optional(),
  }).optional(),
  timeout_ms:  z.number().optional(),
})

const CreateFunnelSchema = z.object({
  name:              z.string().min(1).max(100),
  steps:             z.array(FunnelStepSchema).min(2).max(20),
  global_timeout_ms: z.number().min(60_000).max(86_400_000).default(1_800_000),
})

export async function funnelRoutes(app: FastifyInstance) {
  // POST /api/apps/:appId/funnels
  app.post('/:appId/funnels', async (req, reply) => {
    const { appId } = req.params as { appId: string }
    const body = CreateFunnelSchema.parse(req.body)

    const funnel = await funnelService.create({
      appId,
      name:            body.name,
      steps:           body.steps,
      globalTimeoutMs: body.global_timeout_ms,
    })

    return reply.status(201).send({ data: funnel })
  })

  // GET /api/apps/:appId/funnels
  app.get('/:appId/funnels', async (req, reply) => {
    const { appId } = req.params as { appId: string }
    const funnelList = await funnelService.getActiveFunnels(appId)
    return { data: funnelList }
  })

  // PATCH /api/apps/:appId/funnels/:id
  app.patch('/:appId/funnels/:id', async (req, reply) => {
    const { appId, id } = req.params as { appId: string; id: string }
    const body = CreateFunnelSchema.partial().parse(req.body)

    const updated = await funnelService.update(id, appId, {
      name:            body.name,
      steps:           body.steps,
      globalTimeoutMs: body.global_timeout_ms,
    })

    return { data: updated }
  })

  // DELETE /api/apps/:appId/funnels/:id
  app.delete('/:appId/funnels/:id', async (req, reply) => {
    const { appId, id } = req.params as { appId: string; id: string }
    await funnelService.delete(id, appId)
    return reply.status(204).send()
  })
}
```

### `src/api/routes/insights.ts`

```typescript
import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { insightEngine } from '../../services/insightEngine'
import { db } from '../../db/postgres/client'
import { insights } from '../../db/postgres/schema'
import { eq, and } from 'drizzle-orm'

const InsightTargetSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('all') }),
  z.object({ type: z.literal('device_list'), deviceIds: z.array(z.string()) }),
  z.object({
    type:   z.literal('filter'),
    filter: z.object({
      platform:   z.enum(['ios', 'android']).optional(),
      osVersion:  z.string().optional(),
      appVersion: z.string().optional(),
    }),
  }),
])

const CreateInsightSchema = z.object({
  funnel_id:  z.string().uuid().optional(),
  title:      z.string().min(1).max(200),
  body:       z.string().max(500).optional(),
  action:     z.object({
    type: z.enum(['deeplink', 'url', 'dismiss']),
    url:  z.string().optional(),
  }).optional(),
  display:    z.object({
    style:       z.enum(['banner', 'modal', 'toast']).default('banner'),
    duration_ms: z.number().default(5000),
  }).optional(),
  target:    InsightTargetSchema,
  frequency: z.object({
    max_per_device: z.number().int().min(1).default(1),
    window_hours:   z.number().min(0).default(0),
  }).default({ max_per_device: 1, window_hours: 0 }),
})

export async function insightRoutes(app: FastifyInstance) {
  // POST /api/apps/:appId/insights
  app.post('/:appId/insights', async (req, reply) => {
    const { appId } = req.params as { appId: string }
    const body = CreateInsightSchema.parse(req.body)

    const [row] = await db.insert(insights).values({
      appId,
      funnelId: body.funnel_id ?? null,
      title:    body.title,
      body:     body.body ?? null,
      action:   { ...body.action, display: body.display },
      target:   body.target,
      frequency: body.frequency,
      status:   'active',
    }).returning()

    return reply.status(201).send({ data: row })
  })

  // POST /api/apps/:appId/insights/:id/send
  // Manuel (operatör) tetiklemesi
  app.post('/:appId/insights/:id/send', async (req, reply) => {
    const { appId, id } = req.params as { appId: string; id: string }
    const body = z.object({ target: InsightTargetSchema }).parse(req.body)

    const result = await insightEngine.sendManual({
      insightId: id,
      appId,
      target:    body.target,
    })

    return { data: result }
  })

  // GET /api/apps/:appId/insights/:id/deliveries
  app.get('/:appId/insights/:id/deliveries', async (req, reply) => {
    const { appId, id } = req.params as { appId: string; id: string }
    const { insightDeliveries } = await import('../../db/postgres/schema')

    const rows = await db
      .select()
      .from(insightDeliveries)
      .where(
        and(
          eq(insightDeliveries.insightId, id),
          eq(insightDeliveries.appId, appId)
        )
      )

    return { data: rows }
  })

  // PATCH /api/apps/:appId/insights/:id — aktif/pasif et
  app.patch('/:appId/insights/:id', async (req, reply) => {
    const { appId, id } = req.params as { appId: string; id: string }
    const body = z.object({
      status: z.enum(['active', 'paused', 'archived']),
    }).parse(req.body)

    const [row] = await db
      .update(insights)
      .set({ status: body.status })
      .where(and(eq(insights.id, id), eq(insights.appId, appId)))
      .returning()

    return { data: row }
  })
}
```

---

## Adım 7 — index.ts'e Funnel Matcher Ekle

```typescript
// src/index.ts — mevcut koda ek

import { startFunnelMatcher } from './workers/funnelMatcher'

// Fastify ve WS server başladıktan sonra:
if (appIds.length > 0) {
  // eventProcessor (Faz 2) — TimescaleDB + portal broadcast
  startEventProcessor(appIds).catch(err =>
    logger.error({ err }, 'Event processor crashed')
  )

  // funnelMatcher (Faz 6) — Funnel state machine
  startFunnelMatcher(appIds).catch(err =>
    logger.error({ err }, 'Funnel matcher crashed')
  )
}
```

> İki worker aynı Redis Stream'i farklı consumer group'lardan okuduğu için
> birbirini etkilemez. Her group bağımsız offset tutar.

---

## Adım 8 — Manuel Test Senaryoları

### Senaryo A — Funnel tamamlama ve insight push

```bash
# 1. App oluştur (Faz 1'den)
APP_ID=<uuid>
API_KEY=<app_xxx>

# 2. Funnel tanımla
curl -X POST http://localhost:3000/api/apps/$APP_ID/funnels \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Checkout Funnel",
    "global_timeout_ms": 300000,
    "steps": [
      { "order": 1, "screen": "ProductDetailScreen", "match_type": "exact" },
      { "order": 2, "screen": "CartScreen",           "match_type": "exact" },
      { "order": 3, "screen": "CheckoutScreen",       "match_type": "exact" }
    ]
  }'

FUNNEL_ID=<uuid>

# 3. Insight tanımla (funnel tamamlanınca tetiklensin)
curl -X POST http://localhost:3000/api/apps/$APP_ID/insights \
  -H "Content-Type: application/json" \
  -d '{
    "funnel_id": "'$FUNNEL_ID'",
    "title": "Siparişini tamamla!",
    "body": "Sepetindeki ürünler seni bekliyor. %10 indirim kazanmak için şimdi öde.",
    "action": { "type": "deeplink", "url": "app://checkout/finalize" },
    "display": { "style": "banner", "duration_ms": 8000 },
    "target": { "type": "all" },
    "frequency": { "max_per_device": 1, "window_hours": 24 }
  }'

# 4. wscat ile SDK bağlan ve funnel adımlarını tamamla
wscat -c ws://localhost:3001/sdk
> {"type":"sdk_init","api_key":"<API_KEY>","device":{"id":"device-001","platform":"ios","os_version":"17.4","app_version":"2.0.0","model":"iPhone 15"}}
> {"type":"screen_event","api_key":"<API_KEY>","device_id":"device-001","payload":{"screen":"ProductDetailScreen","event":"screen_view","ts":1713700000000}}
> {"type":"screen_event","api_key":"<API_KEY>","device_id":"device-001","payload":{"screen":"CartScreen","event":"screen_view","ts":1713700010000}}
> {"type":"screen_event","api_key":"<API_KEY>","device_id":"device-001","payload":{"screen":"CheckoutScreen","event":"screen_view","ts":1713700020000}}

# Son mesajdan sonra WS'de insight push mesajı gelecek:
# < {"type":"insight","insight_id":"...","title":"Siparişini tamamla!",...}
```

### Senaryo B — Timeout testi

```bash
# Funnel'ı 10 saniyelik timeout ile oluştur (test için)
# Adım 1'i tamamla, 10+ saniye bekle → timeout insight tetiklenmeli
```

### Senaryo C — Manuel push (operatör)

```bash
# Belirli cihazlara veya filtreli gruba anlık push
curl -X POST http://localhost:3000/api/apps/$APP_ID/insights/$INSIGHT_ID/send \
  -H "Content-Type: application/json" \
  -d '{
    "target": {
      "type": "filter",
      "filter": { "platform": "ios", "osVersion": "17.*" }
    }
  }'
```

### Redis state kontrolü

```bash
docker exec -it insight_redis redis-cli

# Funnel state'leri gör
KEYS funnel_state:*

# Belirli state'i incele
HGETALL funnel_state:<funnel_id>:<device_id>

# Insight rate limit
KEYS insight_sent:*
GET insight_sent:<insight_id>:<device_id>
```

---

## Faz 6 Kontrol Listesi

- [ ] Funnel CRUD endpoint'leri çalışıyor (`/api/apps/:id/funnels`)
- [ ] Insight CRUD endpoint'leri çalışıyor (`/api/apps/:id/insights`)
- [ ] `funnelMatcher` worker Redis Stream'i tüketiyor (eventProcessor ile ayrı group)
- [ ] `sdk_init` → `screen_event` (ProductDetail) → Redis state oluştu (`HGETALL` ile doğrula)
- [ ] 3 adım tamamlanınca `insight_deliveries` tablosuna kayıt düştü
- [ ] WS'de bağlı SDK `insight` mesajı aldı
- [ ] `frequency.max_per_device: 1` — aynı cihaza ikinci kez gönderilmedi
- [ ] `target.type: filter` ile platform filtresi çalışıyor
- [ ] Manuel push (`/send` endpoint) online cihazlara ulaşıyor
- [ ] Funnel güncelleme → cache invalidate → matcher yeni tanımı kullanıyor
- [ ] Timeout senaryosu tetikleniyor (kısa timeout_ms ile test et)

---

## Mimari Notlar

**Neden iki ayrı worker (eventProcessor + funnelMatcher)?**
Her ikisi de aynı Redis Stream'i farklı consumer group'lardan okur. Bu sayede:
- eventProcessor sadece TimescaleDB yazımı ve portal broadcast'i yapar (hızlı)
- funnelMatcher state machine işlemlerini ayrı bir döngüde yürütür (yavaşlasa diğerini etkilemez)
- İkisini ayrı process veya container'a almak mümkündür

**Neden funnel state Redis'te, PostgreSQL'de değil?**
Funnel state'i son derece sık güncellenir (her screen_event'te). PostgreSQL'de her
güncelleme disk I/O demektir. Redis hash'i mikrosaniyede güncellenir. State kaybı
durumunda cihaz sadece funnel'ı sıfırdan başlatır — veri kaybı değil, UX kaybı.

**Offline cihaz durumu**
Şu an push, sadece WebSocket bağlantısı açık cihazlara ulaşır. Offline delivery
için `insight_deliveries`'e `pending` status eklenebilir ve cihaz bir sonraki
`sdk_init`'te pending insight'larını çekebilir. Bu Faz 7 kapsamındadır.
