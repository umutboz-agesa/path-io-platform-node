import { eq, and } from 'drizzle-orm'
import { db } from '../db/postgres/client'
import { redis } from '../db/redis/client'
import { tsdbPool } from '../db/timescale/client'
import { insights, insightDeliveries } from '../db/postgres/schema'
import { sdkConnManager } from '../websocket/sdkConnectionManager'
import { deviceService } from './deviceService'
import { TriggerContext, InsightFrequency, FunnelTargetFilter } from '../shared/types/engine.types'
import { logger } from '../shared/logger'

type InsightTarget =
  | { type: 'all' }
  | { type: 'platform'; platform: string }
  | { type: 'device'; device_id: string }
  | { type: 'devices'; device_ids: string[] }
  | { type: 'filter'; filter: FunnelTargetFilter }

async function getDeviceCurrentScreen(deviceId: string): Promise<string | null> {
  const result = await tsdbPool.query(
    `SELECT screen_name FROM screen_events WHERE device_id = $1 AND event_type = 'appeared' ORDER BY ts DESC LIMIT 1`,
    [deviceId],
  )
  return (result.rows[0]?.screen_name as string) ?? null
}

export const insightEngine = {
  async evaluate(ctx: TriggerContext): Promise<void> {
    const t0 = Date.now()
    const activeInsights = await db
      .select()
      .from(insights)
      .where(
        and(
          eq(insights.funnelId, ctx.funnelId),
          eq(insights.appId, ctx.appId),
          eq(insights.status, 'active'),
        ),
      )
    logger.debug({ ms: Date.now() - t0 }, 'evaluate: insights query')

    if (activeInsights.length === 0) return

    for (const insight of activeInsights) {
      await this.dispatch(insight, ctx.deviceId, ctx)
    }
  },

  async sendManual(input: {
    insightId: string
    appId: string
    target: InsightTarget
  }): Promise<{ sent: number; failed: number }> {
    const [insight] = await db
      .select()
      .from(insights)
      .where(and(eq(insights.id, input.insightId), eq(insights.appId, input.appId)))

    if (!insight) throw new Error('Insight not found')

    const deviceIds = await resolveTargetDevices(input.appId, input.target)
    return this.pushToDevices(insight, deviceIds, null)
  },

  async dispatch(insight: typeof insights.$inferSelect, deviceId: string, ctx: TriggerContext | null): Promise<void> {
    const _t0 = Date.now()
    // Fetch funnel filter once — reused for both device-filter and allowedScreensOnPush checks
    const funnelFilter = ctx ? await getFunnelFilter(ctx.funnelId) : null
    logger.debug({ ms: Date.now() - _t0 }, 'dispatch: getFunnelFilter')

    if (ctx && funnelFilter && !(await deviceMatchesFilter(ctx.appId, deviceId, funnelFilter))) {
      logger.debug({ deviceId, insightId: insight.id }, 'Device filtered out by funnel target')
      return
    }

    const optedOut = await redis.exists(`insight_optout:${insight.id}:${deviceId}`)
    if (optedOut) {
      logger.debug({ deviceId, insightId: insight.id }, 'Device opted out, skipping')
      return
    }

    const canSend = await checkFrequency(insight.id, deviceId, insight.frequency as InsightFrequency)
    if (!canSend) {
      logger.debug({ deviceId, insightId: insight.id }, 'Frequency limit, skipping')
      return
    }

    // For SDK funnels: server-side screen check (push is instant, screen context is known)
    // For GCL funnels: skip server check — SDK receives target_screens and shows banner on correct screen
    if (ctx && ctx.source !== 'gcl') {
      const allowedScreens = funnelFilter?.allowedScreensOnPush
      if (allowedScreens?.length) {
        const currentScreen = await getDeviceCurrentScreen(ctx.deviceId)
        if (!currentScreen || !allowedScreens.includes(currentScreen)) {
          logger.info({ deviceId, currentScreen, allowedScreens }, 'Device not on required screen at push time, skipping')
          return
        }
      }
    }

    const conn = sdkConnManager.getConnection(deviceId)
    const dispatchMs = ctx ? Date.now() - ctx.completedAt : -1
    logger.info({ deviceId, insightId: insight.id, hasConn: !!conn, readyState: conn?.ws.readyState, msSinceGclEvent: dispatchMs }, 'dispatch: attempting push')

    // Always send target_screens when configured — SDK caches and shows banner only on correct screen.
    // Skip only when insight has no target screens at all (show immediately).
    const insightTargetScreens = (insight.targetScreens as string[]) ?? []
    const skipTargetScreen = ctx !== null && ctx.source !== 'gcl' && insightTargetScreens.length === 0
    let success = pushToDevice(deviceId, insight, skipTargetScreen, ctx?.gclPayloads)
    if (!success) {
      await new Promise(r => setTimeout(r, 300))
      success = pushToDevice(deviceId, insight, skipTargetScreen, ctx?.gclPayloads)
      if (success) logger.info({ deviceId, insightId: insight.id }, 'dispatch: push succeeded on retry')
    }

    if (success) {
      await recordDelivery(insight.id, insight.appId, deviceId, 'delivered', ctx)
      await recordSent(insight.id, deviceId, insight.frequency as InsightFrequency)
    } else {
      // Cihaz gerçekten offline — pending olarak yaz, sonraki sdk_init'te teslim edilir
      await redis.setex(`pending_insight:${deviceId}:${insight.id}`, 86_400, insight.id)
      logger.info({ deviceId, insightId: insight.id }, 'Insight queued as pending (device offline after 5 attempts)')
    }
  },

  // Returns pending insights for the device and marks them as delivered.
  // The SDK receives the list, caches them, and shows each when the user reaches the target screen.
  async collectPendingForDevice(deviceId: string, appId: string): Promise<object[]> {
    const pattern = `pending_insight:${deviceId}:*`
    const keys = await redis.keys(pattern)
    if (keys.length === 0) return []

    const result: object[] = []

    for (const key of keys) {
      const insightId = key.split(':')[2]
      const [insight] = await db
        .select()
        .from(insights)
        .where(and(eq(insights.id, insightId), eq(insights.appId, appId), eq(insights.status, 'active')))

      if (!insight) {
        await redis.del(key)
        continue
      }

      const optedOut = await redis.exists(`insight_optout:${insight.id}:${deviceId}`)
      if (optedOut) {
        await redis.del(key)
        continue
      }

      const canSend = await checkFrequency(insight.id, deviceId, insight.frequency as InsightFrequency)
      if (!canSend) {
        await redis.del(key)
        continue
      }

      await redis.del(key)
      await recordDelivery(insight.id, insight.appId, deviceId, 'delivered', null, insight.funnelId)
      await recordSent(insight.id, deviceId, insight.frequency as InsightFrequency)

      result.push({
        insight_id:    insight.id,
        title:         insight.title,
        body:          insight.body || undefined,
        data:          Object.keys(insight.data as object).length ? insight.data : undefined,
        target_screens: (insight.targetScreens as string[]).length ? insight.targetScreens : undefined,
        display:       Object.keys(insight.display as object).length ? insight.display : undefined,
        action:        Object.keys(insight.action as object).length ? insight.action : undefined,
        force:         true,
      })
    }

    logger.info({ deviceId, count: result.length }, 'Collected pending insights for SDK')
    return result
  },

  async pushToDevices(
    insight: typeof insights.$inferSelect,
    deviceIds: string[],
    ctx: TriggerContext | null,
  ): Promise<{ sent: number; failed: number }> {
    let sent = 0
    let failed = 0

    for (const deviceId of deviceIds) {
      const optedOut = await redis.exists(`insight_optout:${insight.id}:${deviceId}`)
      if (optedOut) continue

      const canSend = await checkFrequency(insight.id, deviceId, insight.frequency as InsightFrequency)
      if (!canSend) continue

      const success = pushToDevice(deviceId, insight)
      await recordDelivery(insight.id, insight.appId, deviceId, success ? 'delivered' : 'failed', ctx)
      if (success) {
        await recordSent(insight.id, deviceId, insight.frequency as InsightFrequency)
        sent++
      } else {
        failed++
      }
    }

    logger.info({ insightId: insight.id, sent, failed }, 'Insight push complete')
    return { sent, failed }
  },
}

