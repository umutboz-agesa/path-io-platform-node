import { eq, and, or, isNull, gt, lte, like, count, desc, sql } from 'drizzle-orm'
import { db } from '../db/postgres/client'
import { redis } from '../db/redis/client'
import { funnels, insights, insightDeliveries } from '../db/postgres/schema'
import { FunnelDefinition, FunnelStep, FunnelTargetFilter } from '../shared/types/engine.types'
import { logger } from '../shared/logger'

const CACHE_TTL = 60

function toDefinition(r: typeof funnels.$inferSelect): FunnelDefinition {
  return {
    id: r.id,
    appId: r.appId,
    name: r.name,
    steps: (r.steps as FunnelStep[]) ?? [],
    globalTimeoutMs: r.globalTimeoutMs,
    targetFilter: (r.targetFilter as FunnelTargetFilter) ?? {},
    triggerMode: (r.triggerMode as 'session_once' | 'screen_visit') ?? 'session_once',
    isActive: r.isActive,
    startsAt: r.startsAt?.toISOString() ?? null,
    expiresAt: r.expiresAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }
}

export const funnelService = {
  async create(input: {
    appId: string
    name: string
    steps: FunnelStep[]
    globalTimeoutMs?: number
    targetFilter?: FunnelTargetFilter
    triggerMode?: string
    startsAt?: string
    expiresAt?: string
  }) {
    const [row] = await db
      .insert(funnels)
      .values({
        appId: input.appId,
        name: input.name,
        steps: input.steps,
        globalTimeoutMs: input.globalTimeoutMs ?? 1_800_000,
        targetFilter: input.targetFilter ?? {},
        triggerMode: input.triggerMode ?? 'session_once',
        isActive: true,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      })
      .returning()

    await this.invalidateCache(input.appId)
    return row
  },

  async update(
    id: string,
    appId: string,
    input: Partial<{
      name: string
      steps: FunnelStep[]
      globalTimeoutMs: number
      targetFilter: FunnelTargetFilter
      triggerMode: string
      isActive: boolean
      startsAt: string | null
      expiresAt: string | null
    }>,
  ) {
    const { expiresAt, startsAt, ...rest } = input
    const [row] = await db
      .update(funnels)
      .set({
        ...rest,
        updatedAt: new Date(),
        ...(startsAt !== undefined ? { startsAt: startsAt ? new Date(startsAt) : null } : {}),
        ...(expiresAt !== undefined ? { expiresAt: expiresAt ? new Date(expiresAt) : null } : {}),
      })
      .where(and(eq(funnels.id, id), eq(funnels.appId, appId)))
      .returning()

    await this.invalidateCache(appId)
    return row
  },

  async delete(id: string, appId: string) {
    await db.delete(funnels).where(and(eq(funnels.id, id), eq(funnels.appId, appId)))
    await this.invalidateCache(appId)
  },

  async list(appId: string): Promise<FunnelDefinition[]> {
    const rows = await db.select().from(funnels).where(eq(funnels.appId, appId))
    return rows.map(toDefinition)
  },

  async getActiveFunnels(appId: string): Promise<FunnelDefinition[]> {
    const cacheKey = `funnels_cache:${appId}`
    const cached = await redis.get(cacheKey)
    if (cached) return JSON.parse(cached) as FunnelDefinition[]

    const now = new Date()
    const rows = await db
      .select()
      .from(funnels)
      .where(
        and(
          eq(funnels.appId, appId),
          eq(funnels.isActive, true),
          or(isNull(funnels.startsAt), lte(funnels.startsAt, now)),
          or(isNull(funnels.expiresAt), gt(funnels.expiresAt, now)),
        ),
      )

    // Auto-deactivate funnels that just expired (isActive still true in DB)
    const expiredRows = await db
      .select({ id: funnels.id })
      .from(funnels)
      .where(
        and(
          eq(funnels.appId, appId),
          eq(funnels.isActive, true),
          gt(now, funnels.expiresAt),
        ),
      )
    if (expiredRows.length > 0) {
      await Promise.all(
        expiredRows.map((r) =>
          db.update(funnels).set({ isActive: false, updatedAt: new Date() }).where(eq(funnels.id, r.id)),
        ),
      )
      logger.info({ appId, count: expiredRows.length }, 'Auto-deactivated expired funnels')
    }

    const result = rows.map(toDefinition)
    await redis.setex(cacheKey, CACHE_TTL, JSON.stringify(result))
    return result
  },

  // Returns insight IDs linked to this funnel (used to notify connected clients).
  async restart(funnelId: string, appId: string): Promise<string[]> {
    // 1. Clear funnel_state + funnel_visit_fired keys
    const [stateKeys, visitKeys] = await Promise.all([
      redis.keys(`funnel_state:${funnelId}:*`),
      redis.keys(`funnel_visit_fired:${funnelId}:*`),
    ])
    const stateAndVisit = [...stateKeys, ...visitKeys]
    if (stateAndVisit.length > 0) await redis.del(...stateAndVisit)

    // 2. Find all insights linked to this funnel
    const linkedInsights = await db
      .select({ id: insights.id })
      .from(insights)
      .where(eq(insights.funnelId, funnelId))

    for (const insight of linkedInsights) {
      const sentPattern = `insight_sent:${insight.id}:*`
      const optoutPattern = `insight_optout:${insight.id}:*`
      const pendingPattern = `pending_insight:*:${insight.id}`

      const [sentKeys, optoutKeys, pendingKeys] = await Promise.all([
        redis.keys(sentPattern),
        redis.keys(optoutPattern),
        redis.keys(pendingPattern),
      ])
      const toDelete = [...sentKeys, ...optoutKeys, ...pendingKeys]
      if (toDelete.length > 0) await redis.del(...toDelete)
    }

    // 3. Delete delivery history for this funnel
    await db.delete(insightDeliveries).where(eq(insightDeliveries.funnelId, funnelId))

    await this.invalidateCache(appId)
    logger.info({ funnelId, appId, stateKeysCleared: stateKeys.length, visitKeysCleared: visitKeys.length }, 'Funnel restarted')

    return linkedInsights.map((i) => i.id)
  },

  async getHistory(
    funnelId: string,
    appId: string,
    opts: {
      limit?: number
      offset?: number
      status?: string
      userAction?: string
      deviceId?: string
    } = {},
  ) {
    const { limit = 100, offset = 0, status, userAction, deviceId } = opts

    const conditions = [
      eq(insightDeliveries.funnelId, funnelId),
      eq(insightDeliveries.appId, appId),
      ...(status ? [eq(insightDeliveries.status, status)] : []),
      ...(userAction === 'none'
        ? [isNull(insightDeliveries.userAction)]
        : userAction
        ? [eq(insightDeliveries.userAction, userAction)]
        : []),
      ...(deviceId ? [like(insightDeliveries.deviceId, `%${deviceId}%`)] : []),
    ]

    const [rows, [{ total }]] = await Promise.all([
      db
        .select()
        .from(insightDeliveries)
        .where(and(...conditions))
        .orderBy(desc(insightDeliveries.deliveredAt))
        .limit(limit)
        .offset(offset),
      db
        .select({ total: count() })
        .from(insightDeliveries)
        .where(and(...conditions)),
    ])

    return { data: rows, meta: { total: Number(total), limit, offset } }
  },

  async getDeviceSummary(funnelId: string, appId: string) {
    const result = await db.execute(sql`
      SELECT
        device_id                                                            AS "deviceId",
        COUNT(*)::int                                                        AS total,
        COUNT(*) FILTER (WHERE status = 'delivered')::int                   AS delivered,
        COUNT(*) FILTER (WHERE status = 'failed')::int                      AS failed,
        COUNT(*) FILTER (WHERE user_action IS NOT NULL)::int                AS "actionCount",
        COUNT(*) FILTER (WHERE action_clicked_at IS NOT NULL)::int          AS "clickCount",
        MAX(delivered_at)                                                    AS "lastDeliveredAt",
        MAX(action_clicked_at)                                               AS "lastActionClickedAt",
        (
          SELECT user_action
          FROM insight_deliveries d2
          WHERE d2.device_id = d.device_id
            AND d2.funnel_id = ${funnelId}
            AND d2.app_id   = ${appId}
            AND d2.user_action IS NOT NULL
          ORDER BY d2.delivered_at DESC
          LIMIT 1
        )                                                                    AS "lastUserAction"
      FROM insight_deliveries d
      WHERE funnel_id = ${funnelId}
        AND app_id    = ${appId}
      GROUP BY device_id
      ORDER BY MAX(delivered_at) DESC
    `)
    const rows = (result as unknown as { rows: unknown[] }).rows ?? result
    return rows as {
      deviceId: string
      total: number
      delivered: number
      failed: number
      actionCount: number
      clickCount: number
      lastDeliveredAt: string
      lastActionClickedAt: string | null
      lastUserAction: string | null
    }[]
  },

  async invalidateCache(appId: string): Promise<void> {
    await redis.del(`funnels_cache:${appId}`)
    logger.debug({ appId }, 'Funnel cache invalidated')
  },
}
