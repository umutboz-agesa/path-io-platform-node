import { useParams, useNavigate } from 'react-router-dom'
import { useFunnels, useFunnelHistory } from '../api/funnels'
import { useInsights } from '../api/insights'
import type { InsightDelivery, InsightAction } from '../types/api'
import { CopyableId } from '../components/ui/CopyableId'

const BASE_ACTION_LABELS: Record<string, { label: string; color: string }> = {
  auto_closed:       { label: 'Otomatik kapandı',  color: 'bg-gray-100 text-gray-600' },
  user_closed:       { label: 'Kullanıcı kapattı', color: 'bg-blue-50 text-blue-600' },
  permanent_dismiss: { label: 'Bir daha gösterme', color: 'bg-red-50 text-red-600' },
}

function resolveActionLabel(
  userAction: InsightDelivery['userAction'],
  insightAction?: InsightAction,
): { label: string; color: string } {
  if (!userAction) return { label: '—', color: '' }

  if (userAction === 'action_clicked' && insightAction) {
    switch (insightAction.type) {
      case 'redirect':  return { label: 'Sayfaya Gitti',    color: 'bg-green-50 text-green-700' }
      case 'return_to': return { label: 'İşleme Döndü',     color: 'bg-green-50 text-green-700' }
      case 'url':
      case 'deeplink':  return { label: 'Linke Gitti',      color: 'bg-green-50 text-green-700' }
      case 'set_value':
        return (insightAction.suggested_value ?? '') !== ''
          ? { label: 'Öneri Uyguladı',  color: 'bg-indigo-50 text-indigo-700' }
          : { label: 'Değer Girdi',     color: 'bg-indigo-50 text-indigo-700' }
    }
  }

  return BASE_ACTION_LABELS[userAction] ?? { label: 'Aksiyona Tıkladı', color: 'bg-green-50 text-green-700' }
}

function ActionBadge({
  action,
  insightAction,
}: {
  action: InsightDelivery['userAction']
  insightAction?: InsightAction
}) {
  if (!action) return <span className="text-xs text-gray-300">—</span>
  const { label, color } = resolveActionLabel(action, insightAction)
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${color}`}>
      {label}
    </span>
  )
}

export function FunnelDeviceHistoryPage() {
  const { id: appId, funnelId, deviceId } = useParams<{ id: string; funnelId: string; deviceId: string }>()
  const navigate = useNavigate()
  const { data: funnels = [] } = useFunnels(appId!)
  const { data: insights = [] } = useInsights(appId!)

  const { data, isLoading, isFetching, dataUpdatedAt } = useFunnelHistory(appId!, funnelId!, {
    limit: 200,
    offset: 0,
    deviceId,
  })

  const history = data?.data ?? []
  const meta    = data?.meta ?? { total: 0, limit: 200, offset: 0 }
  const funnel  = funnels.find((f) => f.id === funnelId)
  const insight = insights.find((i) => i.funnelId === funnelId)
  const insightAction = insight?.action as InsightAction | undefined
  const lastUpdated = dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString('tr-TR') : null

  const delivered   = history.filter((d) => d.status === 'delivered').length
  const failed      = history.filter((d) => d.status === 'failed').length
  const actionCount = history.filter((d) => d.userAction).length

  return (
    <div className="p-8 max-w-5xl">
      <button
        onClick={() => navigate(`/apps/${appId}/funnels/${funnelId}/history`)}
        className="text-sm text-indigo-600 hover:underline mb-6 inline-flex items-center gap-1"
      >
        ← Funnel History
      </button>

      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Cihaz Detayı</h1>
          {funnel && <p className="text-sm text-gray-500 mt-0.5">{funnel.name}</p>}
          {deviceId && (
            <div className="mt-1">
              <CopyableId id={deviceId} truncate={24} className="bg-gray-100 text-sm" />
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-xs text-gray-400">
          <span className={`inline-block w-2 h-2 rounded-full ${isFetching ? 'bg-green-400 animate-pulse' : 'bg-gray-300'}`} />
          {lastUpdated ? `${lastUpdated} itibarıyla` : 'Yükleniyor'}
          <span className="text-gray-300">· 5s'de bir güncellenir</span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <StatCard label="Toplam kayıt"  value={meta.total}   color="text-gray-900" />
        <StatCard label="Gönderildi"    value={delivered}    color="text-green-600" />
        <StatCard label="Başarısız"     value={failed}       color="text-red-500" />
        <StatCard label="Aksiyon verdi" value={actionCount}  color="text-indigo-600" />
      </div>

      {isLoading ? (
        <div className="text-gray-400 text-sm py-12 text-center">Yükleniyor…</div>
      ) : history.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <p className="text-gray-400 text-sm">Bu cihaz için delivery kaydı bulunamadı.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">#</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Durum</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Kullanıcı Aksiyonu</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Gönderim Zamanı</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Etkileşim Zamanı</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {history.map((delivery, idx) => (
                <DeliveryRow
                  key={delivery.id}
                  delivery={delivery}
                  index={meta.total - idx}
                  insightAction={insightAction}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function DeliveryRow({
  delivery,
  index,
  insightAction,
}: {
  delivery: InsightDelivery
  index: number
  insightAction?: InsightAction
}) {
  return (
    <tr className="hover:bg-gray-50 transition-colors">
      <td className="px-4 py-3 text-xs text-gray-400">{index}</td>
      <td className="px-4 py-3">
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
          delivery.status === 'delivered' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'
        }`}>
          {delivery.status === 'delivered' ? 'Gönderildi' : 'Başarısız'}
        </span>
      </td>
      <td className="px-4 py-3">
        <ActionBadge action={delivery.userAction} insightAction={insightAction} />
      </td>
      <td className="px-4 py-3 text-xs text-gray-500">
        {new Date(delivery.deliveredAt).toLocaleString('tr-TR', {
          day: '2-digit', month: '2-digit', year: 'numeric',
          hour: '2-digit', minute: '2-digit', second: '2-digit',
        })}
      </td>
      <td className="px-4 py-3 text-xs text-gray-500">
        {delivery.interactedAt
          ? new Date(delivery.interactedAt).toLocaleString('tr-TR', {
              day: '2-digit', month: '2-digit', year: 'numeric',
              hour: '2-digit', minute: '2-digit', second: '2-digit',
            })
          : <span className="text-gray-300">—</span>
        }
      </td>
    </tr>
  )
}

function StatCard({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
      <p className="text-xs text-gray-500 mb-1">{label}</p>
      <p className={`text-2xl font-bold ${color}`}>{value}</p>
    </div>
  )
}
