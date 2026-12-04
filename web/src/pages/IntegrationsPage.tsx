import { useState, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  useIntegrations,
  useCreateIntegration,
  useUpdateIntegration,
  useDeleteIntegration,
  useTestIntegration,
  type Integration,
  type GclCredentials,
  type GclConfig,
} from '../api/integrations'
import {
  useGclQueries,
  useCreateGclQuery,
  useUpdateGclQuery,
  useDeleteGclQuery,
  type GclQuery,
} from '../api/gclQueries'

// ── Status badge ──────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: Integration['status'] | 'not_configured' }) {
  const map = {
    not_configured: 'bg-gray-100 text-gray-500',
    pending:        'bg-yellow-100 text-yellow-700',
    connected:      'bg-green-100 text-green-700',
    error:          'bg-red-100 text-red-700',
  }
  const label = {
    not_configured: 'Not Configured',
    pending:        'Pending',
    connected:      'Connected',
    error:          'Error',
  }
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${map[status]}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${status === 'connected' ? 'bg-green-500' : status === 'error' ? 'bg-red-500' : 'bg-gray-400'}`} />
      {label[status]}
    </span>
  )
}

// ── GCL Connection Modal ──────────────────────────────────────────────────────

function GclModal({ appId, integration, onClose }: { appId: string; integration: Integration | null; onClose: () => void }) {
  const [projectId, setProjectId]           = useState(integration?.config.projectId ?? '')
  const [subscriptionName, setSubscription] = useState(integration?.config.subscriptionName ?? '')
  const [logFilter, setLogFilter]           = useState(integration?.config.logFilter ?? '')
  const [credentials, setCredentials]       = useState<GclCredentials | null>(null)
  const [fileName, setFileName]             = useState<string | null>(null)
  const [fileError, setFileError]           = useState<string | null>(null)
  const [isActive, setIsActive]             = useState(integration?.isActive ?? false)
  const [testResult, setTestResult]         = useState<{ ok: boolean; message: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const createMutation = useCreateIntegration(appId)
  const updateMutation = useUpdateIntegration(appId, integration?.id ?? '')
  const testMutation   = useTestIntegration(appId, integration?.id ?? '')
  const deleteMutation = useDeleteIntegration(appId)

  function handleFile(file: File) {
    setFileError(null)
    setFileName(file.name)
    const reader = new FileReader()
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target?.result as string)
        if (parsed.type !== 'service_account') { setFileError('type="service_account" olmalı'); setCredentials(null); return }
        setCredentials(parsed as GclCredentials)
      } catch { setFileError('Geçersiz JSON'); setCredentials(null) }
    }
    reader.readAsText(file)
  }

  async function handleSave() {
    const config: GclConfig = { projectId, subscriptionName, logFilter: logFilter || undefined }
    if (integration) {
      const payload: Parameters<typeof updateMutation.mutateAsync>[0] = { config, isActive }
      if (credentials) payload.credentials = credentials
      await updateMutation.mutateAsync(payload)
    } else {
      if (!credentials) { setFileError('Service account JSON gerekli'); return }
      await createMutation.mutateAsync({ type: 'gcl', config, credentials, isActive })
    }
    onClose()
  }

  const isSaving = createMutation.isPending || updateMutation.isPending

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center gap-3 px-6 py-5 border-b border-gray-100">
          <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center text-xl">☁️</div>
          <div className="flex-1">
            <h2 className="text-base font-semibold text-gray-900">Google Cloud Logging</h2>
            <p className="text-xs text-gray-500 mt-0.5">Pub/Sub bağlantı ayarları</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl">×</button>
        </div>

        <div className="px-6 py-5 space-y-4">
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Project ID <span className="text-red-500">*</span></label>
              <input value={projectId} onChange={(e) => setProjectId(e.target.value)} placeholder="agesa-mobil-log"
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Subscription Name <span className="text-red-500">*</span></label>
              <input value={subscriptionName} onChange={(e) => setSubscription(e.target.value)} placeholder="gcl-appinsight-events-sub"
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Log Filter <span className="text-gray-400 font-normal">(opsiyonel)</span></label>
              <input value={logFilter} onChange={(e) => setLogFilter(e.target.value)} placeholder='severity=(ERROR OR INFO)'
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>
          </div>

          {integration?.credentials.client_email && !credentials && (
            <div className="flex items-center gap-2 px-3 py-2 bg-green-50 border border-green-200 rounded-lg">
              <span className="text-green-600 text-sm">✓</span>
              <span className="text-sm text-green-700 font-mono truncate">{integration.credentials.client_email}</span>
            </div>
          )}

          <div className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-colors ${fileError ? 'border-red-300 bg-red-50' : credentials ? 'border-green-300 bg-green-50' : 'border-gray-200 hover:border-indigo-300 hover:bg-indigo-50'}`}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f) }}
            onDragOver={(e) => e.preventDefault()}
            onClick={() => fileRef.current?.click()}>
            <input ref={fileRef} type="file" accept=".json,application/json" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f) }} />
            {credentials ? (
              <div className="space-y-1">
                <div className="text-2xl">✅</div>
                <p className="text-sm font-medium text-green-700">{fileName}</p>
                <p className="text-xs text-green-600 font-mono">{credentials.client_email}</p>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="text-2xl">📎</div>
                <p className="text-sm font-medium text-gray-600">{integration ? 'Yeni service account yükle' : 'service-account.json yükle'}</p>
                <p className="text-xs text-gray-400">Sürükle & bırak veya tıkla</p>
              </div>
            )}
          </div>
          {fileError && <p className="text-xs text-red-600">{fileError}</p>}

          <div className="flex items-center justify-between py-3 px-4 bg-gray-50 rounded-xl">
            <div>
              <p className="text-sm font-medium text-gray-700">Entegrasyonu Aktifleştir</p>
              <p className="text-xs text-gray-500 mt-0.5">Kaydet sonrası gclBridge başlatılır</p>
            </div>
            <button onClick={() => setIsActive(!isActive)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${isActive ? 'bg-indigo-600' : 'bg-gray-200'}`}>
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${isActive ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </div>

          {testResult && (
            <div className={`px-4 py-3 rounded-xl text-sm ${testResult.ok ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
              {testResult.ok ? '✓ ' : '✗ '}{testResult.message}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-gray-100 flex items-center gap-3">
          {integration && (
            <button onClick={async () => { const r = await testMutation.mutateAsync(); setTestResult({ ok: r.ok, message: r.message ?? r.error ?? '' }) }}
              disabled={testMutation.isPending}
              className="px-4 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50 rounded-lg disabled:opacity-50">
              {testMutation.isPending ? 'Test ediliyor…' : 'Bağlantıyı Test Et'}
            </button>
          )}
          <div className="flex-1" />
          {integration && (
            <button onClick={async () => { if (!confirm('Silinsin mi?')) return; await deleteMutation.mutateAsync(integration.id); onClose() }}
              className="px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 rounded-lg">Sil</button>
          )}
          <button onClick={onClose} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">İptal</button>
          <button onClick={handleSave} disabled={isSaving || !projectId || !subscriptionName || (!integration && !credentials)}
            className="px-5 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50">
            {isSaving ? 'Kaydediliyor…' : 'Kaydet'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── GCL Query Modal (add / edit) ──────────────────────────────────────────────

function GclQueryModal({ appId, query, onClose }: { appId: string; query: GclQuery | null; onClose: () => void }) {
  const [name, setName]         = useState(query?.name ?? '')
  const [desc, setDesc]         = useState(query?.description ?? '')
  const [expr, setExpr]         = useState(query?.expression ?? '')
  const [isActive, setIsActive] = useState(query?.isActive ?? true)

  const createMutation = useCreateGclQuery(appId)
  const updateMutation = useUpdateGclQuery(appId, query?.id ?? '')
  const isSaving = createMutation.isPending || updateMutation.isPending

  async function handleSave() {
    if (!name.trim() || !expr.trim()) return
    if (query) {
      await updateMutation.mutateAsync({ name, description: desc || undefined, expression: expr, isActive })
    } else {
      await createMutation.mutateAsync({ name, description: desc || undefined, expression: expr, isActive })
    }
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100">
          <h2 className="text-base font-semibold text-gray-900">{query ? 'Query Düzenle' : 'Yeni GCL Query'}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl">×</button>
        </div>

        <div className="px-6 py-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">İsim <span className="text-red-500">*</span></label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ör: BES Düşük Katkı Payı"
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400" />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Açıklama</label>
            <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Kısa açıklama (opsiyonel)"
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400" />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-gray-700">Expression <span className="text-red-500">*</span></label>
              <span className="text-xs text-gray-400">AND / OR · = != &gt; &gt;= &lt; &lt;=</span>
            </div>
            <textarea rows={4} value={expr} onChange={(e) => setExpr(e.target.value)} spellCheck={false}
              placeholder={'payload.content = "katki_payi_tutari"\nAND payload.value < 2000'}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-mono resize-none focus:outline-none focus:ring-2 focus:ring-purple-400" />
            <div className="mt-1.5 text-xs text-gray-400 bg-gray-50 rounded px-2 py-1.5 font-mono space-y-0.5">
              <div>category = <span className="text-purple-600">'BES'</span></div>
              <div>source.platform = <span className="text-purple-600">'android'</span></div>
              <div>data.payload.content = <span className="text-purple-600">'katki_payi_tutari'</span></div>
              <div>data.payload.value &lt; <span className="text-purple-600">2000</span></div>
            </div>
            <p className="text-xs text-gray-400 mt-1">jsonPayload içindeki <span className="font-medium">her alan</span> dot-notation ile kullanılabilir</p>
            <div className="mt-1">{/* spacer */}
            </div>
          </div>

          <div className="flex items-center justify-between py-3 px-4 bg-gray-50 rounded-xl">
            <p className="text-sm font-medium text-gray-700">Aktif</p>
            <button onClick={() => setIsActive(!isActive)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${isActive ? 'bg-purple-600' : 'bg-gray-200'}`}>
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${isActive ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">İptal</button>
          <button onClick={handleSave} disabled={isSaving || !name.trim() || !expr.trim()}
            className="px-5 py-2 text-sm font-medium text-white bg-purple-600 hover:bg-purple-700 rounded-lg disabled:opacity-50">
            {isSaving ? 'Kaydediliyor…' : query ? 'Güncelle' : 'Oluştur'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── GCL Queries Panel ─────────────────────────────────────────────────────────

function GclQueriesPanel({ appId }: { appId: string }) {
  const navigate = useNavigate()
  const { data: queries = [], isLoading } = useGclQueries(appId)
  const deleteMutation = useDeleteGclQuery(appId)

  const [editQuery, setEditQuery] = useState<GclQuery | 'new' | null>(null)

  return (
    <div className="mt-10">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-bold text-gray-900">GCL Query Kütüphanesi</h2>
          <p className="text-xs text-gray-500 mt-0.5">İsimli query'ler tanımla — funnel adımlarında seç, history'den izle</p>
        </div>
        <button onClick={() => setEditQuery('new')}
          className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white text-sm font-medium rounded-xl hover:bg-purple-700">
          + Query Ekle
        </button>
      </div>

      {isLoading ? (
        <div className="text-sm text-gray-400 py-8 text-center">Yükleniyor…</div>
      ) : queries.length === 0 ? (
        <div className="border-2 border-dashed border-gray-200 rounded-2xl py-12 text-center">
          <div className="text-4xl mb-3">🔍</div>
          <p className="text-sm font-medium text-gray-600">Henüz query yok</p>
          <p className="text-xs text-gray-400 mt-1">GCL event'lerini filtrelemek için isimli query oluştur</p>
        </div>
      ) : (
        <div className="space-y-3">
          {queries.map((q) => (
            <div key={q.id} className="bg-white border border-gray-200 rounded-2xl px-5 py-4 flex items-center gap-4 hover:shadow-sm transition-shadow">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${q.isActive ? 'bg-green-500' : 'bg-gray-300'}`} />
                  <span className="font-medium text-gray-900 text-sm">{q.name}</span>
                  {q.description && <span className="text-xs text-gray-400 truncate">— {q.description}</span>}
                </div>
                <code className="text-xs text-purple-700 bg-purple-50 px-2 py-0.5 rounded block truncate">{q.expression}</code>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => navigate(`/apps/${appId}/gcl-queries/${q.id}/history`)}
                  className="px-3 py-1.5 text-xs font-medium text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50"
                >
                  History
                </button>
                <button onClick={() => setEditQuery(q)}
                  className="px-3 py-1.5 text-xs font-medium text-indigo-600 border border-indigo-200 rounded-lg hover:bg-indigo-50">
                  Düzenle
                </button>
                <button onClick={async () => { if (!confirm(`"${q.name}" silinsin mi?`)) return; await deleteMutation.mutateAsync(q.id) }}
                  className="px-3 py-1.5 text-xs font-medium text-red-500 border border-red-100 rounded-lg hover:bg-red-50">
                  Sil
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editQuery !== null && (
        <GclQueryModal
          appId={appId}
          query={editQuery === 'new' ? null : editQuery}
          onClose={() => setEditQuery(null)}
        />
      )}
    </div>
  )
}

// ── Integration card ──────────────────────────────────────────────────────────

function IntegrationCard({ icon, name, description, integration, onConfigure, comingSoon }: {
  icon: string; name: string; description: string
  integration: Integration | undefined; onConfigure: () => void; comingSoon?: boolean
}) {
  const status = comingSoon ? null : integration ? integration.status : 'not_configured'
  return (
    <div className={`bg-white rounded-2xl border p-6 flex flex-col gap-4 transition-shadow hover:shadow-md ${comingSoon ? 'opacity-60' : 'border-gray-200'}`}>
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-center text-2xl">{icon}</div>
          <div>
            <h3 className="text-sm font-semibold text-gray-900">{name}</h3>
            {comingSoon && <span className="text-xs text-gray-400">Yakında</span>}
          </div>
        </div>
        {status && <StatusBadge status={status as Integration['status'] | 'not_configured'} />}
      </div>
      <p className="text-xs text-gray-500 leading-relaxed">{description}</p>
      {integration?.lastError && (
        <div className="px-3 py-2 bg-red-50 border border-red-100 rounded-lg text-xs text-red-600 font-mono break-all">{integration.lastError}</div>
      )}
      {!comingSoon && (
        <button onClick={onConfigure}
          className={`mt-auto w-full py-2 text-sm font-medium rounded-xl transition-colors ${integration ? 'border border-gray-200 text-gray-700 hover:bg-gray-50' : 'bg-indigo-600 text-white hover:bg-indigo-700'}`}>
          {integration ? 'Düzenle' : 'Yapılandır'}
        </button>
      )}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export function IntegrationsPage() {
  const { id: appId } = useParams<{ id: string }>()
  const [showGclModal, setShowGclModal] = useState(false)
  const { data: integrationList = [], isLoading } = useIntegrations(appId!)
  const gclIntegration = integrationList.find((i) => i.type === 'gcl')

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Integrations</h1>
        <p className="text-sm text-gray-500 mt-1">Dış veri kaynaklarını funnel engine'e bağla</p>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center h-40 text-gray-400 text-sm">Yükleniyor…</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <IntegrationCard icon="☁️" name="Google Cloud Logging"
            description="GCL log event'lerini (hata, BES akışı) funnel adımı olarak kullan. Pub/Sub üzerinden gerçek zamanlı akış."
            integration={gclIntegration} onConfigure={() => setShowGclModal(true)} />
          <IntegrationCard icon="🔥" name="Firebase Analytics"
            description="Firebase Analytics event'lerini funnel trigger'ı olarak kullan."
            integration={undefined} onConfigure={() => {}} comingSoon />
          <IntegrationCard icon="📊" name="Mixpanel"
            description="Mixpanel event stream'ini funnel engine'e bağla."
            integration={undefined} onConfigure={() => {}} comingSoon />

          {/* ── Veri kaynakları — funnel'ı tetikleyecek sinyaller ──────────── */}
          <IntegrationCard icon="🗄️" name="AS400 / CRM"
            description="Müşteri ve poliçe verisini hedeflemede kullan; segment bazlı funnel tetikleme."
            integration={undefined} onConfigure={() => {}} comingSoon />
          <IntegrationCard icon="📈" name="Google Analytics"
            description="GA event'lerini funnel adımı olarak kullan; web ve mobil davranışı birleştir."
            integration={undefined} onConfigure={() => {}} comingSoon />
          <IntegrationCard icon="💥" name="Crashlytics"
            description="Çökme ve hata sinyallerini tetikleyici yap; sorun yaşayan kullanıcıya anında dönüş."
            integration={undefined} onConfigure={() => {}} comingSoon />
          <IntegrationCard icon="⚡" name="Firebase Performance"
            description="Yavaş ekran ve ağ sinyallerini funnel adımı olarak kullan."
            integration={undefined} onConfigure={() => {}} comingSoon />

          {/* ── Hedef sistemler — tetikleme sonrası aksiyon ────────────────── */}
          <IntegrationCard icon="☎️" name="Çağrı Merkezi"
            description="Funnel tetiklendiğinde çağrı merkezine müşteri bağlamıyla kayıt düş."
            integration={undefined} onConfigure={() => {}} comingSoon />
          <IntegrationCard icon="🏷️" name="Satış & Kampanya"
            description="Tetiklemeyi kampanya yönetimine ilet; teklif ve indirim akışını başlat."
            integration={undefined} onConfigure={() => {}} comingSoon />
        </div>
      )}

      <GclQueriesPanel appId={appId!} />

      {showGclModal && (
        <GclModal appId={appId!} integration={gclIntegration ?? null} onClose={() => setShowGclModal(false)} />
      )}
    </div>
  )
}
