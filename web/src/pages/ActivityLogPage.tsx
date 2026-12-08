import { useState, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useApp } from '../api/apps'
import { useActivityLog } from '../api/devices'
import type { ActivityLogEntry } from '../types/api'
import { CopyableId } from '../components/ui/CopyableId'

function fmtDuration(ms: number | null): string {
  if (ms == null || ms === 0) return '—'
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`
}

function fmtTime(iso: string) {
  return new Date(iso).toLocaleString('tr-TR', {
    month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

function PlatformBadge({ platform }: { platform: string }) {
  return (
    <span className={`px-1.5 py-0.5 rounded font-medium ${
      platform === 'ios' ? 'bg-blue-50 text-blue-600' : 'bg-green-50 text-green-700'
    }`}>
      {platform || '—'}
    </span>
  )
}

function EventBadge({ type }: { type: string }) {
  const cls = type === 'appeared'
    ? 'bg-emerald-50 text-emerald-600'
    : type === 'disappeared'
    ? 'bg-orange-50 text-orange-600'
    : 'bg-gray-100 text-gray-500'
  return <span className={`px-1.5 py-0.5 rounded font-medium ${cls}`}>{type}</span>
}

type SortKey = 'time' | 'screen_name' | 'event_type' | 'duration_ms' | 'platform' | 'app_version' | 'os_version'
type SortDir = 'asc' | 'desc'

interface ColHeader {
  key: SortKey | null
  label: string
  align?: 'right'
}

const COLUMNS: ColHeader[] = [
  { key: 'time',        label: 'Zaman' },
  { key: 'screen_name', label: 'Ekran' },
  { key: 'event_type',  label: 'Event' },
  { key: 'duration_ms', label: 'Süre', align: 'right' },
  { key: 'platform',    label: 'Platform' },
  // Model ve OS tek kolonda: ikisi ayrı ayrı dar ve okunmuyordu, birleşince
  // "hangi cihaz" sorusu tek bakışta cevaplanıyor.
  { key: null,          label: 'Cihaz' },
  { key: 'app_version', label: 'App Ver.' },
  { key: null,          label: 'AnalyticId' },
  { key: null,          label: 'Device ID' },
]

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active) return <span className="ml-1 text-gray-300">↕</span>
  return <span className="ml-1">{dir === 'asc' ? '↑' : '↓'}</span>
}

interface TableProps {
  rows: ActivityLogEntry[]
  onSelectDevice?: (id: string) => void
}

function ActivityTable({ rows, onSelectDevice }: TableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('time')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [search, setSearch] = useState('')
  const [filterPlatform, setFilterPlatform] = useState('')
  const [filterEvent, setFilterEvent] = useState('')

  const platforms = useMemo(() => [...new Set(rows.map(r => r.platform).filter(Boolean))], [rows])
  const events    = useMemo(() => [...new Set(rows.map(r => r.event_type).filter(Boolean))], [rows])

  const processed = useMemo(() => {
    let data = [...rows]

    if (search)         data = data.filter(r => r.screen_name?.toLowerCase().includes(search.toLowerCase()) || r.device_id?.toLowerCase().includes(search.toLowerCase()))
    if (filterPlatform) data = data.filter(r => r.platform === filterPlatform)
    if (filterEvent)    data = data.filter(r => r.event_type === filterEvent)

    data.sort((a, b) => {
      let av: string | number = a[sortKey] ?? ''
      let bv: string | number = b[sortKey] ?? ''
      if (sortKey === 'duration_ms') { av = Number(av); bv = Number(bv) }
      if (av < bv) return sortDir === 'asc' ? -1 : 1
      if (av > bv) return sortDir === 'asc' ? 1 : -1
      return 0
    })

    return data
  }, [rows, search, filterPlatform, filterEvent, sortKey, sortDir])

  const handleSort = (key: SortKey | null) => {
    if (!key) return
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortKey(key); setSortDir('desc') }
  }

  return (
    <div className="space-y-3">
      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Ekran adı veya Device ID ara…"
          className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-gray-700 placeholder-gray-400 focus:outline-none focus:border-indigo-400 w-64"
        />
        <select
          value={filterPlatform}
          onChange={e => setFilterPlatform(e.target.value)}
          className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-gray-700 focus:outline-none focus:border-indigo-400"
        >
          <option value="">Tüm platformlar</option>
          {platforms.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        <select
          value={filterEvent}
          onChange={e => setFilterEvent(e.target.value)}
          className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-gray-700 focus:outline-none focus:border-indigo-400"
        >
          <option value="">Tüm eventler</option>
          {events.map(e => <option key={e} value={e}>{e}</option>)}
        </select>
        {(search || filterPlatform || filterEvent) && (
          <button
            onClick={() => { setSearch(''); setFilterPlatform(''); setFilterEvent('') }}
            className="text-xs text-gray-400 hover:text-gray-600"
          >
            Temizle ×
          </button>
        )}
        <span className="ml-auto text-xs text-gray-400">{processed.length} kayıt</span>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-gray-500 uppercase tracking-wide border-b border-gray-200">
              <tr>
                {COLUMNS.map(col => (
                  <th
                    key={col.label}
                    onClick={() => handleSort(col.key)}
                    className={`px-4 py-3 whitespace-nowrap select-none ${col.align === 'right' ? 'text-right' : 'text-left'} ${col.key ? 'cursor-pointer hover:text-gray-700' : ''}`}
                  >
                    {col.label}
                    {col.key && <SortIcon active={sortKey === col.key} dir={sortDir} />}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {processed.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS.length} className="px-4 py-8 text-center text-gray-400">
                    Eşleşen kayıt yok.
                  </td>
                </tr>
              ) : processed.map((row, i) => (
                <tr
                  key={i}
                  onClick={() => onSelectDevice?.(row.device_id)}
                  className={`hover:bg-gray-50 transition-colors ${onSelectDevice ? 'cursor-pointer' : ''}`}
                >
                  <td className="px-4 py-2.5 text-gray-500 whitespace-nowrap font-mono">{fmtTime(row.time)}</td>
                  <td className="px-4 py-2.5 font-mono font-medium text-gray-800 max-w-[180px] truncate">{row.screen_name}</td>
                  <td className="px-4 py-2.5"><EventBadge type={row.event_type} /></td>
                  <td className="px-4 py-2.5 text-right text-gray-500 whitespace-nowrap">{fmtDuration(row.duration_ms)}</td>
                  <td className="px-4 py-2.5"><PlatformBadge platform={row.platform} /></td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {row.model || row.os_version ? (
                      <>
                        <span className="text-gray-700">{row.model || '—'}</span>
                        {row.os_version && <span className="text-gray-400"> · {row.os_version}</span>}
                      </>
                    ) : <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-4 py-2.5 text-gray-500 whitespace-nowrap">{row.app_version || '—'}</td>
                  <td className="px-4 py-2.5">
                    {row.analytics_user_id
                      ? <CopyableId id={row.analytics_user_id} truncate={14} />
                      : <span className="text-gray-300" title="Kullanıcı giriş yapmamış ya da SDK bu kimliği bildirmiyor">—</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    {row.device_id ? <CopyableId id={row.device_id} truncate={14} /> : <span className="text-gray-300">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function ActivityLogPage() {
  const { id: appId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { data: app } = useApp(appId!)
  const [selectedDevice, setSelectedDevice] = useState<string | null>(null)

  const { data: listData, isLoading: listLoading } = useActivityLog(appId!)
  const { data: deviceData, isLoading: deviceLoading } = useActivityLog(appId!, {
    deviceId: selectedDevice ?? undefined,
    limit: 100,
  })

  const listRows   = listData?.data ?? []
  const deviceRows = deviceData?.data ?? []

  return (
    <div className="p-8 max-w-7xl">
      <button
        onClick={() => navigate(`/apps/${appId}`)}
        className="text-sm text-indigo-600 hover:underline mb-6 inline-flex items-center gap-1"
      >
        ← {app?.name ?? 'App'}
      </button>

      {selectedDevice ? (
        <>
          <div className="flex items-center gap-4 mb-6">
            <button
              onClick={() => setSelectedDevice(null)}
              className="text-sm text-gray-500 hover:text-gray-800 transition-colors flex items-center gap-1"
            >
              ← Tüm cihazlar
            </button>
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Cihaz Detayı</h1>
              <p className="font-mono text-xs text-gray-400 mt-0.5">{selectedDevice}</p>
            </div>
          </div>
          {deviceLoading ? (
            <div className="text-gray-400 text-sm">Yükleniyor…</div>
          ) : (
            <ActivityTable rows={deviceRows} />
          )}
        </>
      ) : (
        <>
          <div className="mb-6">
            <h1 className="text-2xl font-bold text-gray-900">Activity Log</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {listRows.length} cihaz · Satıra tıkla → son 100 event
            </p>
          </div>
          {listLoading ? (
            <div className="text-gray-400 text-sm">Yükleniyor…</div>
          ) : listRows.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400 text-sm shadow-sm">
              Henüz aktivite yok.
            </div>
          ) : (
            <ActivityTable rows={listRows} onSelectDevice={setSelectedDevice} />
          )}
        </>
      )}
    </div>
  )
}
