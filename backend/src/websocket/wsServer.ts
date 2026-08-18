import { WebSocketServer, WebSocket } from 'ws'
import type { IncomingMessage } from 'http'
import { randomUUID } from 'crypto'
import { routeMessage } from './messageRouter'
import { sdkConnManager } from './sdkConnectionManager'
import { portalConnManager } from './portalConnectionManager'
import { sessionService } from '../services/sessionService'
import { logger } from '../shared/logger'

export function createWsServer(): WebSocketServer {
  const wss = new WebSocketServer({ port: Number(process.env.WS_PORT) || 3001 })

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const url = req.url ?? '/'

    if (url.startsWith('/sdk')) {
      handleSdkConnection(ws)
    } else if (url.startsWith('/portal')) {
      handlePortalConnection(ws)
    } else {
      ws.close(1008, 'Unknown connection type')
    }
  })

  wss.on('listening', () => {
    logger.info(`WebSocket server on port ${process.env.WS_PORT || 3001}`)
  })

  return wss
}

function handleSdkConnection(ws: WebSocket): void {
  (ws as WebSocket & { isAlive: boolean }).isAlive = true

  ws.on('pong', () => {
    (ws as WebSocket & { isAlive: boolean }).isAlive = true
  })

  ws.on('message', (data) => {
    routeMessage(ws, data as string | Buffer).catch((err) =>
      logger.error({ err }, 'routeMessage error'),
    )
  })

  ws.on('close', () => {
    const conn = sdkConnManager.findBySocket(ws)
    if (conn) {
      sessionService.end(conn.sessionId).catch(() => {})
      sdkConnManager.unregister(conn.deviceId)
    }
  })

  ws.on('error', (err) => logger.error({ err }, 'SDK WS error'))
}

function handlePortalConnection(ws: WebSocket): void {
  const connId = randomUUID()

  portalConnManager.register(connId, {
    ws,
    userId: 'anonymous',
    subscribedAppIds: new Set(),
  })

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString()) as { type: string; app_id?: string }
      if (msg.type === 'subscribe' && msg.app_id) {
        portalConnManager.subscribe(connId, msg.app_id)
        ws.send(JSON.stringify({ type: 'subscribed', app_id: msg.app_id }))
      }
    } catch { /* ignore malformed */ }
  })

  ws.on('close', () => portalConnManager.unregister(connId))
  ws.on('error', (err) => logger.error({ err }, 'Portal WS error'))
}

export function startHeartbeat(wss: WebSocketServer): NodeJS.Timer {
  return setInterval(() => {
    wss.clients.forEach((ws) => {
      const socket = ws as WebSocket & { isAlive: boolean }
      if (!socket.isAlive) {
        socket.terminate()
        return
      }
      socket.isAlive = false
      socket.ping()
    })
  }, 30_000)
}
