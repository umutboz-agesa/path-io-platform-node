import { redis, createRedisClient } from '../db/redis/client'
import { funnelService } from '../services/funnelService'
import { insightEngine } from '../services/insightEngine'
import { screenService } from '../services/screenService'
import { FunnelDefinition, FunnelState, FunnelStep, GclStepConditions, TriggerContext } from '../shared/types/engine.types'
import { logger } from '../shared/logger'
import { evaluateFilterExpression, flattenJson } from './filterEvaluator'

const CONSUMER_GROUP = 'funnel-matchers'
const CONSUMER_NAME  = 'matcher-main'
const GCL_GROUP      = 'gcl-matchers'
const GCL_CONSUMER   = 'gcl-main'

// ── SDK matcher ───────────────────────────────────────────────────────────────

export async function startFunnelMatcher(appIds: string[]): Promise<void> {
  // Dedicated connection: XREADGROUP BLOCK holds the TCP connection for up to 200ms.
  // Using the shared singleton would stall all other Redis operations during that wait.
  const rStream = createRedisClient()

  for (const appId of appIds) {
    const key = `events:${appId}`
    try {
      await rStream.xgroup('CREATE', key, CONSUMER_GROUP, '$', 'MKSTREAM')
    } catch (err: unknown) {
      if (!(err instanceof Error) || !err.message.includes('BUSYGROUP')) throw err
      // Group already exists — jump to current tail to skip stale backlog on restart
      await rStream.xgroup('SETID', key, CONSUMER_GROUP, '$')
    }
    await cleanupStaleConsumers(rStream, key, CONSUMER_GROUP, CONSUMER_NAME)
  }

  logger.info({ appIds }, 'Funnel matcher started')

  // Clear stale funnel_visit_fired keys in background — don't delay while loop start.
  // SETID '$' may skip 'appeared' events that arrived during the restart window, leaving
  // stale keys that block dwell triggers for up to globalTimeoutMs+60s.
  clearStaleVisitFiredKeys(appIds).catch((err: unknown) =>
    logger.warn({ err }, 'clearStaleVisitFiredKeys failed (non-fatal)'),
  )

  while (true) {
    try {
      const streamKeys = appIds.map((id) => `events:${id}`)
      const groupIds   = appIds.map(() => '>')

      const results = (await rStream.xreadgroup(
        'GROUP', CONSUMER_GROUP, CONSUMER_NAME,
        'COUNT', '100', 'BLOCK', '200',
        'STREAMS', ...streamKeys, ...groupIds,
      )) as Array<[string, Array<[string, string[]]>]> | null

      if (!results) continue

      for (const [streamKey, messages] of results) {
        const appId      = streamKey.split(':')[1]
        const funnelList = await funnelService.getActiveFunnels(appId)

        if (funnelList.length === 0) {
          for (const [msgId] of messages) await rStream.xack(streamKey, CONSUMER_GROUP, msgId)
          continue
        }

        for (const [msgId, fields] of messages) {
          const t0 = Date.now()
          try {
            const data = parseFields(fields)
            await matchSdkEvent(appId, data, funnelList)
          } catch (err) {
            logger.error({ err, msgId }, 'matchSdkEvent error — ACKing to prevent backlog')
          }
          const elapsed = Date.now() - t0
          if (elapsed > 500) logger.warn({ msgId, elapsed }, 'matchSdkEvent slow')
          await rStream.xack(streamKey, CONSUMER_GROUP, msgId)
        }
      }
    } catch (err) {
      logger.error({ err }, 'Funnel matcher loop error')
      await sleep(1000)
    }
  }
}

// ── GCL matcher ───────────────────────────────────────────────────────────────

