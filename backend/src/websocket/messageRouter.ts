import WebSocket from 'ws'
import { handleSdkInit } from './handlers/sdkInitHandler'
import { handleScreenEvent } from './handlers/screenEventHandler'
import { logger } from '../shared/logger'
import { redis } from '../db/redis/client'
import { db } from '../db/postgres/client'
import { insightDeliveries, insights, appMembers } from '../db/postgres/schema'
import { eq, and, desc } from 'drizzle-orm'
import { sdkConnManager } from './sdkConnectionManager'
import type { SdkIncomingMessage } from '../shared/types/ws.protocol'

export async function routeMessage(ws: WebSocket, raw: string | Buffer): Promise<void> {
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
      case 'insight_optout': {
        const { insight_id, device_id } = msg as unknown as { insight_id: string; device_id: string }
        if (insight_id && device_id) {
          await redis.set(`insight_optout:${insight_id}:${device_id}`, '1')
          // Also record as permanent_dismiss action on the latest delivery
          await recordDeliveryAction(insight_id, device_id, 'permanent_dismiss')
          logger.info({ insightId: insight_id, deviceId: device_id }, 'insight_optout recorded')
        }
        break
      }
      case 'insight_action': {
        const { insight_id, device_id, action } = msg as unknown as {
          insight_id: string
          device_id: string
          action: string
        }
        if (insight_id && device_id && action) {
          await recordDeliveryAction(insight_id, device_id, action)
          if (action === 'action_clicked') {
            const [ins] = await db.select({ action: insights.action }).from(insights).where(eq(insights.id, insight_id))
            const actionType = (ins?.action as { type?: string } | null)?.type
            if (actionType !== 'return_to' && actionType !== 'set_value') {
              await redis.set(`insight_optout:${insight_id}:${device_id}`, '1')
            }
          }
          logger.info({ insightId: insight_id, deviceId: device_id, action }, 'insight_action recorded')
        }
        break
      }
      case 'member_register': {
        const conn = sdkConnManager.findBySocket(ws)
        if (!conn) break
        const { key, element_type, screen, platform } = msg as unknown as {
          key: string
          element_type?: string
          screen: string
          platform?: string
        }
        if (key && screen) {
          await db
            .insert(appMembers)
            .values({
              appId: conn.appId,
              key,
              elementType: element_type ?? 'input',
              screen,
              platform: platform ?? conn.platform ?? 'ios',
              lastRegisteredAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [appMembers.appId, appMembers.key, appMembers.platform],
              set: { screen, elementType: element_type ?? 'input', lastRegisteredAt: new Date() },
            })
          logger.info({ appId: conn.appId, key, screen }, 'member_register recorded')
        }
        break
      }
      default:
        logger.warn({ type: (msg as { type: string }).type }, 'Unknown WS message type')
    }
  } catch (err: unknown) {
    const e = err as { message?: string; code?: string; statusCode?: number }
    logger.error({ err, type: msg.type }, 'WS handler error')

    if (msg.type === 'sdk_init') {
      const code = e.statusCode === 401 ? 'UNAUTHORIZED' : 'INTERNAL'
      ws.send(JSON.stringify({ type: 'init_error', code, message: e.message ?? 'Init failed' }))
      ws.close(1008, e.message ?? 'Init failed')
      return
    }

    ws.send(JSON.stringify({ error: e.message ?? 'Internal error', code: e.code ?? 'INTERNAL' }))
  }
}

async function recordDeliveryAction(insightId: string, deviceId: string, action: string): Promise<void> {
  try {
    // Find the most recent delivery for this insight+device and update it
    const [latest] = await db
      .select({ id: insightDeliveries.id })
      .from(insightDeliveries)
      .where(and(eq(insightDeliveries.insightId, insightId), eq(insightDeliveries.deviceId, deviceId)))
      .orderBy(desc(insightDeliveries.deliveredAt))
      .limit(1)

    if (latest) {
      const patch =
        action === 'action_clicked'
          ? { actionClickedAt: new Date(), userAction: 'action_clicked' as const, interactedAt: new Date() }
          : { userAction: action, interactedAt: new Date() }
      await db
        .update(insightDeliveries)
        .set(patch)
        .where(eq(insightDeliveries.id, latest.id))
    }
  } catch (err) {
    logger.warn({ err, insightId, deviceId, action }, 'recordDeliveryAction failed (non-fatal)')
  }
}
