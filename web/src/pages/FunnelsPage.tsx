import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useFunnels, useCreateFunnel, useUpdateFunnel, useDeleteFunnel, useToggleFunnel, useRestartFunnel } from '../api/funnels'
import { useSdkConfig } from '../api/apps'
import type { Funnel, CreateFunnelInput } from '../types/api'
import { FunnelBuilder } from '../components/funnels/FunnelBuilder'

export function FunnelsPage() {
  const { id: appId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { data: funnels = [], isLoading } = useFunnels(appId!)
  const { data: sdkConfig } = useSdkConfig(appId!)
  const createFunnel = useCreateFunnel(appId!)
  const deleteFunnel = useDeleteFunnel(appId!)

  const [builderOpen, setBuilderOpen] = useState(false)
  const [editingFunnel, setEditingFunnel] = useState<Funnel | null>(null)

  const screens = sdkConfig?.screens ?? []

  const handleSave = () => {
    // FunnelBuilder zaten create/update yaptı — sadece kapat
    setBuilderOpen(false)
    setEditingFunnel(null)
  }

  if (isLoading) return <div className="p-8 text-gray-400">Yükleniyor…</div>

  return (
    <div className="p-8 max-w-4xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Funnels</h1>
          <p className="text-sm text-gray-500 mt-1">Ekran akışlarını tanımla, tamamlanınca insight tetikle</p>
        </div>
        <button
          onClick={() => { setEditingFunnel(null); setBuilderOpen(true) }}
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
        >
          + Yeni Funnel
        </button>
      </div>

      {funnels.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-gray-300 p-12 text-center">
          <p className="text-4xl mb-3">🔀</p>
          <p className="text-gray-500 text-sm">Henüz funnel yok. Ekran akışı tanımlamak için yeni funnel oluştur.</p>
          <button
            onClick={() => { setEditingFunnel(null); setBuilderOpen(true) }}
            className="mt-4 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            İlk Funnel'ı Oluştur
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {funnels.map((funnel) => (
            <FunnelCard
              key={funnel.id}
              funnel={funnel}
              appId={appId!}
              onEdit={() => { setEditingFunnel(funnel); setBuilderOpen(true) }}
              onDelete={() => deleteFunnel.mutate(funnel.id)}
              onHistory={() => navigate(`/apps/${appId}/funnels/${funnel.id}/history`)}
            />
          ))}
        </div>
      )}

      {builderOpen && (
        <FunnelBuilder
          appId={appId!}
          screens={screens}
          funnel={editingFunnel}
          onSave={handleSave}
          onClose={() => { setBuilderOpen(false); setEditingFunnel(null) }}
        />
      )}
    </div>
  )
}

