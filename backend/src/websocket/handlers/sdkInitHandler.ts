import WebSocket from 'ws'
import { AppError } from '../../shared/errors'
import { configService } from '../../services/configService'
import { deviceService } from '../../services/deviceService'
import { sessionService } from '../../services/sessionService'
import { insightEngine } from '../../services/insightEngine'
import { sdkConnManager } from '../sdkConnectionManager'
import { logger } from '../../shared/logger'
import type { SdkInitMessage } from '../../shared/types/ws.protocol'

export async function handleSdkInit(ws: WebSocket, msg: SdkInitMessage): Promise<void> {
  const app = await configService.getAppByApiKey(msg.api_key)
  if (!app) throw new AppError('UNAUTHORIZED', 'Invalid api_key', 401)

  const bundleIds = (app.bundleIds ?? {}) as { ios?: string; android?: string }
  const expectedBundleId = bundleIds[msg.device.platform]
  if (expectedBundleId && msg.bundle_id !== expectedBundleId) {
    throw new AppError('UNAUTHORIZED', 'Bundle ID mismatch', 401)
  }

  await deviceService.upsert({
    appId: app.id,
    deviceId: msg.device.id,
    platform: msg.device.platform,
    osVersion: msg.device.os_version,
    appVersion: msg.device.app_version,
    model: msg.device.model,
  })

  await sessionService.upsert({
    sessionId: msg.session_id,
    appId: app.id,
    deviceId: msg.device.id,
    platform: msg.device.platform,
    appVersion: msg.device.app_version,
    osVersion: msg.device.os_version,
    model: msg.device.model,
  })

  sdkConnManager.register(msg.device.id, {
    ws,
    appId: app.id,
    deviceId: msg.device.id,
    sessionId: msg.session_id,
    apiKey: msg.api_key,
    platform: msg.device.platform,
    connectedAt: new Date(),
  })

  ws.send(JSON.stringify({ type: 'init_ok', app_id: app.id, session_id: msg.session_id }))

  const config = await configService.getSdkConfig(app.id)
  ws.send(JSON.stringify({ type: 'config_update', config }))

  // Send pending insights to SDK — SDK caches them and shows each when user reaches the target screen
  const pendingInsights = await insightEngine.collectPendingForDevice(msg.device.id, app.id)
  if (pendingInsights.length > 0) {
    ws.send(JSON.stringify({ type: 'pending_insights', insights: pendingInsights }))
    logger.info({ deviceId: msg.device.id, count: pendingInsights.length }, 'Sent pending_insights to SDK')
  }
}
