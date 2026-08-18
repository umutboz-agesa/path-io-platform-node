import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useGclQueries, useGclQueryHits, useDeleteGclQueryHits, type GclQueryHit } from '../api/gclQueries'
import { CopyableId } from '../components/ui/CopyableId'

function fmtTs(ts: string) {
  return new Date(ts).toLocaleString('tr-TR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

function getField(data: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const parts = k.split('.')
    let v: unknown = data
    for (const p of parts) {
      if (v && typeof v === 'object') v = (v as Record<string, unknown>)[p]
      else { v = undefined; break }
    }
    if (v !== undefined && v !== null && v !== '') return String(v)
  }
  return ''
}

function SummaryBadges({ data }: { data: Record<string, unknown> }) {
  const fields: { label: string; keys: string[] }[] = [
    { label: 'category', keys: ['category'] },
    { label: 'event',    keys: ['data.event', 'event'] },
    { label: 'screen',   keys: ['data.screenName', 'screen'] },
    { label: 'content',  keys: ['data.payload.content', 'payload.content'] },
    { label: 'value',    keys: ['data.payload.value', 'payload.value'] },
    { label: 'severity', keys: ['severity'] },
  ]
  const pairs = fields.map((f) => ({ label: f.label, value: getField(data, ...f.keys) })).filter((p) => p.value)
  if (pairs.length === 0) return <span className="text-xs text-gray-300">—</span>
  return (
    <div className="flex flex-wrap gap-1">
      {pairs.map(({ label, value }) => (
        <span key={label} className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-purple-50 rounded text-xs">
          <span className="text-purple-400">{label}</span>
          <span className="text-purple-800 font-medium">{value}</span>
        </span>
      ))}
    </div>
  )
}

function HitDetailPanel({ hit, onClose }: { hit: GclQueryHit; onClose: () => void }) {
  const message = getField(hit.eventData, 'message')
  return (
    <div className="w-[420px] shrink-0 border-l border-gray-200 bg-white flex flex-col h-full">
      <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
        <p className="text-sm font-semibold text-gray-900">Log Detayı</p>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] font-medium text-gray-400 uppercase tracking-wide mb-0.5">Cihaz</p>
            <CopyableId id={hit.deviceId} truncate={36} />
          </div>
          <div className="text-right">
            <p className="text-[10px] font-medium text-gray-400 uppercase tracking-wide mb-0.5">Zaman</p>
            <p className="text-xs text-gray-600">{fmtTs(hit.ts)}</p>
          </div>
        </div>
        {message && (
          <div>
            <p className="text-[10px] font-medium text-gray-400 uppercase tracking-wide mb-1">Message</p>
            <p className="text-xs text-gray-700 bg-gray-50 px-2 py-1.5 rounded font-mono">{message}</p>
          </div>
        )}
        <div>
          <p className="text-[10px] font-medium text-gray-400 uppercase tracking-wide mb-2">jsonPayload</p>
          <pre className="text-xs text-gray-700 bg-gray-50 rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all leading-relaxed font-mono">
            {JSON.stringify(hit.eventData, null, 2)}
          </pre>
        </div>
      </div>
    </div>
  )
}

