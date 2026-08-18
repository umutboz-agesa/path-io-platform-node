import { eq, and } from 'drizzle-orm'
import { db } from '../db/postgres/client'
import { insights, apps } from '../db/postgres/schema'
import { sdkConnManager } from '../websocket/sdkConnectionManager'
import { insightEngine } from './insightEngine'
import { AppError } from '../shared/errors'

type InsightTarget =
  | { type: 'all' }
  | { type: 'platform'; platform: string }
  | { type: 'device'; device_id: string }
  | { type: 'devices'; device_ids: string[] }
  | { type: 'filter'; filter: { platform?: string; osVersion?: string; appVersion?: string } }

export const pushService = {
  async sendInsight(appId: string, insightId: string): Promise<{ sent: number; failed: number }> {
    const [insight] = await db
      .select()
      .from(insights)
      .where(and(eq(insights.id, insightId), eq(insights.appId, appId)))

    if (!insight) throw AppError.notFound('Insight not found')

    const [app] = await db.select().from(apps).where(eq(apps.id, appId))
    if (!app || !app.isActive) throw AppError.notFound('App not found')

    const target = (insight.target ?? { type: 'all' }) as InsightTarget
    const deviceIds = resolveTargetDevices(appId, target)

    const result = await insightEngine.pushToDevices(insight, deviceIds, null)

    if (insight.status !== 'active') {
      await db
        .update(insights)
        .set({ status: 'sent', sentAt: new Date() })
        .where(eq(insights.id, insightId))
    }

    return result
  },

  async sendDataPush(
    appId: string,
    event: string,
    data: Record<string, unknown>,
    target?: InsightTarget,
  ): Promise<{ sent: number }> {
    const message = { type: 'data_push' as const, event, data }
    const t = target ?? { type: 'all' as const }
    let sent = 0

    if (t.type === 'all') {
      sdkConnManager.broadcastToApp(appId, message)
      sent = sdkConnManager.getConnectedDeviceIds(appId).length
    } else if (t.type === 'platform') {
      sdkConnManager.broadcastToApp(appId, message, t.platform)
      sent = 1
    } else if (t.type === 'device') {
      sdkConnManager.sendToDevices([t.device_id], message)
      sent = 1
    } else if (t.type === 'devices') {
      sdkConnManager.sendToDevices(t.device_ids, message)
      sent = t.device_ids.length
    }

    return { sent }
  },
}

function resolveTargetDevices(appId: string, target: InsightTarget): string[] {
  if (target.type === 'all') return sdkConnManager.getConnectedDeviceIds(appId)
  if (target.type === 'platform') {
    return sdkConnManager.getConnectedDeviceIds(appId).filter((id) => {
      const conn = sdkConnManager.getConnection(id)
      return conn?.platform === target.platform
    })
  }
  if (target.type === 'device') return [target.device_id]
  if (target.type === 'devices') return target.device_ids
  return []
}