export async function startGclMatcher(appIds: string[]): Promise<void> {
  const rStream = createRedisClient()
  const activeKeys: string[] = []

  for (const appId of appIds) {
    const key = `ext_events:${appId}`
    try {
      await rStream.xgroup('CREATE', key, GCL_GROUP, '$', 'MKSTREAM')
    } catch (err: unknown) {
      if (!(err instanceof Error) || !err.message.includes('BUSYGROUP')) throw err
      // Group already exists — jump to current stream tail to skip stale backlog on restart
      await rStream.xgroup('SETID', key, GCL_GROUP, '$')
    }
    await cleanupStaleConsumers(rStream, key, GCL_GROUP, GCL_CONSUMER)
    activeKeys.push(key)
  }

  if (activeKeys.length === 0) return
  logger.info({ appIds }, 'GCL matcher started')

  while (true) {
    try {
      const groupIds = activeKeys.map(() => '>')
      const results  = (await rStream.xreadgroup(
        'GROUP', GCL_GROUP, GCL_CONSUMER,
        'COUNT', '100', 'BLOCK', '200',
        'STREAMS', ...activeKeys, ...groupIds,
      )) as Array<[string, Array<[string, string[]]>]> | null

      if (!results) continue

      for (const [streamKey, messages] of results) {
        const appId      = streamKey.replace('ext_events:', '')
        const funnelList = await funnelService.getActiveFunnels(appId)
        const gclFunnelBase = funnelList.filter((f) => f.steps.some((s) => s.source === 'gcl'))

        if (gclFunnelBase.length === 0) {
          for (const [msgId] of messages) await rStream.xack(streamKey, GCL_GROUP, msgId)
          continue
        }

        for (const [msgId, fields] of messages) {
          try {
            const data = parseFields(fields)
            const gclFunnels = gclFunnelBase.filter((f) => targetFilterMatches(f, data))
            await matchGclEvent(appId, data, gclFunnels)
          } catch (err) {
            logger.error({ err, msgId }, 'matchGclEvent error — ACKing to prevent backlog')
          }
          await rStream.xack(streamKey, GCL_GROUP, msgId)
        }
      }
    } catch (err) {
      logger.error({ err }, 'GCL matcher loop error')
      await sleep(1000)
    }
  }
}

// ── SDK event matching ────────────────────────────────────────────────────────

async function matchSdkEvent(
  appId: string,
  event: Record<string, string>,
  funnelList: FunnelDefinition[],
): Promise<void> {
  const deviceId   = event.device_id
  const sessionId  = event.session_id  ?? ''
  const rawScreen  = event.screen_name ?? event.screen
  const eventType  = event.event_type  ?? event.event
  const platform   = event.platform    ?? ''
  const ts         = Number(event.ts ?? Date.now())
  const durationMs = Number(event.duration_ms ?? event.duration ?? 0)

  if (!deviceId || !rawScreen) return

  const screen = await screenService.getCanonical(appId, rawScreen, platform)

  if (eventType === 'appeared') {
    for (const funnel of funnelList) {
      const firstStep = funnel.steps[0]
      if (
        funnel.triggerMode === 'screen_visit' &&
        funnel.steps.length === 1 &&
        firstStep?.source === 'sdk' &&
        sdkScreenMatches(firstStep, screen)
      ) {
        const deleted = await redis.del(`funnel_visit_fired:${funnel.id}:${deviceId}`)
        if (deleted) logger.info({ deviceId, funnelId: funnel.id, screen }, 'appeared: cleared funnel_visit_fired')
      }
    }
  }

  const sdkFunnels = funnelList.filter((f) => targetFilterMatches(f, event))
  for (const funnel of sdkFunnels) {
    await evaluateSdkFunnel(funnel, deviceId, sessionId, appId, screen, eventType, ts, durationMs)
  }
}

