import { tsdbPool } from '../db/timescale/client'
import { portalConnManager } from '../websocket/portalConnectionManager'
import { deviceService } from './deviceService'
import { screenService } from './screenService'
import { logger } from '../shared/logger'
import type { LiveEventMessage } from '../shared/types/ws.protocol'

interface ProcessEventInput {
  appId: string
  deviceId: string
  sessionId?: string
  screenName: string
  eventType: string
  ts: Date
  durationMs?: number
  platform?: string
  properties: Record<string, unknown>
}

export const eventService = {
  async process(input: ProcessEventInput): Promise<void> {
    await tsdbPool.query(
      `INSERT INTO screen_events
         (time, app_id, device_id, session_id, screen_name, event_type, duration_ms, platform, properties)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        input.ts,
        input.appId,
        input.deviceId,
        input.sessionId ?? null,
        input.screenName,
        input.eventType,
        input.durationMs ?? null,
        input.platform ?? null,
        JSON.stringify(input.properties),
      ],
    )

    await screenService.upsert(input.appId, input.screenName, input.platform ?? '')

    await deviceService.updateLastSeen(input.appId, input.deviceId)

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