// ─── Pending delivery loop ────────────────────────────────────────────────────
// Her 4 saniyede bağlı cihazların pending insight'larını push eder.
// pushToDevice race condition'ı için asıl çözüm: retry yerine cihaz reconnect edince teslim et.

async function runPendingDeliveryLoop(): Promise<void> {
  while (true) {
    await new Promise(r => setTimeout(r, 500))
    try {
      const allConns = sdkConnManager.getAllConnections()
      for (const [deviceId, conn] of allConns) {
        if (conn.ws.readyState !== 1) continue
        const pattern = `pending_insight:${deviceId}:*`
        const keys = await redis.keys(pattern)
        if (keys.length === 0) continue

        logger.info({ deviceId, count: keys.length }, 'pendingDeliveryLoop: pushing pending insights')
        const pending = await insightEngine.collectPendingForDevice(deviceId, conn.appId)
        if (pending.length > 0) {
          conn.ws.send(JSON.stringify({ type: 'pending_insights', insights: pending }))
        }
      }
    } catch (err) {
      logger.warn({ err }, 'pendingDeliveryLoop error (non-fatal)')
    }
  }
}

runPendingDeliveryLoop()

// ─── helpers ──────────────────────────────────────────────────────────────────

function interpolate(template: string, payload: Record<string, string>): string {
  return template.replace(/\{([^}]+)\}/g, (match, key: string) => payload[key.trim()] ?? match)
}