async function evaluateSdkFunnel(
  funnel: FunnelDefinition,
  deviceId: string,
  sessionId: string,
  appId: string,
  screen: string,
  eventType: string,
  ts: number,
  durationMs = 0,
): Promise<void> {
  const stateKey = `funnel_state:${funnel.id}:${deviceId}`
  let state = await getFunnelState(stateKey)

  if (state && !state.completed && ts - state.startedAt > funnel.globalTimeoutMs) {
    await handleTimeout(funnel, state, appId, deviceId, screen)
    await redis.del(stateKey)
    state = null
  }

  if (!state) {
    const firstStep = funnel.steps[0]
    if (!firstStep || firstStep.source === 'gcl') return

    if (sdkStepMatches(firstStep, screen, eventType) && checkMinDuration(firstStep, durationMs)) {
      if (funnel.steps.length === 1) {
        const visitKey = funnel.triggerMode === 'session_once'
          ? `funnel_visit_fired:${funnel.id}:${deviceId}:${sessionId}`
          : `funnel_visit_fired:${funnel.id}:${deviceId}`
        if (await redis.exists(visitKey)) return

        logger.info({ deviceId, funnel: funnel.name }, 'Funnel completed (single-step SDK)')
        await insightEngine.evaluate(makeTriggerCtx(funnel, deviceId, appId, ts, screen, 'funnel_completed'))
        const ttlSec = funnel.triggerMode === 'session_once' ? 86_400 : Math.ceil(funnel.globalTimeoutMs / 1000) + 60
        await redis.setex(visitKey, ttlSec, '1')
      } else {
        await saveFunnelState(stateKey, { funnelId: funnel.id, deviceId, currentStep: 1, startedAt: ts, stepEnteredAt: ts, completed: false }, funnel.globalTimeoutMs)
        logger.debug({ deviceId, funnel: funnel.name, step: 1 }, 'Funnel started')
      }
    }
    return
  }

  if (state.completed) {
    await redis.del(stateKey)
    return
  }

  const currentStepDef = funnel.steps[state.currentStep - 1]
  const stepTimeout    = currentStepDef?.timeoutMs ?? funnel.globalTimeoutMs
  if (ts - state.stepEnteredAt > stepTimeout) {
    await handleTimeout(funnel, state, appId, deviceId, screen)
    await redis.del(stateKey)
    return
  }

  const nextStep = funnel.steps[state.currentStep]
  if (!nextStep) {
    logger.info({ deviceId, funnel: funnel.name }, 'Funnel completed (crash recovery)')
    await insightEngine.evaluate(makeTriggerCtx(funnel, deviceId, appId, ts, screen, 'funnel_completed'))
    await redis.del(stateKey)
    return
  }

  if (nextStep.source === 'gcl') return // GCL step — wait for GCL matcher
  if (!sdkStepMatches(nextStep, screen, eventType)) return
  if (!checkMinDuration(nextStep, durationMs)) return

  state.currentStep  += 1
  state.stepEnteredAt = ts

  // NOT: koşul `>` değil `>=` olmalı. currentStep "tamamlanan adım sayısı"dır;
  // N adımlı funnel'da son adım eşleştiğinde currentStep === N olur. `>` iken bu dal
  // hiç çalışmıyordu: yukarıdaki `if (!nextStep)` dalı aynı durumu daha önce yakalayıp
  // "crash recovery" olarak tamamlıyordu. Sonuçları (1) funnel son adımda değil, SONRAKİ
  // herhangi bir eventte tetikleniyordu — kullanıcı uygulamayı kapatırsa hiç tetiklenmiyordu,
  // (2) o dal funnel_visit_fired yazmadığı için session_once çok adımlı funnel'larda
  // işlemiyordu. Artık `!nextStep` dalı yalnızca gerçekten bozuk durumlar için kalıyor.
  if (state.currentStep >= funnel.steps.length) {
    if (funnel.triggerMode === 'session_once') {
      const visitKey = `funnel_visit_fired:${funnel.id}:${deviceId}:${sessionId}`
      if (await redis.exists(visitKey)) { await redis.del(stateKey); return }
      await redis.setex(visitKey, 86_400, '1')
    }
    logger.info({ deviceId, funnel: funnel.name }, 'Funnel completed')
    await insightEngine.evaluate(makeTriggerCtx(funnel, deviceId, appId, ts, screen, 'funnel_completed', 'sdk', state.gclData))
    await redis.del(stateKey)
  } else {
    await saveFunnelState(stateKey, state, funnel.globalTimeoutMs)
    logger.debug({ deviceId, funnel: funnel.name, step: state.currentStep }, 'Funnel step advanced')
  }
}

// ── GCL event matching ────────────────────────────────────────────────────────

async function matchGclEvent(
  appId: string,
  event: Record<string, string>,
  funnelList: FunnelDefinition[],
): Promise<void> {
  const deviceId = event.device_id
  const ts       = Number(event.ts ?? Date.now())
  if (!deviceId) return

  for (const funnel of funnelList) {
    await evaluateGclFunnel(funnel, deviceId, appId, event, ts)
  }
}

