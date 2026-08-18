import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useApp, useSdkConfig, useUpdateApp } from '../api/apps'
import { Badge } from '../components/ui/Badge'

export function AppDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { data: app, isLoading } = useApp(id!)
  const { data: sdkConfig } = useSdkConfig(id!)
  const updateApp = useUpdateApp(id!)

  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState('')
  const [editBundleIdIos, setEditBundleIdIos] = useState('')
  const [editBundleIdAndroid, setEditBundleIdAndroid] = useState('')
  const [copied, setCopied] = useState(false)

  const copyKey = () => {
    navigator.clipboard.writeText(app?.apiKey ?? '')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const startEditing = () => {
    setEditName(app?.name ?? '')
    setEditBundleIdIos(app?.bundleIds?.ios ?? '')
    setEditBundleIdAndroid(app?.bundleIds?.android ?? '')
    setEditing(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    const bundleIds = {
      ...(editBundleIdIos ? { ios: editBundleIdIos } : {}),
      ...(editBundleIdAndroid ? { android: editBundleIdAndroid } : {}),
    }
    await updateApp.mutateAsync({
      name: editName,
      bundleIds: Object.keys(bundleIds).length ? bundleIds : {},
    })
    setEditing(false)
  }

  if (isLoading) return <div className="p-8 text-gray-400">Yükleniyor…</div>
  if (!app) return <div className="p-8 text-gray-400">Uygulama bulunamadı.</div>

  return (
    <div className="p-8 max-w-3xl">
      {/* Breadcrumb */}
      <button onClick={() => navigate('/apps')} className="text-sm text-indigo-600 hover:underline mb-6 inline-flex items-center gap-1">
        ← Apps
      </button>

      {/* App Header */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 mb-6">
        <div className="flex items-start justify-between">
          <div className="flex-1 min-w-0">
            {editing ? (
              <form onSubmit={handleSave} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Ad *</label>
                  <input
                    autoFocus
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      <span className="text-blue-500">iOS</span> Bundle ID
                    </label>
                    <input
                      value={editBundleIdIos}
                      onChange={(e) => setEditBundleIdIos(e.target.value)}
                      placeholder="com.example.app"
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      <span className="text-green-600">Android</span> Bundle ID
                    </label>
                    <input
                      value={editBundleIdAndroid}
                      onChange={(e) => setEditBundleIdAndroid(e.target.value)}
                      placeholder="com.example.app"
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={updateApp.isPending}
                    className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {updateApp.isPending ? 'Kaydediliyor…' : 'Kaydet'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="px-4 py-2 bg-gray-100 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-200"
                  >
                    İptal
                  </button>
                </div>
                {updateApp.isError && (
                  <p className="text-xs text-red-600">{updateApp.error?.message}</p>
                )}
              </form>
            ) : (
              <>
                <div className="flex items-center gap-3">
                  <h1 className="text-2xl font-bold text-gray-900">{app.name}</h1>
                  <button
                    onClick={startEditing}
                    className="text-gray-400 hover:text-gray-600 text-sm"
                    title="Düzenle"
                  >
                    ✏️
                  </button>
                </div>
                <div className="flex items-center gap-2 mt-2">
                  {app.platforms.map((p) => (
                    <Badge key={p} variant={p === 'ios' ? 'blue' : 'green'}>{p}</Badge>
                  ))}
                </div>
                {(app.bundleIds?.ios || app.bundleIds?.android) && (
                  <div className="flex flex-col gap-0.5 mt-2">
                    {app.bundleIds.ios && (
                      <span className="text-xs text-gray-400 font-mono">
                        <span className="text-blue-500 font-semibold">iOS:</span> {app.bundleIds.ios}
                      </span>
                    )}
                    {app.bundleIds.android && (
                      <span className="text-xs text-gray-400 font-mono">
                        <span className="text-green-600 font-semibold">Android:</span> {app.bundleIds.android}
                      </span>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          {!editing && <Badge variant="green">Aktif</Badge>}
        </div>

        {/* API Key */}
        <div className="mt-5 pt-5 border-t border-gray-100">
          <p className="text-xs font-medium text-gray-500 mb-1.5">API Key</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-xs bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 font-mono text-gray-700 truncate">
              {app.apiKey}
            </code>
            <button onClick={copyKey} className="shrink-0 px-3 py-2 text-xs bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors">
              {copied ? '✓ Kopyalandı' : 'Kopyala'}
            </button>
          </div>
        </div>

        <div className="mt-3 text-xs text-gray-400">
          Oluşturulma: {new Date(app.createdAt).toLocaleString('tr-TR')}
          &nbsp;·&nbsp;
          Güncelleme: {new Date(app.updatedAt).toLocaleString('tr-TR')}
        </div>
      </div>

      {/* SDK Config */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 mb-6">
        <h2 className="font-semibold text-gray-800 mb-4">SDK Config</h2>
        {sdkConfig ? (
          <pre className="bg-gray-50 rounded-lg p-4 text-xs font-mono text-gray-700 overflow-auto max-h-48">
            {JSON.stringify(sdkConfig.config, null, 2)}
          </pre>
        ) : (
          <p className="text-sm text-gray-400">Config yok.</p>
        )}
      </div>

      {/* Screens */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        <h2 className="font-semibold text-gray-800 mb-4">
          Ekranlar
          <span className="ml-2 text-xs font-normal text-gray-400">({sdkConfig?.screens.length ?? 0} tanımlı)</span>
        </h2>
        {sdkConfig?.screens.length === 0 ? (
          <p className="text-sm text-gray-400">Henüz ekran tanımı yok.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {sdkConfig?.screens.map((s) => (
              <div key={s.id} className="py-3 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-800">{s.displayName}</p>
                  <p className="text-xs text-gray-400 font-mono">{s.name}</p>
                </div>
                {s.parentId && <Badge variant="gray">child</Badge>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