function resolveGclPayload(
  insight: typeof insights.$inferSelect,
  gclPayloads?: Record<number, Record<string, string>>,
): Record<string, string> | undefined {
  if (!gclPayloads || !Object.keys(gclPayloads).length) return undefined
  const step = insight.gclDataStep as number | null
  if (step != null && gclPayloads[step]) return gclPayloads[step]
  // fallback: last GCL step by highest order key
  const maxKey = Math.max(...Object.keys(gclPayloads).map(Number))
  return gclPayloads[maxKey]
}

function pushToDevice(
  deviceId: string,
  insight: typeof insights.$inferSelect,
  skipTargetScreen = false,
  gclPayloads?: Record<number, Record<string, string>>,
): boolean {
  const conn = sdkConnManager.getConnection(deviceId)
  if (!conn) {
    logger.warn({ deviceId }, 'pushToDevice: device not in sdkConnManager')
    return false
  }
  if (conn.ws.readyState !== 1) {
    logger.warn({ deviceId, readyState: conn.ws.readyState }, 'pushToDevice: socket not open')
    return false
  }

  const payload = resolveGclPayload(insight, gclPayloads)
  const title = payload ? interpolate(insight.title, payload) : insight.title
  const body  = payload ? interpolate(insight.body,  payload) : insight.body

  try {
    conn.ws.send(
      JSON.stringify({
        type: 'insight_push',
        insight_id: insight.id,
        title,
        body: body || undefined,
        data: Object.keys(insight.data as object).length ? insight.data : undefined,
        target_screens: skipTargetScreen ? undefined : ((insight.targetScreens as string[]).length ? insight.targetScreens : undefined),
        display: Object.keys(insight.display as object).length ? insight.display : undefined,
        action: Object.keys(insight.action as object).length ? insight.action : undefined,
        force: true,
      }),
    )
    return true
  } catch (err) {
    logger.error({ err, deviceId }, 'WS send failed')
    return false
  }
}

async function resolveTargetDevices(appId: string, target: InsightTarget): Promise<string[]> {
  if (target.type === 'all') return sdkConnManager.getConnectedDeviceIds(appId)
  if (target.type === 'platform') {
    return sdkConnManager.getConnectedDeviceIds(appId).filter((id) => {
      const conn = sdkConnManager.getConnection(id)
      return conn?.platform === target.platform
    })
  }
  if (target.type === 'device') return [target.device_id]
  if (target.type === 'devices') return target.device_ids
  if (target.type === 'filter') {
    const devices = await deviceService.listByFilter(appId, target.filter)
    return devices.map((d) => d.deviceId)
  }
  return []
}

async function checkFrequency(insightId: string, deviceId: string, freq: InsightFrequency | null): Promise<boolean> {
  if (!freq) return true
  const key = `insight_sent:${insightId}:${deviceId}`
  const current = await redis.get(key)
  if (current && Number(current) >= freq.maxPerDevice) return false
  return true
}

async function recordSent(insightId: string, deviceId: string, freq: InsightFrequency): Promise<void> {
  const key = `insight_sent:${insightId}:${deviceId}`
  await redis.incr(key)
  const ttl = await redis.ttl(key)
  if (ttl === -1) {
    const seconds = freq.windowHours > 0 ? freq.windowHours * 3600 : 365 * 24 * 3600
    await redis.expire(key, seconds)
  }
}

async function recordDelivery(
  insightId: string,
  appId: string,
  deviceId: string,
  status: string,
  ctx: TriggerContext | null,
  funnelIdOverride?: string | null,
): Promise<void> {
  await db.insert(insightDeliveries).values({
    insightId,
    appId,
    deviceId,
    status,
    funnelId: ctx?.funnelId ?? funnelIdOverride ?? null,
    triggerCtx: ctx ?? {},
  })
}

async function getFunnelFilter(funnelId: string): Promise<FunnelTargetFilter | null> {
  const { funnels } = await import('../db/postgres/schema')
  const [f] = await db.select({ targetFilter: funnels.targetFilter }).from(funnels).where(eq(funnels.id, funnelId))
  if (!f) return null
  const filter = f.targetFilter as FunnelTargetFilter
  return Object.keys(filter).length ? filter : null
}

async function deviceMatchesFilter(appId: string, deviceId: string, filter: FunnelTargetFilter): Promise<boolean> {
  const device = await deviceService.get(appId, deviceId)
  if (!device) return false

  if (filter.platform && device.platform !== filter.platform) return false

  if (filter.osVersion) {
    const prefix = filter.osVersion.replace('*', '')
    if (!device.osVersion.startsWith(prefix)) return false
  }

  if (filter.appVersion) {
    const prefix = filter.appVersion.replace('*', '')
    if (!device.appVersion.startsWith(prefix)) return false
  }

  return true
}
