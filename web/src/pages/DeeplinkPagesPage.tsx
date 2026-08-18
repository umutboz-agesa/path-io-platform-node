import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useDeeplinkPages, useCreateDeeplinkPage, useUpdateDeeplinkPage, useDeleteDeeplinkPage } from '../api/deeplinkPages'
import type { DeeplinkPage, DeeplinkParamField, CreateDeeplinkPageInput } from '../types/api'

// ── Param Schema Builder ──────────────────────────────────────────────────────

function ParamSchemaBuilder({
  value,
  onChange,
}: {
  value: DeeplinkParamField[]
  onChange: (v: DeeplinkParamField[]) => void
}) {
  const add = () =>
    onChange([...value, { key: '', type: 'string', required: false, label: '' }])

  const update = (i: number, patch: Partial<DeeplinkParamField>) => {
    const next = [...value]
    next[i] = { ...next[i], ...patch }
    onChange(next)
  }

  const remove = (i: number) => onChange(value.filter((_, idx) => idx !== i))

  return (
    <div className="space-y-2">
      {value.map((f, i) => (
        <div key={i} className="flex gap-2 items-start p-2 bg-gray-50 rounded-lg border border-gray-200">
          <div className="flex-1 grid grid-cols-4 gap-2">
            <input
              placeholder="key (ör: contractCode)"
              value={f.key}
              onChange={(e) => update(i, { key: e.target.value })}
              className="border border-gray-300 rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <input
              placeholder="Label (ör: Sözleşme Kodu)"
              value={f.label}
              onChange={(e) => update(i, { label: e.target.value })}
              className="border border-gray-300 rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <select
              value={f.type}
              onChange={(e) => update(i, { type: e.target.value as DeeplinkParamField['type'] })}
              className="border border-gray-300 rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="string">Metin</option>
              <option value="number">Sayı</option>
              <option value="boolean">Boolean</option>
            </select>
            <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
              <input
                type="checkbox"
                checked={f.required}
                onChange={(e) => update(i, { required: e.target.checked })}
                className="accent-indigo-600"
              />
              Zorunlu
            </label>
          </div>
          <button
            type="button"
            onClick={() => remove(i)}
            className="text-red-400 hover:text-red-600 text-xs px-1 mt-1"
          >
            Sil
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
      >
        + Parametre Ekle
      </button>
    </div>
  )
}

// ── Form ──────────────────────────────────────────────────────────────────────

const EMPTY: CreateDeeplinkPageInput = {
  name: '',
  description: '',
  pageCode: 0,
  platform: 'ios',
  paramSchema: [],
  isActive: true,
}

function DeeplinkForm({
  appId,
  editing,
  onDone,
}: {
  appId: string
  editing?: DeeplinkPage
  onDone: () => void
}) {
  const create = useCreateDeeplinkPage(appId)
  const update = useUpdateDeeplinkPage(appId, editing?.id ?? '')

  const [form, setForm] = useState<CreateDeeplinkPageInput>(
    editing
      ? {
          name: editing.name,
          description: editing.description ?? '',
          pageCode: editing.pageCode,
          platform: editing.platform,
          paramSchema: editing.paramSchema,
          isActive: editing.isActive,
        }
      : EMPTY,
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (editing) {
      await update.mutateAsync(form)
    } else {
      await create.mutateAsync(form)
    }
    onDone()
  }

  const isPending = editing ? update.isPending : create.isPending

  return (
    <form onSubmit={handleSubmit} className="space-y-4 p-5 bg-white rounded-xl border border-gray-200 shadow-sm mb-6">
      <h2 className="font-semibold text-gray-800">
        {editing ? 'Deeplink Sayfası Düzenle' : 'Yeni Deeplink Sayfası'}
      </h2>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Sayfa Adı *</label>
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Bildirimler"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Sayfa Kodu *
            <span className="ml-1 text-gray-400 font-normal">(RedirectionPage raw value)</span>
          </label>
          <input
            required
            type="number"
            min={1}
            value={form.pageCode || ''}
            onChange={(e) => setForm({ ...form, pageCode: Number(e.target.value) })}
            placeholder="10"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Açıklama</label>
          <input
            value={form.description ?? ''}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Bildirim listesi ekranı"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Platform</label>
          <select
            value={form.platform}
            onChange={(e) => setForm({ ...form, platform: e.target.value as 'ios' | 'android' })}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ios">iOS</option>
            <option value="android">Android</option>
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-2">
          Parametreler
          <span className="ml-1 text-gray-400 font-normal">(insight oluştururken bu alanlar doldurulur)</span>
        </label>
        <ParamSchemaBuilder
          value={form.paramSchema ?? []}
          onChange={(paramSchema) => setForm({ ...form, paramSchema })}
        />
      </div>

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50"
        >
          {isPending ? 'Kaydediliyor…' : editing ? 'Güncelle' : 'Oluştur'}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="px-4 py-2 border border-gray-300 text-gray-600 text-sm rounded-lg hover:bg-gray-50"
        >
          İptal
        </button>
      </div>
    </form>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function DeeplinkPagesPage() {
  const { id: appId = '' } = useParams<{ id: string }>()
  const { data: pages = [], isLoading } = useDeeplinkPages(appId)
  const deletePage = useDeleteDeeplinkPage(appId)

  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<DeeplinkPage | undefined>()

  const handleEdit = (p: DeeplinkPage) => {
    setEditing(p)
    setShowForm(true)
  }

  const handleDone = () => {
    setShowForm(false)
    setEditing(undefined)
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Deeplink Sayfaları</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Uygulamadaki yönlendirme sayfalarını tanımlayın. Insight aksiyonlarında kullanılır.
          </p>
        </div>
        {!showForm && (
          <button
            onClick={() => setShowForm(true)}
            className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700"
          >
            + Yeni Sayfa
          </button>
        )}
      </div>

      {showForm && (
        <DeeplinkForm appId={appId} editing={editing} onDone={handleDone} />
      )}

      {isLoading ? (
        <p className="text-sm text-gray-400">Yükleniyor…</p>
      ) : pages.length === 0 ? (
        <div className="text-center py-16 border-2 border-dashed border-gray-200 rounded-xl">
          <p className="text-sm font-medium text-gray-400">Henüz tanımlı sayfa yok</p>
          <p className="text-xs text-gray-300 mt-1">
            iOS RedirectionPageModel enum değerlerini buraya ekleyin
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Sayfa</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Kod</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Platform</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Parametreler</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pages.map((p) => (
                <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900">{p.name}</p>
                    {p.description && (
                      <p className="text-xs text-gray-400 mt-0.5">{p.description}</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs bg-gray-100 text-gray-700 px-2 py-0.5 rounded">
                      {p.pageCode}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                      p.platform === 'ios'
                        ? 'bg-blue-50 text-blue-700'
                        : 'bg-green-50 text-green-700'
                    }`}>
                      {p.platform}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {p.paramSchema.length === 0 ? (
                      <span className="text-xs text-gray-300">—</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {p.paramSchema.map((f) => (
                          <span
                            key={f.key}
                            className={`text-xs px-1.5 py-0.5 rounded border ${
                              f.required
                                ? 'border-orange-300 bg-orange-50 text-orange-700'
                                : 'border-gray-200 bg-gray-50 text-gray-600'
                            }`}
                          >
                            {f.key}
                            {f.required ? ' *' : ''}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex gap-2 justify-end">
                      <button
                        onClick={() => handleEdit(p)}
                        className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                      >
                        Düzenle
                      </button>
                      <button
                        onClick={() => {
                          if (confirm(`"${p.name}" silinsin mi?`)) {
                            deletePage.mutate(p.id)
                          }
                        }}
                        className="text-xs text-red-500 hover:text-red-700 font-medium"
                      >
                        Sil
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Referans tablosu */}
      <div className="mt-8 p-4 bg-gray-50 rounded-xl border border-gray-200">
        <p className="text-xs font-semibold text-gray-600 mb-3">iOS RedirectionPageModel Referansı</p>
        <div className="grid grid-cols-3 gap-x-6 gap-y-1 text-xs text-gray-500 font-mono">
          {[
            [1,'home'],[2,'campaigns'],[3,'fonpro'],[4,'bes'],
            [5,'lifeInsurance'],[6,'contributionAmount'],[7,'depositMoneyTransfer'],
            [8,'fundDistribution'],[9,'profile'],[10,'notifications'],
            [11,'savingDetails'],[16,'communicationPermissions'],
            [20,'campaignDetail'],[24,'besSale'],[25,'consentAccept'],[99,'biometricPermission'],
          ].map(([code, name]) => (
            <div key={code} className="flex gap-2">
              <span className="text-gray-300 w-6 text-right">{code}</span>
              <span>{name}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
