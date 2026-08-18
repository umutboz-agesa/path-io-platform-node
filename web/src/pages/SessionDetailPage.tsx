import { useParams, useNavigate } from 'react-router-dom'
import { useSessionDetail } from '../api/devices'
import { useApp } from '../api/apps'
import type { ScreenSummary, ScreenEvent } from '../types/api'

function fmtDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`
}

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function ScreenSummaryTable({ rows }: { rows: ScreenSummary[] }) {
  const total = rows.reduce((s, r) => s + Number(r.total_duration_ms), 0)

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100">
        <h2 className="font-semibold text-gray-800">Ekran Özeti</h2>
        <p className="text-xs text-gray-400 mt-0.5">Toplam geçirilen süre: {fmtDuration(total)}</p>
      </div>
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-xs text-gray-500 uppercase tracking-wide">
          <tr>
            <th className="px-5 py-3 text-left">Ekran</th>
            <th className="px-5 py-3 text-right">Görüntülenme</th>
            <th className="px-5 py-3 text-right">Toplam Süre</th>
            <th className="px-5 py-3 text-right">İlk Görülme</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-50">
          {rows.map((r) => (
            <tr key={r.screen_name} className="hover:bg-gray-50">
              <td className="px-5 py-3 font-mono text-gray-800 text-xs">{r.screen_name}</td>
              <td className="px-5 py-3 text-right text-gray-600">{r.views}</td>
              <td className="px-5 py-3 text-right text-gray-600">{fmtDuration(Number(r.total_duration_ms))}</td>
              <td className="px-5 py-3 text-right text-gray-400 text-xs">{fmtTime(r.first_seen)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function EventTimeline({ events }: { events: ScreenEvent[] }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100">
        <h2 className="font-semibold text-gray-800">Aktivite Timeline</h2>
        <p className="text-xs text-gray-400 mt-0.5">{events.length} event</p>
      </div>
      <div className="divide-y divide-gray-50 max-h-96 overflow-y-auto">
        {events.map((e, i) => (
          <div key={i} className="flex items-start gap-4 px-5 py-3">
            <span className="text-xs text-gray-300 font-mono w-20 shrink-0 pt-0.5">{fmtTime(e.time)}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-mono text-gray-800">{e.screen_name}</span>
                <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                  e.event_type === 'screen_view'
                    ? 'bg-blue-50 text-blue-600'
                    : e.event_type === 'screen_exit'
                    ? 'bg-orange-50 text-orange-600'
                    : 'bg-gray-100 text-gray-500'
                }`}>
                  {e.event_type}
                </span>
                {e.duration_ms != null && e.duration_ms > 0 && (
                  <span className="text-xs text-gray-400">{fmtDuration(e.duration_ms)}</span>
                )}
              </div>
              {Object.keys(e.properties ?? {}).length > 0 && (
                <p className="text-xs text-gray-300 font-mono mt-0.5 truncate">
                  {JSON.stringify(e.properties)}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function SessionDetailPage() {
  const { id: appId, sessionId } = useParams<{ id: string; sessionId: string }>()
  const navigate = useNavigate()
  const { data: app } = useApp(appId!)
  const { data, isLoading } = useSessionDetail(appId!, sessionId!)

  if (isLoading) return <div className="p-8 text-gray-400">Yükleniyor…</div>
  if (!data) return <div className="p-8 text-gray-400">Session bulunamadı.</div>

  const { session, screenSummary, eventList } = data

  const duration = session.endedAt
    ? Math.round((new Date(session.endedAt).getTime() - new Date(session.startedAt).getTime()) / 1000)
    : null

  return (
    <div className="p-8 max-w-4xl">
      <button
        onClick={() => navigate(`/apps/${appId}/devices`)}
        className="text-sm text-indigo-600 hover:underline mb-6 inline-flex items-center gap-1"
      >
        ← {app?.name ?? 'App'} / Cihazlar
      </button>

      {/* Session Header */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 mb-6">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-lg font-bold text-gray-900 font-mono">{session.id.slice(0, 24)}…</h1>
            <div className="flex items-center gap-3 mt-2 flex-wrap">
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                session.platform === 'ios' ? 'bg-blue-50 text-blue-600' : 'bg-green-50 text-green-700'
              }`}>
                {session.platform}
              </span>
              <span className="text-xs text-gray-500">{session.model}</span>
              <span className="text-xs text-gray-400">{session.osVersion} · v{session.appVersion}</span>
            </div>
            <p className="text-xs text-gray-400 font-mono mt-1">{session.deviceId}</p>
          </div>
          <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${
            session.endedAt ? 'bg-gray-100 text-gray-500' : 'bg-green-50 text-green-600'
          }`}>
            {session.endedAt ? 'bitti' : 'aktif'}
          </span>
        </div>
        <div className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-3 gap-4 text-center">
          <div>
            <p className="text-xs text-gray-400">Başlangıç</p>
            <p className="text-sm font-medium text-gray-800 mt-0.5">
              {new Date(session.startedAt).toLocaleString('tr-TR')}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-400">Bitiş</p>
            <p className="text-sm font-medium text-gray-800 mt-0.5">
              {session.endedAt ? new Date(session.endedAt).toLocaleString('tr-TR') : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-400">Süre</p>
            <p className="text-sm font-medium text-gray-800 mt-0.5">
              {duration !== null ? `${duration}s` : 'Devam ediyor'}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-6">
        {screenSummary.length > 0 && <ScreenSummaryTable rows={screenSummary} />}
        {eventList.length > 0 ? (
          <EventTimeline events={eventList} />
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400 text-sm shadow-sm">
            Bu session'da henüz ekran eventi yok.
          </div>
        )}
      </div>
    </div>
  )
}
