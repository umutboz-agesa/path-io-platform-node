import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useApp } from '../api/apps'
import { useTemplates, useCreateTemplate, useUpdateTemplate, useDeleteTemplate } from '../api/templates'
import type { PayloadTemplate, CreateTemplateInput } from '../types/api'

const EMPTY_FORM: CreateTemplateInput = {
  name: '',
  description: '',
  defaultData: {},
  platforms: [],
}

function JsonEditor({
  value,
  onChange,
  label,
}: {
  value: Record<string, unknown>
  onChange: (v: Record<string, unknown>) => void
  label: string
}) {
  const [raw, setRaw] = useState(() => JSON.stringify(value, null, 2))
  const [error, setError] = useState('')

  const handleChange = (text: string) => {
    setRaw(text)
    try {
      onChange(JSON.parse(text))
      setError('')
    } catch {
      setError('Geçersiz JSON')
    }
  }

  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
      <textarea
        value={raw}
        onChange={(e) => handleChange(e.target.value)}
        rows={6}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
      />
      {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
      {!error && <p className="text-xs text-green-600 mt-1">Geçerli JSON ✓</p>}
    </div>
  )
}

function TemplateForm({
  initial,
  onSave,
  onCancel,
  isPending,
  error,
}: {
  initial: CreateTemplateInput
  onSave: (v: CreateTemplateInput) => void
  onCancel: () => void
  isPending: boolean
  error?: string
}) {
  const [form, setForm] = useState<CreateTemplateInput>(initial)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    onSave(form)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 p-5 bg-white rounded-xl border border-gray-200 shadow-sm mb-6">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Ad *</label>
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Kampanya Verisi"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Açıklama</label>
          <input
            value={form.description ?? ''}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Kısa açıklama"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      <div>
        <p className="text-xs font-medium text-gray-600 mb-1">Platformlar</p>
        <div className="flex gap-4">
          {(['ios', 'android'] as const).map((p) => (
            <label key={p} className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={form.platforms?.includes(p) ?? false}
                onChange={(e) => {
                  const current = form.platforms ?? []
                  setForm({
                    ...form,
                    platforms: e.target.checked ? [...current, p] : current.filter((x) => x !== p),
                  })
                }}
                className="rounded"
              />
              {p === 'ios' ? 'iOS' : 'Android'}
            </label>
          ))}
        </div>
      </div>

      <JsonEditor
        label="Varsayılan Data (JSON)"
        value={form.defaultData ?? {}}
        onChange={(v) => setForm({ ...form, defaultData: v })}
      />

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={isPending}
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50"
        >
          {isPending ? 'Kaydediliyor…' : 'Kaydet'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 bg-gray-100 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-200"
        >
          İptal
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </form>
  )
}

export function TemplatesPage() {
  const { id: appId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { data: app } = useApp(appId!)
  const { data: templates, isLoading } = useTemplates(appId!)
  const createTemplate = useCreateTemplate(appId!)
  const deleteTemplate = useDeleteTemplate(appId!)

  const [showCreate, setShowCreate] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)

  const handleCreate = async (form: CreateTemplateInput) => {
    await createTemplate.mutateAsync(form)
    setShowCreate(false)
  }

  return (
    <div className="p-8 max-w-3xl">
      <button onClick={() => navigate(`/apps/${appId}`)} className="text-sm text-indigo-600 hover:underline mb-6 inline-flex items-center gap-1">
        ← {app?.name ?? 'App'}
      </button>

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Payload Templates</h1>
          <p className="text-sm text-gray-500 mt-0.5">{templates?.length ?? 0} template</p>
        </div>
        {!showCreate && (
          <button
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            + Yeni Template
          </button>
        )}
      </div>

      {showCreate && (
        <TemplateForm
          initial={EMPTY_FORM}
          onSave={handleCreate}
          onCancel={() => setShowCreate(false)}
          isPending={createTemplate.isPending}
          error={createTemplate.error?.message}
        />
      )}

      {isLoading ? (
        <div className="text-gray-400 text-sm">Yükleniyor…</div>
      ) : templates?.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400 text-sm shadow-sm">
          Henüz template yok.
        </div>
      ) : (
        <div className="space-y-4">
          {templates?.map((t) => (
            <TemplateCard
              key={t.id}
              template={t}
              appId={appId!}
              isEditing={editingId === t.id}
              onEdit={() => setEditingId(t.id)}
              onCancelEdit={() => setEditingId(null)}
              onDelete={() => {
                if (confirm(`"${t.name}" silinsin mi?`)) deleteTemplate.mutate(t.id)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function TemplateCard({
  template,
  appId,
  isEditing,
  onEdit,
  onCancelEdit,
  onDelete,
}: {
  template: PayloadTemplate
  appId: string
  isEditing: boolean
  onEdit: () => void
  onCancelEdit: () => void
  onDelete: () => void
}) {
  const updateTemplate = useUpdateTemplate(appId, template.id)

  if (isEditing) {
    return (
      <TemplateForm
        initial={{
          name: template.name,
          description: template.description ?? '',
          defaultData: template.defaultData,
          platforms: template.platforms,
        }}
        onSave={async (form) => {
          await updateTemplate.mutateAsync(form)
          onCancelEdit()
        }}
        onCancel={onCancelEdit}
        isPending={updateTemplate.isPending}
        error={updateTemplate.error?.message}
      />
    )
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
      <div className="flex items-start justify-between">
        <div className="min-w-0">
          <p className="font-semibold text-gray-900">{template.name}</p>
          {template.description && (
            <p className="text-xs text-gray-400 mt-0.5">{template.description}</p>
          )}
          <div className="flex gap-2 mt-2">
            {template.platforms.map((p) => (
              <span
                key={p}
                className={`text-xs px-2 py-0.5 rounded-full font-medium ${p === 'ios' ? 'bg-blue-50 text-blue-600' : 'bg-green-50 text-green-700'}`}
              >
                {p}
              </span>
            ))}
          </div>
        </div>
        <div className="flex gap-2 ml-4 shrink-0">
          <button onClick={onEdit} className="text-xs text-gray-400 hover:text-indigo-600 px-2 py-1 rounded hover:bg-gray-100">
            Düzenle
          </button>
          <button onClick={onDelete} className="text-xs text-gray-400 hover:text-red-500 px-2 py-1 rounded hover:bg-gray-100">
            Sil
          </button>
        </div>
      </div>

      <div className="mt-3 pt-3 border-t border-gray-100">
        <p className="text-xs font-medium text-gray-500 mb-1">Varsayılan Data</p>
        <pre className="bg-gray-50 rounded-lg p-3 text-xs font-mono text-gray-600 overflow-auto max-h-32">
          {JSON.stringify(template.defaultData, null, 2)}
        </pre>
      </div>
    </div>
  )
}
