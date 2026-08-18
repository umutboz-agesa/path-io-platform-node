import WebSocket from 'ws'

interface PortalConnection {
  ws: WebSocket
  userId: string
  subscribedAppIds: Set<string>
}

class PortalConnectionManager {
  private connections = new Map<string, PortalConnection>()

  register(connId: string, conn: PortalConnection): void {
    this.connections.set(connId, conn)
  }

  unregister(connId: string): void {
    this.connections.delete(connId)
  }

  subscribe(connId: string, appId: string): void {
    this.connections.get(connId)?.subscribedAppIds.add(appId)
  }

  broadcastLiveEvent(appId: string, message: object): void {
    const payload = JSON.stringify(message)
    for (const conn of this.connections.values()) {
      if (conn.subscribedAppIds.has(appId) && conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.send(payload)
      }
    }
  }

  stats() {
    return { totalConnections: this.connections.size }
  }
}

export const portalConnManager = new PortalConnectionManager()