function FunnelCard({
  funnel,
  appId,
  onEdit,
  onDelete,
  onHistory,
}: {
  funnel: Funnel
  appId: string
  onEdit: () => void
  onDelete: () => void
  onHistory: () => void
}) {
  const toggle = useToggleFunnel(appId, funnel.id)
  const restart = useRestartFunnel(appId)
  const now = new Date()

  const dateStatus = (() => {
    if (funnel.startsAt && new Date(funnel.startsAt) > now) return 'not_started'
    if (funnel.expiresAt && new Date(funnel.expiresAt) < now) return 'expired'
    if (funnel.startsAt || funnel.expiresAt) return 'in_range'
    return 'no_date'
  })()

  const handleRestart = () => {
    if (!confirm(`"${funnel.name}" funnel'ı sıfırlanacak.\n\nTüm cihaz geçmişi, opt-out kayıtları ve delivery history silinecek. Tüm cihazlar yeniden insight görecek.\n\nDevam edilsin mi?`)) return
    restart.mutate(funnel.id)
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
      <div className="flex items-start gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="font-semibold text-gray-900">{funnel.name}</span>
            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${funnel.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
              {funnel.isActive ? 'Aktif' : 'Pasif'}
            </span>
            {dateStatus === 'not_started' && (
              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-600">
                Henüz başlamadı
              </span>
            )}
            {dateStatus === 'expired' && (
              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-600">
                Süresi doldu
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1 mt-2">
            {funnel.steps.map((step, i) => (
              <span key={i} className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-mono ${step.source === 'gcl' ? 'bg-purple-50 text-purple-700' : 'bg-indigo-50 text-indigo-700'}`}>
                {step.source === 'gcl' ? (
                  <>
                    <span className="opacity-60">☁️</span>
                    {i + 1}. {step.gcl?.queryName ?? step.gcl?.expression?.slice(0, 24) ?? 'GCL'}
                  </>
                ) : (
                  <>
                    {i + 1}. {step.screen}
                    {step.conditions?.eventType === 'dwell' && (
                      <span className="text-amber-600">⏳{(step.conditions.minDurationMs ?? 3000) / 1000}s dwell</span>
                    )}
                    {step.conditions?.eventType !== 'dwell' && step.conditions?.minDurationMs && (
                      <span className="text-indigo-400">⏱{step.conditions.minDurationMs / 1000}s</span>
                    )}
                  </>
                )}
              </span>
            ))}
          </div>

          <div className="flex flex-wrap gap-3 mt-2 text-xs text-gray-400">
            <span className={funnel.triggerMode === 'screen_visit' ? 'text-indigo-500 font-medium' : ''}>
              {funnel.triggerMode === 'screen_visit' ? '🔁 Her ziyarette' : '1️⃣ Session başına 1 kez'}
            </span>
            <span>⏳ Timeout: {Math.round(funnel.globalTimeoutMs / 60000)} dk</span>
            {funnel.targetFilter.platform && <span>📱 {funnel.targetFilter.platform.toUpperCase()}</span>}
            {funnel.targetFilter.appVersion && (
              <span>App: {funnel.targetFilter.appVersionOp ?? '≈'} {funnel.targetFilter.appVersion}</span>
            )}
            {funnel.targetFilter.osVersion && (
              <span>OS: {funnel.targetFilter.osVersionOp ?? '≈'} {funnel.targetFilter.osVersion}</span>
            )}
            {funnel.startsAt && (
              <span className={new Date(funnel.startsAt) > now ? 'text-blue-400' : 'text-gray-400'}>
                Başlangıç: {new Date(funnel.startsAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
            )}
            {funnel.expiresAt && (
              <span className={new Date(funnel.expiresAt) < now ? 'text-red-400' : 'text-amber-500'}>
                Bitiş: {new Date(funnel.expiresAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
          <button
            onClick={onHistory}
            className="px-3 py-1.5 text-xs bg-purple-50 text-purple-700 rounded-lg hover:bg-purple-100 font-medium"
          >
            History
          </button>
          <button
            onClick={handleRestart}
            disabled={restart.isPending}
            className="px-3 py-1.5 text-xs bg-orange-50 text-orange-700 rounded-lg hover:bg-orange-100 font-medium disabled:opacity-50"
            title="Tüm cihaz geçmişini sıfırla — tüm cihazlar yeniden görecek"
          >
            {restart.isPending ? '…' : 'Restart'}
          </button>
          <button
            onClick={() => toggle.mutate(!funnel.isActive)}
            className={`px-3 py-1.5 text-xs rounded-lg font-medium transition-colors ${funnel.isActive ? 'bg-yellow-50 text-yellow-700 hover:bg-yellow-100' : 'bg-green-50 text-green-700 hover:bg-green-100'}`}
          >
            {funnel.isActive ? 'Durdur' : 'Aktifleştir'}
          </button>
          <button onClick={onEdit} className="px-3 py-1.5 text-xs bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200">
            Düzenle
          </button>
          <button
            onClick={onDelete}
            className="px-3 py-1.5 text-xs bg-red-50 text-red-600 rounded-lg hover:bg-red-100"
          >
            Sil
          </button>
        </div>
      </div>

      {restart.isSuccess && (
        <p className="mt-2 text-xs text-green-600">Funnel sıfırlandı — tüm cihazlar yeniden görecek.</p>
      )}
      {restart.isError && (
        <p className="mt-2 text-xs text-red-600">Sıfırlama başarısız.</p>
      )}
    </div>
  )
}
