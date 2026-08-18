import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApps, useCreateApp, useDeleteApp } from '../api/apps'
import { Badge } from '../components/ui/Badge'

export function AppsPage() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)
  const { data, isLoading } = useApps({ search: search || undefined })
  const createApp = useCreateApp()
  const deleteApp = useDeleteApp()

  const [form, setForm] = useState({ name: '', platforms: { ios: true, android: true }, bundleIdIos: '', bundleIdAndroid: '' })

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    const platforms = [
      ...(form.platforms.ios ? (['ios'] as const) : []),
      ...(form.platforms.android ? (['android'] as const) : []),
    ]
    const bundleIds = {
      ...(form.bundleIdIos ? { ios: form.bundleIdIos } : {}),
      ...(form.bundleIdAndroid ? { android: form.bundleIdAndroid } : {}),
    }
    await createApp.mutateAsync({ name: form.name, platforms, bundleIds: Object.keys(bundleIds).length ? bundleIds : undefined })
    setForm({ name: '', platforms: { ios: true, android: true }, bundleIdIos: '', bundleIdAndroid: '' })
    setShowForm(false)
  }

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Apps</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {data?.meta.total ?? 0} uygulama kayıtlı
          </p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors"
        >
          + Yeni App
        </button>
      </div>

      {/* Create Form */}
      {showForm && (
        <form onSubmit={handleCreate} className="mb-6 p-5 bg-white rounded-xl border border-gray-200 shadow-sm">
          <h2 className="font-semibold text-gray-800 mb-4">Yeni Uygulama</h2>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Ad *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="My App"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">iOS Bundle ID</label>
              <input
                value={form.bundleIdIos}
                onChange={(e) => setForm({ ...form, bundleIdIos: e.target.value })}
                placeholder="com.example.app"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Android Bundle ID</label>
              <input
                value={form.bundleIdAndroid}
                onChange={(e) => setForm({ ...form, bundleIdAndroid: e.target.value })}
                placeholder="com.example.app"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
          <div className="mt-3 flex gap-4">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={form.platforms.ios}
                onChange={(e) => setForm({ ...form, platforms: { ...form.platforms, ios: e.target.checked } })}
                className="rounded"
              />
              iOS
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={form.platforms.android}
                onChange={(e) => setForm({ ...form, platforms: { ...form.platforms, android: e.target.checked } })}
                className="rounded"
              />
              Android
            </label>
          </div>
          <div className="mt-4 flex gap-2">
            <button
              type="submit"
              disabled={createApp.isPending}
              className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50"
            >
              {createApp.isPending ? 'Oluşturuluyor…' : 'Oluştur'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 bg-gray-100 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-200"
            >
              İptal
            </button>
          </div>
          {createApp.isError && (
            <p className="mt-2 text-xs text-red-600">{createApp.error?.message}</p>
          )}
        </form>
      )}

      {/* Search */}
      <div className="mb-4">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Uygulama ara…"
          className="w-full max-w-sm border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      {/* List */}
      {isLoading ? (
        <div className="flex items-center justify-center h-48 text-gray-400">Yükleniyor…</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100 shadow-sm">
          {data?.data.length === 0 && (
            <div className="p-8 text-center text-gray-400 text-sm">Henüz uygulama yok.</div>
          )}
          {data?.data.map((app) => (
            <div
              key={app.id}
              className="flex items-center justify-between px-5 py-4 hover:bg-gray-50 cursor-pointer transition-colors"
              onClick={() => navigate(`/apps/${app.id}`)}
            >
              <div className="min-w-0">
                <p className="font-medium text-gray-900 truncate">{app.name}</p>
                <p className="text-xs text-gray-400 mt-0.5 font-mono truncate">{app.apiKey.slice(0, 16)}…</p>
              </div>
              <div className="flex items-center gap-3 ml-4 shrink-0">
                {app.platforms.map((p) => (
                  <Badge key={p} variant={p === 'ios' ? 'blue' : 'green'}>{p}</Badge>
                ))}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    if (confirm(`"${app.name}" silinsin mi?`)) deleteApp.mutate(app.id)
                  }}
                  className="text-gray-300 hover:text-red-500 transition-colors ml-2"
                  title="Sil"
                >
                  🗑
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