function HitRow({
  hit, isSelected, isChecked, onToggleCheck, onClick,
}: {
  hit: GclQueryHit
  isSelected: boolean
  isChecked: boolean
  onToggleCheck: (e: React.MouseEvent) => void
  onClick: () => void
}) {
  const message = getField(hit.eventData, 'message')
  return (
    <tr className={`transition-colors ${isSelected ? 'bg-purple-50' : isChecked ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>
      {/* Checkbox cell — clicking here only toggles check, not detail panel */}
      <td className="pl-4 pr-2 py-3 w-8" onClick={onToggleCheck}>
        <input
          type="checkbox"
          checked={isChecked}
          onChange={() => {}}
          className="w-4 h-4 rounded border-gray-300 accent-purple-600 cursor-pointer"
        />
      </td>
      {/* Rest of row opens detail panel */}
      <td className="px-2 py-3 whitespace-nowrap cursor-pointer" onClick={onClick}>
        <CopyableId id={hit.deviceId} truncate={14} />
      </td>
      <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap cursor-pointer" onClick={onClick}>
        {fmtTs(hit.ts)}
      </td>
      <td className="px-4 py-3 cursor-pointer" onClick={onClick}>
        {message
          ? <span className="text-xs text-gray-600 font-mono">{message}</span>
          : <SummaryBadges data={hit.eventData} />}
      </td>
    </tr>
  )
}

export function GclQueryHistoryPage() {
  const { id: appId, queryId } = useParams<{ id: string; queryId: string }>()
  const navigate = useNavigate()

  const { data: queries = [] } = useGclQueries(appId!)
  const { data: hits = [], isLoading, isFetching, refetch, dataUpdatedAt } = useGclQueryHits(appId!, queryId!, true)
  const deleteMutation = useDeleteGclQueryHits(appId!, queryId!)

  const [selectedHit, setSelectedHit] = useState<GclQueryHit | null>(null)
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set())

  const query = queries.find((q) => q.id === queryId)
  const lastUpdated = dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString('tr-TR') : null

  const allChecked = hits.length > 0 && checkedIds.size === hits.length
  const someChecked = checkedIds.size > 0 && checkedIds.size < hits.length

  function toggleAll() {
    if (allChecked) setCheckedIds(new Set())
    else setCheckedIds(new Set(hits.map((h) => h.id)))
  }

  function toggleOne(id: string, e: React.MouseEvent) {
    e.stopPropagation()
    setCheckedIds((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  async function handleDelete() {
    const count = checkedIds.size
    const label = count === hits.length ? 'tüm geçmiş' : `${count} kayıt`
    if (!confirm(`${label} silinsin mi? Bu işlem geri alınamaz.`)) return
    await deleteMutation.mutateAsync(checkedIds.size === hits.length ? undefined : [...checkedIds])
    setCheckedIds(new Set())
    if (selectedHit && checkedIds.has(selectedHit.id)) setSelectedHit(null)
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-8 pt-8 pb-4 shrink-0">
        <button
          onClick={() => navigate(`/apps/${appId}/integrations`)}
          className="text-sm text-indigo-600 hover:underline mb-4 inline-flex items-center gap-1"
        >
          ← Integrations
        </button>

        <div className="flex items-start justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-gray-900">Query History</h1>
            {query && (
              <>
                <p className="text-sm font-medium text-gray-700 mt-0.5">{query.name}</p>
                <code className="text-xs text-purple-700 bg-purple-50 px-2 py-0.5 rounded mt-1 inline-block max-w-2xl truncate">
                  {query.expression}
                </code>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0 ml-6">
            <div className="flex items-center gap-1.5 text-xs text-gray-400">
              <span className={`inline-block w-2 h-2 rounded-full ${isFetching ? 'bg-purple-400 animate-pulse' : 'bg-gray-300'}`} />
              {lastUpdated ? `${lastUpdated} itibarıyla` : 'Yükleniyor'}
              <span className="text-gray-300">· 3s'de bir güncellenir</span>
            </div>
            <button
              onClick={() => refetch()}
              disabled={isFetching}
              className="px-3 py-1.5 text-xs font-medium text-purple-600 border border-purple-200 rounded-lg hover:bg-purple-50 disabled:opacity-40"
            >
              {isFetching ? '↻ Yükleniyor' : '↻ Yenile'}
            </button>
          </div>
        </div>

        {/* Stats + bulk action bar */}
        <div className="flex items-center gap-4 mt-4">
          <span className="text-xs text-gray-500">
            <span className="font-medium text-gray-900">{hits.length}</span> eşleşme (son 100)
          </span>

          {checkedIds.size > 0 && (
            <>
              <span className="text-gray-300 text-xs">·</span>
              <span className="text-xs text-gray-600 font-medium">{checkedIds.size} seçili</span>
              <button
                onClick={handleDelete}
                disabled={deleteMutation.isPending}
                className="px-3 py-1 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 transition-colors"
              >
                {deleteMutation.isPending ? 'Siliniyor…' : `${checkedIds.size === hits.length ? 'Tümünü' : `${checkedIds.size} kaydı`} Sil`}
              </button>
              <button
                onClick={() => setCheckedIds(new Set())}
                className="text-xs text-gray-400 hover:text-gray-600"
              >
                Seçimi kaldır
              </button>
            </>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Hit list */}
        <div className="flex-1 overflow-y-auto px-8 pb-8">
          {isLoading ? (
            <div className="flex items-center justify-center h-40 text-gray-400 text-sm">Yükleniyor…</div>
          ) : hits.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-60 text-gray-400">
              <div className="text-5xl mb-4">📭</div>
              <p className="text-sm font-medium">Henüz eşleşme yok</p>
              <p className="text-xs mt-1 text-gray-300">GCL → Pub/Sub gecikmesi ~1-4 dk olabilir</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="pl-4 pr-2 py-3 w-8">
                      <input
                        type="checkbox"
                        checked={allChecked}
                        ref={(el) => { if (el) el.indeterminate = someChecked }}
                        onChange={toggleAll}
                        className="w-4 h-4 rounded border-gray-300 accent-purple-600 cursor-pointer"
                      />
                    </th>
                    <th className="text-left px-2 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide w-40">Cihaz ID</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide w-44">Zaman</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Log</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {hits.map((hit) => (
                    <HitRow
                      key={hit.id}
                      hit={hit}
                      isSelected={selectedHit?.id === hit.id}
                      isChecked={checkedIds.has(hit.id)}
                      onToggleCheck={(e) => toggleOne(hit.id, e)}
                      onClick={() => setSelectedHit(selectedHit?.id === hit.id ? null : hit)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Detail panel */}
        {selectedHit && (
          <HitDetailPanel hit={selectedHit} onClose={() => setSelectedHit(null)} />
        )}
      </div>
    </div>
  )
}
