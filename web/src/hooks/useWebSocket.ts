import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLiveStore } from '../store/liveStore'
import type { LiveEvent } from '../types/api'

const WS_URL = import.meta.env.VITE_WS_URL ?? 'ws://localhost:3001'

export function usePortalWebSocket(appId: string | null) {
  const wsRef = useRef<WebSocket | null>(null)
  const { addEvent, setConnected, setSubscribedApp } = useLiveStore()
  const qc = useQueryClient()
  const invalidateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!appId) return

    setSubscribedApp(appId)

    const ws = new WebSocket(`${WS_URL}/portal`)
    wsRef.current = ws

    ws.onopen = () => {
      setConnected(true)
      ws.send(JSON.stringify({ type: 'subscribe', app_id: appId }))
    }

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data as string)
        if (msg.type === 'live_event') {
          addEvent(msg as LiveEvent)
          // Throttle: en fazla 5 saniyede bir screens + sdkConfig invalidate et
          if (!invalidateTimerRef.current) {
            invalidateTimerRef.current = setTimeout(() => {
              qc.invalidateQueries({ queryKey: ['screens', appId] })
              qc.invalidateQueries({ queryKey: ['apps', 'sdk-config', appId] })
              invalidateTimerRef.current = null
            }, 5_000)
          }
        }
      } catch { /* ignore */ }
    }

    ws.onclose = () => setConnected(false)
    ws.onerror = () => setConnected(false)

    return () => {
      ws.close()
      setConnected(false)
      if (invalidateTimerRef.current) clearTimeout(invalidateTimerRef.current)
    }
  }, [appId])

  const send = (data: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(data))
    }
  }

  return { send }
}