async function evaluateGclFunnel(
  funnel: FunnelDefinition,
  deviceId: string,
  appId: string,
  event: Record<string, string>,
  ts: number,
): Promise<void> {
  const stateKey = `funnel_state:${funnel.id}:${deviceId}`
  let state = await getFunnelState(stateKey)

  if (state && !state.completed && ts - state.startedAt > funnel.globalTimeoutMs) {
    await handleTimeout(funnel, state, appId, deviceId, event.screen_name ?? '', )
    await redis.del(stateKey)
    state = null
  }

  if (!state) {
    const firstStep = funnel.steps[0]
    if (!firstStep || firstStep.source !== 'gcl') return
    if (!gclStepMatches(firstStep.gcl ?? {}, event)) return

    const stepPayload = flattenGclEvent(event)

    if (funnel.steps.length === 1) {
      const visitKey = `funnel_visit_fired:${funnel.id}:${deviceId}`
      if (await redis.exists(visitKey)) return

      logger.info({ deviceId, funnel: funnel.name, event: event.event }, 'Funnel completed (single-step GCL)')
      await insightEngine.evaluate(makeTriggerCtx(funnel, deviceId, appId, ts, event.screen_name ?? '', 'funnel_completed', 'gcl', { [firstStep.order]: stepPayload }))
      const cooldownSec = funnel.triggerMode === 'screen_visit'
        ? 5
        : Math.ceil(funnel.globalTimeoutMs / 1000) + 60
      await redis.setex(visitKey, cooldownSec, '1')
    } else {
      await saveFunnelState(stateKey, { funnelId: funnel.id, deviceId, currentStep: 1, startedAt: ts, stepEnteredAt: ts, completed: false, gclData: { [firstStep.order]: stepPayload } }, funnel.globalTimeoutMs)
      logger.debug({ deviceId, funnel: funnel.name, step: 1 }, 'GCL funnel started')
    }
    return
  }

  if (state.completed) { await redis.del(stateKey); return }

  const nextStep = funnel.steps[state.currentStep]
  if (!nextStep || nextStep.source !== 'gcl') return
  if (!gclStepMatches(nextStep.gcl ?? {}, event)) return

  const stepPayload = flattenGclEvent(event)
  const updatedGclData = { ...(state.gclData ?? {}), [nextStep.order]: stepPayload }
  state.currentStep  += 1
  state.stepEnteredAt = ts
  state.gclData       = updatedGclData

  // `>` değil `>=` — SDK yolundaki hatanın kardeşi. GCL yolunda sonucu daha ağır: yukarıdaki
  // `if (!nextStep || nextStep.source !== 'gcl') return` satırı SDK'daki gibi crash-recovery ile
  // TAMAMLAMIYOR, sessizce dönüyor. Yani çok adımlı GCL funnel'ı son adımda takılı kalıyor ve
  // araya bir SDK eventi girip SDK matcher'ın crash-recovery dalını tetiklemezse hiç
  // tetiklenmiyordu.
  if (state.currentStep >= funnel.steps.length) {
    logger.info({ deviceId, funnel: funnel.name }, 'GCL funnel completed')
    await insightEngine.evaluate(makeTriggerCtx(funnel, deviceId, appId, ts, event.screen_name ?? '', 'funnel_completed', 'gcl', updatedGclData))
    await redis.del(stateKey)
  } else {
    await saveFunnelState(stateKey, state, funnel.globalTimeoutMs)
    logger.debug({ deviceId, funnel: funnel.name, step: state.currentStep }, 'GCL funnel step advanced')
  }
}

function flattenGclEvent(event: Record<string, string>): Record<string, string> {
  try {
    const payload = JSON.parse(event.raw_payload ?? '{}') as Record<string, unknown>
    return {
      severity: event.severity ?? '',
      ...flattenJson(payload),
      ...flattenJson({ jsonPayload: payload }),
    }
  } catch {
    return {}
  }
}

