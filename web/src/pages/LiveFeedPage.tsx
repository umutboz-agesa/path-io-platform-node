import { useState } from 'react'
import { useApps } from '../api/apps'
import { usePortalWebSocket } from '../hooks/useWebSocket'
import { useLiveStore } from '../store/liveStore'
import { Badge } from '../components/ui/Badge'

function LiveFeedContent({ appId }: { appId: string }) {
  usePortalWebSocket(appId)
  const { events, connected, clearEvents } = useLiveStore()

  return (
    <div className="flex flex-col h-full">
      {/* Status bar */}
      <div className="flex items-center justify-between px-6 py-3 bg-white border-b border-gray-200">
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${connected ? 'bg-green-500 animate-pulse' : 'bg-gray-300'}`} />
          <span className="text-sm text-gray-600">{connected ? 'Bağlı — canlı dinleniyor' : 'Bağlantı kesildi'}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-400">{events.length} event</span>
          <button onClick={clearEvents} className="text-xs text-gray-400 hover:text-gray-600 underline">
            Temizle
          </button>
        </div>
      </div>

      {/* Event list */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {events.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-gray-400">
            <p className="text-4xl mb-3">📡</p>
            <p className="text-sm">Event bekleniyor…</p>
            <p className="text-xs mt-1">SDK bağlandığında screen_event'ler burada görünür.</p>
          </div>
        )}
        {events.map((ev, i) => (
          <div key={i} className="flex items-center gap-3 bg-white rounded-lg border border-gray-100 px-4 py-3 shadow-sm">
            <div className="shrink-0">
              <Badge variant={ev.device.platform === 'ios' ? 'blue' : 'green'}>
                {ev.device.platform}
              </Badge>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-900 truncate">{ev.screen}</p>
              <p className="text-xs text-gray-400 truncate">{ev.device.model} · {ev.device.app_version}</p>
            </div>
            <div className="shrink-0 text-right">
              <Badge variant={ev.event_type === 'screen_view' ? 'green' : 'yellow'}>
                {ev.event_type}
              </Badge>
              <p className="text-xs text-gray-400 mt-1">
                {new Date(ev.ts).toLocaleTimeString('tr-TR')}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function LiveFeedPage() {
  const { data } = useApps()
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null)

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-8 py-6 border-b border-gray-200 bg-white">
        <h1 className="text-2xl font-bold text-gray-900">Live Feed</h1>
        <p className="text-sm text-gray-500 mt-0.5">Gerçek zamanlı SDK event akışı</p>
        <div className="mt-3 flex items-center gap-3">
          <label className="text-sm text-gray-600">Uygulama:</label>
          <select
            value={selectedAppId ?? ''}
            onChange={(e) => setSelectedAppId(e.target.value || null)}
            className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">— Seç —</option>
            {data?.data.map((app) => (
              <option key={app.id} value={app.id}>{app.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Feed */}
      <div className="flex-1 overflow-hidden">
        {selectedAppId ? (
          <LiveFeedContent key={selectedAppId} appId={selectedAppId} />
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-gray-400">
            <p className="text-4xl mb-3">📱</p>
            <p className="text-sm">Yukarıdan bir uygulama seçin.</p>
          </div>
        )}
      </div>
    </div>
  )
}
