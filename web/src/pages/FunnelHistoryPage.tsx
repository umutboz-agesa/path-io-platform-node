import { useParams, useNavigate } from 'react-router-dom'
import { useFunnels, useFunnelDeviceSummary, useRestartFunnel } from '../api/funnels'
import { useInsights } from '../api/insights'
import type { DeviceSummary } from '../api/funnels'
import type { InsightAction } from '../types/api'
import { CopyableId } from '../components/ui/CopyableId'

const BASE_ACTION_LABELS: Record<string, { label: string; color: string }> = {
  auto_closed:       { label: 'Otomatik kapandı',  color: 'bg-gray-100 text-gray-600' },
  user_closed:       { label: 'Kullanıcı kapattı', color: 'bg-blue-50 text-blue-600' },
  permanent_dismiss: { label: 'Bir daha gösterme', color: 'bg-red-50 text-red-600' },
}

function resolveActionClickedLabel(insightAction?: InsightAction): { label: string; color: string } {
  if (!insightAction) return { label: 'Aksiyona Tıkladı', color: 'bg-green-50 text-green-700' }
  switch (insightAction.type) {
    case 'redirect':  return { label: 'Sayfaya Gitti',   color: 'bg-green-50 text-green-700' }
    case 'return_to': return { label: 'İşleme Döndü',    color: 'bg-green-50 text-green-700' }
    case 'url':
    case 'deeplink':  return { label: 'Linke Gitti',     color: 'bg-green-50 text-green-700' }
    case 'set_value':
      return (insightAction.suggested_value ?? '') !== ''
        ? { label: 'Öneri Uyguladı', color: 'bg-indigo-50 text-indigo-700' }
        : { label: 'Değer Girdi',    color: 'bg-indigo-50 text-indigo-700' }
    default: return { label: 'Aksiyona Tıkladı', color: 'bg-green-50 text-green-700' }
  }
}

function LastActionBadge({ action, insightAction }: { action: string | null; insightAction?: InsightAction }) {
  if (!action) return <span className="text-xs text-gray-300">—</span>
  const meta = action === 'action_clicked'
    ? resolveActionClickedLabel(insightAction)
    : (BASE_ACTION_LABELS[action] ?? { label: action, color: 'bg-gray-100 text-gray-600' })
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${meta.color}`}>
      {meta.label}
    </span>
  )
}

export function FunnelHistoryPage() {
  const { id: appId, funnelId } = useParams<{ id: string; funnelId: string }>()
  const navigate = useNavigate()
  const { data: funnels = [] } = useFunnels(appId!)
  const { data: insights = [] } = useInsights(appId!)
  const restart = useRestartFunnel(appId!)
  const insightAction = (insights.find((i) => i.funnelId === funnelId)?.action) as InsightAction | undefined

  const { data: devices = [], isLoading, isFetching, dataUpdatedAt } = useFunnelDeviceSummary(appId!, funnelId!)

  const funnel = funnels.find((f) => f.id === funnelId)
  const lastUpdated = dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString('tr-TR') : null

  const totalDelivered = devices.reduce((s, d) => s + d.delivered, 0)
  const totalFailed    = devices.reduce((s, d) => s + d.failed, 0)
  const totalActions   = devices.reduce((s, d) => s + d.actionCount, 0)

  const handleRestart = () => {
    if (!confirm(`"${funnel?.name ?? 'Funnel'}" tüm geçmişi silinecek. Tüm cihazlar yeniden insight görecek. Devam edilsin mi?`)) return
    restart.mutate(funnelId!)
  }

  return (
    <div className="p-8 max-w-5xl">
      <button
        onClick={() => navigate(`/apps/${appId}/funnels`)}
        className="text-sm text-indigo-600 hover:underline mb-6 inline-flex items-center gap-1"
      >
        ← Funnels
      </button>

      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Funnel History</h1>
          {funnel && <p className="text-sm text-gray-500 mt-0.5">{funnel.name}</p>}
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-gray-400">
            <span className={`inline-block w-2 h-2 rounded-full ${isFetching ? 'bg-green-400 animate-pulse' : 'bg-gray-300'}`} />
            {lastUpdated ? `${lastUpdated} itibarıyla` : 'Yükleniyor'}
            <span className="text-gray-300">· 5s'de bir güncellenir</span>
          </div>
          <button
            onClick={handleRestart}
            disabled={restart.isPending}
            className="px-4 py-2 text-sm font-medium bg-orange-600 text-white rounded-lg hover:bg-orange-700 disabled:opacity-50"
          >
            {restart.isPending ? 'Sıfırlanıyor…' : 'Restart'}
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <StatCard label="Cihaz sayısı"  value={devices.length} color="text-gray-900" />
        <StatCard label="Toplam gönderim" value={totalDelivered} color="text-green-600" />
        <StatCard label="Başarısız"     value={totalFailed}    color="text-red-500" />
        <StatCard label="Aksiyon alan"  value={totalActions}   color="text-indigo-600" />
      </div>

      {/* Device list */}
      {isLoading ? (
        <div className="text-gray-400 text-sm py-12 text-center">Yükleniyor…</div>
      ) : devices.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <p className="text-gray-400 text-sm">Bu funnel için henüz delivery kaydı yok.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Cihaz ID</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Son Hareket</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Gönderildi</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Başarısız</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Tıklama</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Kapanma</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {devices.map((device) => (
                <DeviceRow
                  key={device.deviceId}
                  device={device}
                  insightAction={insightAction}
                  onClick={() => navigate(`/apps/${appId}/funnels/${funnelId}/history/${device.deviceId}`)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {restart.isSuccess && (
        <p className="mt-4 text-sm text-green-600">Funnel sıfırlandı. Yeni delivery'ler birikmeye başlayacak.</p>
      )}
    </div>
  )
}

function DeviceRow({ device, onClick, insightAction }: { device: DeviceSummary; onClick: () => void; insightAction?: InsightAction }) {
  return (
    <tr
      className="hover:bg-indigo-50 transition-colors cursor-pointer"
      onClick={onClick}
    >
      <td className="px-4 py-3">
        <CopyableId id={device.deviceId} truncate={14} />
      </td>
      <td className="px-4 py-3 text-xs text-gray-500">
        {new Date(device.lastDeliveredAt).toLocaleString('tr-TR', {
          day: '2-digit', month: '2-digit', year: 'numeric',
          hour: '2-digit', minute: '2-digit', second: '2-digit',
        })}
      </td>
      <td className="px-4 py-3 text-right">
        <span className="text-xs font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded-full">
          {device.delivered}
        </span>
      </td>
      <td className="px-4 py-3 text-right">
        {device.failed > 0 ? (
          <span className="text-xs font-semibold text-red-600 bg-red-50 px-2 py-0.5 rounded-full">
            {device.failed}
          </span>
        ) : (
          <span className="text-xs text-gray-300">—</span>
        )}
      </td>
      <td className="px-4 py-3 text-right">
        {device.clickCount > 0 ? (
          <div>
            <span className="text-xs font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded-full">
              {device.clickCount}
            </span>
            {device.lastActionClickedAt && (
              <p className="text-xs text-gray-400 mt-0.5">
                {new Date(device.lastActionClickedAt).toLocaleString('tr-TR', {
                  hour: '2-digit', minute: '2-digit', second: '2-digit',
                })}
              </p>
            )}
          </div>
        ) : (
          <span className="text-xs text-gray-300">—</span>
        )}
      </td>
      <td className="px-4 py-3">
        <LastActionBadge action={device.lastUserAction} insightAction={insightAction} />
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