function gclEventCtx(event: Record<string, string>): Record<string, string> {
  try {
    const payload = JSON.parse(event.raw_payload ?? '{}') as Record<string, unknown>
    return {
      severity: event.severity ?? '',
      ...flattenJson(payload),
      ...flattenJson({ jsonPayload: payload }),
    }
  } catch {
    return { severity: event.severity ?? '' }
  }
}

function gclStepMatches(conditions: GclStepConditions, event: Record<string, string>): boolean {
  if (conditions.expression) {
    return evaluateFilterExpression(conditions.expression, gclEventCtx(event))
  }

  // legacy field checks (backward compat)
  if (conditions.category      && event.category       !== conditions.category)      return false
  if (conditions.event         && event.event          !== conditions.event)         return false
  if (conditions.screenName    && event.screen_name    !== conditions.screenName)    return false
  if (conditions.payloadContent && event.payload_content !== conditions.payloadContent) return false
  if (conditions.transactionOrigin && event.transaction_origin !== conditions.transactionOrigin) return false
  if (conditions.severity      && event.severity       !== conditions.severity)      return false

  const val = Number(event.payload_value)
  if (conditions.payloadValueLt !== undefined && !(val < conditions.payloadValueLt)) return false
  if (conditions.payloadValueGt !== undefined && !(val > conditions.payloadValueGt)) return false

  return true
}

// ── Target filter ─────────────────────────────────────────────────────────────

function deviceCtx(event: Record<string, string>): Record<string, string> {
  return {
    platform:   event.platform    ?? '',
    appVersion: event.app_version ?? event.appVersion ?? '',
    osVersion:  event.os_version  ?? event.osVersion  ?? '',
    model:      event.model       ?? '',
  }
}

function targetFilterMatches(funnel: FunnelDefinition, event: Record<string, string>): boolean {
  const tf = funnel.targetFilter as Record<string, unknown> | undefined
  if (!tf) return true

  // Device ID allowlist
  const deviceIds = tf.deviceIds as string[] | undefined
  if (deviceIds?.length && !deviceIds.includes(event.device_id)) return false

  // Platform shortcut (no expression needed)
  const platform = tf.platform as string | undefined
  if (platform && platform !== (event.platform ?? '')) return false

  const expr = tf.filterExpression as string | undefined
  if (expr) return evaluateFilterExpression(expr, deviceCtx(event))

  if (tf.appVersion && tf.appVersion !== (event.app_version ?? event.appVersion)) return false
  if (tf.osVersion  && tf.osVersion  !== (event.os_version  ?? event.osVersion))  return false
  return true
}

// ── SDK step helpers ──────────────────────────────────────────────────────────

function sdkScreenMatches(step: FunnelStep, screen: string): boolean {
  if (!step.screen || !step.matchType) return false
  switch (step.matchType) {
    case 'exact':  return screen === step.screen
    case 'prefix': return screen.startsWith(step.screen)
    case 'regex':  try { return new RegExp(step.screen).test(screen) } catch { return false }
    default:       return screen === step.screen
  }
}

function sdkStepMatches(step: FunnelStep, screen: string, eventType: string): boolean {
  if (!step.screen || !step.matchType) return false
  if (step.conditions?.eventType && step.conditions.eventType !== eventType) return false
  return sdkScreenMatches(step, screen)
}

function checkMinDuration(step: FunnelStep, durationMs: number): boolean {
  const min = step.conditions?.minDurationMs
  if (!min) return true
  return durationMs >= min
}

// ── Shared helpers ────────────────────────────────────────────────────────────

function makeTriggerCtx(
  funnel: FunnelDefinition,
  deviceId: string,
  appId: string,
  ts: number,
  screen: string,
  reason: TriggerContext['triggerReason'],
  source?: 'sdk' | 'gcl',
  gclPayloads?: Record<number, Record<string, string>>,
): TriggerContext {
  return { funnelId: funnel.id, deviceId, appId, completedAt: ts, stepsCompleted: funnel.steps.length, totalSteps: funnel.steps.length, triggerReason: reason, screenName: screen, source, gclPayloads }
}

