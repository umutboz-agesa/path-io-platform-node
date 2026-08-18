import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useApp } from '../api/apps'
import { useDevices, useDeviceSessions } from '../api/devices'
import type { Device, Session } from '../types/api'
import { CopyableId } from '../components/ui/CopyableId'

function platformBadge(platform: string) {
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
      platform === 'ios' ? 'bg-blue-50 text-blue-600' : 'bg-green-50 text-green-700'
    }`}>
      {platform}
    </span>
  )
}

function SessionRow({ session, onView }: { session: Session; onView: () => void }) {
  const duration = session.endedAt
    ? Math.round((new Date(session.endedAt).getTime() - new Date(session.startedAt).getTime()) / 1000)
    : null

  return (
    <div
      onClick={onView}
      className="flex items-center justify-between px-4 py-3 hover:bg-gray-50 cursor-pointer transition-colors"
    >
      <div>
        <p className="text-xs font-mono text-gray-700">{session.id.slice(0, 18)}…</p>
        <p className="text-xs text-gray-400 mt-0.5">
          {new Date(session.startedAt).toLocaleString('tr-TR')}
          {duration !== null && <span className="ml-2 text-gray-300">· {duration}s</span>}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <span className={`text-xs px-2 py-0.5 rounded-full ${
          session.endedAt ? 'bg-gray-100 text-gray-500' : 'bg-green-50 text-green-600'
        }`}>
          {session.endedAt ? 'bitti' : 'aktif'}
        </span>
        <span className="text-gray-300 text-xs">→</span>
      </div>
    </div>
  )
}

function DeviceCard({ device, appId }: { device: Device; appId: string }) {
  const navigate = useNavigate()
  const [expanded, setExpanded] = useState(false)
  const { data: sessions, isLoading } = useDeviceSessions(appId, device.deviceId)

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div
        className="flex items-center justify-between px-5 py-4 cursor-pointer hover:bg-gray-50"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {platformBadge(device.platform)}
            <p className="text-sm font-semibold text-gray-900 truncate">{device.model}</p>
          </div>
          <CopyableId id={device.deviceId} truncate={20} className="mt-0.5" />
          <p className="text-xs text-gray-400 mt-0.5">
            iOS {device.osVersion} · v{device.appVersion} · Son görülme: {new Date(device.lastSeen).toLocaleString('tr-TR')}
          </p>
        </div>
        <div className="flex items-center gap-3 ml-4 shrink-0">
          <span className="text-xs text-gray-400">{sessions?.length ?? 0} session</span>
          <span className="text-gray-400 text-sm">{expanded ? '▲' : '▼'}</span>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-gray-100">
          {isLoading ? (
            <p className="px-5 py-3 text-xs text-gray-400">Yükleniyor…</p>
          ) : sessions?.length === 0 ? (
            <p className="px-5 py-3 text-xs text-gray-400">Henüz session yok.</p>
          ) : (
            <div className="divide-y divide-gray-50">
              {sessions?.map((s) => (
                <SessionRow
                  key={s.id}
                  session={s}
                  onView={() => navigate(`/apps/${appId}/sessions/${s.id}`)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function DevicesPage() {
  const { id: appId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { data: app } = useApp(appId!)
  const { data: devices, isLoading } = useDevices(appId!)

  return (
    <div className="p-8 max-w-3xl">
      <button onClick={() => navigate(`/apps/${appId}`)} className="text-sm text-indigo-600 hover:underline mb-6 inline-flex items-center gap-1">
        ← {app?.name ?? 'App'}
      </button>

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Cihazlar</h1>
          <p className="text-sm text-gray-500 mt-0.5">{devices?.length ?? 0} kayıtlı cihaz</p>
        </div>
      </div>

      {isLoading ? (
        <div className="text-gray-400 text-sm">Yükleniyor…</div>
      ) : devices?.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400 text-sm shadow-sm">
          Henüz bağlanan cihaz yok.
        </div>
      ) : (
        <div className="space-y-4">
          {devices?.map((d) => (
            <DeviceCard key={d.id} device={d} appId={appId!} />
          ))}
        </div>
      )}
    </div>
  )
}
