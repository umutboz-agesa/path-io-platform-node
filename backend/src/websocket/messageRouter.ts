import WebSocket from 'ws'
import { handleSdkInit } from './handlers/sdkInitHandler'
import { handleScreenEvent } from './handlers/screenEventHandler'
import { logger } from '../shared/logger'
import { redis } from '../db/redis/client'
import { db } from '../db/postgres/client'
import { insightDeliveries, insights, appMembers } from '../db/postgres/schema'
import { eq, and, desc, sql } from 'drizzle-orm'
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
      case 'analytics_id': {
        const conn = sdkConnManager.findBySocket(ws)
        if (!conn) break
        const { analytics_id, instance_id } = msg as unknown as {
          analytics_id?: string
          instance_id?: string
        }
        const analyticsId = analytics_id?.trim() || null
        const instanceId = instance_id?.trim() || null
        if (!analyticsId && !instanceId) break

        // Raw SQL: tekillik indeksi COALESCE(analytics_user_id, '') ifadesi üzerinde
        // tanımlı, Drizzle'ın onConflictDoUpdate'i ifade hedefi alamıyor.
        //
        // instance_id'de COALESCE: login öncesi satır yalnız instance_id taşır; login
        // sonrası aynı cihaz için analytics_id'li AYRI satır açılır ve onun instance_id'si
        // boş gelebilir. Boş değer doluyu ezmemeli.
        //
        // Logout'ta satır SİLİNMİYOR — GA sorgusu 3 ay geriye bakıyor, iki ay önceki bir
        // user_id'yi cihaza çevirebilmek için eşleşmenin durması gerek. Logout yalnız SDK
        // tarafında etkili, dolayısıyla last_seen bayatlar ve çözümleme en tazeyi seçer.
        await db.execute(sql`
          INSERT INTO device_identities
            (id, app_id, device_id, analytics_user_id, analytics_instance_id, first_seen, last_seen)
          VALUES (gen_random_uuid(), ${conn.appId}::uuid, ${conn.deviceId}, ${analyticsId}, ${instanceId}, now(), now())
          ON CONFLICT (app_id, device_id, COALESCE(analytics_user_id, '')) DO UPDATE SET
            analytics_instance_id = COALESCE(EXCLUDED.analytics_instance_id, device_identities.analytics_instance_id),
            last_seen = now()
        `)
        logger.info({ deviceId: conn.deviceId, analyticsId, instanceId }, 'analytics_id recorded')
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
