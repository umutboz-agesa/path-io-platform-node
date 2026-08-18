import WebSocket from 'ws'
import { logger } from '../shared/logger'

export interface SdkConnection {
  ws: WebSocket
  appId: string
  deviceId: string
  sessionId: string
  apiKey: string
  platform: string
  connectedAt: Date
}

class SdkConnectionManager {
  private connections = new Map<string, SdkConnection>()
  private appIndex = new Map<string, Set<string>>()

  register(deviceId: string, conn: SdkConnection): void {
    this.unregister(deviceId)
    this.connections.set(deviceId, conn)

    if (!this.appIndex.has(conn.appId)) {
      this.appIndex.set(conn.appId, new Set())
    }
    this.appIndex.get(conn.appId)!.add(deviceId)

    logger.info({ deviceId, appId: conn.appId }, 'SDK connected')
  }

  unregister(deviceId: string): void {
    const conn = this.connections.get(deviceId)
    if (!conn) return

    this.connections.delete(deviceId)
    this.appIndex.get(conn.appId)?.delete(deviceId)

    logger.info({ deviceId, appId: conn.appId }, 'SDK disconnected')
  }

  getConnection(deviceId: string): SdkConnection | undefined {
    return this.connections.get(deviceId)
  }

  findBySocket(ws: WebSocket): SdkConnection | undefined {
    for (const conn of this.connections.values()) {
      if (conn.ws === ws) return conn
    }
    return undefined
  }

  broadcastToApp(appId: string, message: object, platform?: string): void {
    const deviceIds = this.appIndex.get(appId)
    if (!deviceIds) return

    const payload = JSON.stringify(message)
    for (const deviceId of deviceIds) {
      const conn = this.connections.get(deviceId)
      if (conn?.ws.readyState === WebSocket.OPEN) {
        if (!platform || conn.platform === platform) {
          conn.ws.send(payload)
        }
      }
    }
  }

  sendToDevices(deviceIds: string[], message: object): void {
    const payload = JSON.stringify(message)
    for (const deviceId of deviceIds) {
      const conn = this.connections.get(deviceId)
      if (conn?.ws.readyState === WebSocket.OPEN) {
        conn.ws.send(payload)
      }
    }
  }

  getConnectedDeviceIds(appId: string): string[] {
    return Array.from(this.appIndex.get(appId) ?? [])
  }

  getAllConnections(): Map<string, SdkConnection> {
    return this.connections
  }

  stats() {
    return {
      totalConnections: this.connections.size,
      connectedApps: this.appIndex.size,
    }
  }
}

export const sdkConnManager = new SdkConnectionManager()