async function handleTimeout(funnel: FunnelDefinition, state: FunnelState, appId: string, deviceId: string, screen: string): Promise<void> {
  logger.debug({ deviceId, funnel: funnel.name }, 'Funnel timeout')
  const ctx = makeTriggerCtx(funnel, deviceId, appId, Date.now(), screen, 'funnel_timeout')
  ctx.stepsCompleted = state.currentStep
  await insightEngine.evaluate(ctx)
}

async function getFunnelState(key: string): Promise<FunnelState | null> {
  const raw = await redis.hgetall(key)
  if (!raw?.funnel_id) return null
  return {
    funnelId: raw.funnel_id, deviceId: raw.device_id,
    currentStep: Number(raw.current_step), startedAt: Number(raw.started_at),
    stepEnteredAt: Number(raw.step_entered_at), completed: raw.completed === '1',
    gclData: raw.gcl_data ? JSON.parse(raw.gcl_data) as Record<number, Record<string, string>> : undefined,
  }
}

async function saveFunnelState(key: string, state: FunnelState, ttlMs: number): Promise<void> {
  await redis.hset(key, {
    funnel_id: state.funnelId, device_id: state.deviceId,
    current_step: String(state.currentStep), started_at: String(state.startedAt),
    step_entered_at: String(state.stepEnteredAt), completed: state.completed ? '1' : '0',
    ...(state.gclData ? { gcl_data: JSON.stringify(state.gclData) } : {}),
  })
  await redis.pexpire(key, ttlMs + 60_000)
}

const parseFields = (fields: string[]): Record<string, string> => {
  const out: Record<string, string> = {}
  for (let i = 0; i < fields.length; i += 2) out[fields[i]] = fields[i + 1]
  return out
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function clearStaleVisitFiredKeys(appIds: string[]): Promise<void> {
  for (const appId of appIds) {
    const activeFunnels = await funnelService.getActiveFunnels(appId)
    const screenVisitFunnels = activeFunnels.filter(
      (f) => f.triggerMode === 'screen_visit' && f.steps.length === 1 && f.steps[0]?.source === 'sdk',
    )
    for (const funnel of screenVisitFunnels) {
      const visitKeys = await redis.keys(`funnel_visit_fired:${funnel.id}:*`)
      if (visitKeys.length > 0) {
        await redis.del(...visitKeys)
        logger.info({ funnelId: funnel.id, count: visitKeys.length }, 'Cleared stale funnel_visit_fired keys on startup')
      }
    }
  }
}

async function cleanupStaleConsumers(rStream: import('ioredis').Redis, streamKey: string, group: string, consumerName: string): Promise<void> {
  try {
    // Claim all old pending messages (from any stale consumer) and immediately ACK them.
    // SETID '$' already skips these stale events logically; leaving them pending causes
    // permanent backlog and misleading XINFO GROUPS pending counts.
    let nextId = '0-0'
    do {
      const result = (await rStream.xautoclaim(streamKey, group, consumerName, 1, nextId, 'COUNT', '200')) as [string, Array<[string, string[]]>]
      const [next, entries] = result
      if (entries.length > 0) {
        const ids = entries.map(([id]) => id)
        await rStream.xack(streamKey, group, ...ids)
        logger.info({ streamKey, count: ids.length }, 'cleanupStaleConsumers: ACK\'d old pending messages')
      }
      nextId = next
    } while (nextId !== '0-0')

    type ConsumerInfo = { name: string; pending: number }
    const consumers = (await rStream.xinfo('CONSUMERS', streamKey, group)) as unknown[]
    const parsed: ConsumerInfo[] = []
    for (const c of consumers) {
      const arr = c as string[]
      const obj: Record<string, string> = {}
      for (let i = 0; i < arr.length; i += 2) obj[arr[i]] = arr[i + 1]
      parsed.push({ name: obj.name, pending: Number(obj.pending) })
    }
    for (const consumer of parsed) {
      if (consumer.name === consumerName) continue
      await rStream.xgroup('DELCONSUMER', streamKey, group, consumer.name)
      logger.info({ consumer: consumer.name }, 'Removed stale consumer')
    }
  } catch (err) {
    logger.warn({ err }, 'cleanupStaleConsumers failed (non-fatal)')
  }
}
