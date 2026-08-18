import { redis } from '../../db/redis/client'
import { sdkConnManager } from '../sdkConnectionManager'
import { logger } from '../../shared/logger'
import type { ScreenEventMessage } from '../../shared/types/ws.protocol'

export async function handleScreenEvent(msg: ScreenEventMessage): Promise<void> {
  const conn = sdkConnManager.getConnection(msg.device_id)
  if (!conn) {
    logger.warn({ deviceId: msg.device_id }, 'screen_event from unregistered device')
    return
  }

  const sessionId = msg.session_id ?? conn.sessionId ?? ''

  await redis.xadd(
    `events:${conn.appId}`,
    '*',
    'app_id',     conn.appId,
    'device_id',  msg.device_id,
    'session_id', sessionId,
    'screen',     msg.payload.screen,
    'event',      msg.payload.event,
    'ts',         String(msg.payload.ts),
    'duration',   String(msg.payload.duration_ms ?? 0),
    'platform',   conn.platform,
    'props',      JSON.stringify(msg.payload.props ?? {}),
  )
}
