import { useState, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useApp, useSdkConfig } from '../api/apps'
import { useTemplates } from '../api/templates'
import { useFunnels } from '../api/funnels'
import { useDeeplinkPages } from '../api/deeplinkPages'
import { useInsights, useCreateInsight, useUpdateInsight, useDeleteInsight, useSendInsight } from '../api/insights'
import { useLatestGclQueryHit } from '../api/gclQueries'
import { useMembers } from '../api/members'
import type { Insight, CreateInsightInput, InsightTarget, InsightDisplay, InsightAction, PayloadTemplate, DeeplinkPage, FunnelStep, AppMember, InsightDeviceFilter, VersionOp } from '../types/api'
import type { GclQueryHit } from '../api/gclQueries'

// ── JSON Editor ───────────────────────────────────────────────────────────────

function JsonEditor({
  value,
  onChange,
  rows = 6,
}: {
  value: Record<string, unknown>
  onChange: (v: Record<string, unknown>) => void
  rows?: number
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
      <textarea
        value={raw}
        onChange={(e) => handleChange(e.target.value)}
        rows={rows}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
      />
      {error ? (
        <p className="text-xs text-red-500 mt-1">{error}</p>
      ) : (
        <p className="text-xs text-green-600 mt-1">Geçerli JSON ✓</p>
      )}
    </div>
  )
}

// ── Action Section ────────────────────────────────────────────────────────────

function ActionSection({
  action,
  deeplinkPages,
  targetScreens,
  members,
  onChange,
}: {
  action: InsightAction
  deeplinkPages: DeeplinkPage[]
  targetScreens: string[]
  members: AppMember[]
  onChange: (a: InsightAction) => void
}) {
  const selectedPage = deeplinkPages.find((p) => p.pageCode === action.page)

  const relevantMembers = targetScreens.length > 0
    ? members.filter((m) => targetScreens.includes(m.screen))
    : members

  // set_value'yu iki ayrı UI moduna ayır: suggest vs input
  const selectValue =
    action.type === 'set_value'
      ? ((action.suggested_value ?? '') !== '' ? 'set_value_suggest' : 'set_value_input')
      : (action.type ?? 'dismiss')

  const handleTypeChange = (typeKey: string) => {
    if (typeKey === 'redirect') {
      onChange({ type: 'redirect', page: deeplinkPages[0]?.pageCode, params: {} })
    } else if (typeKey === 'url' || typeKey === 'deeplink') {
      onChange({ type: typeKey as InsightAction['type'], url: '' })
    } else if (typeKey === 'return_to') {
      onChange({ type: 'return_to', screen: targetScreens[0] ?? '' })
    } else if (typeKey === 'set_value_suggest') {
      onChange({ type: 'set_value', member_key: relevantMembers[0]?.key ?? '', suggested_value: '{data.payload.value}' })
    } else if (typeKey === 'set_value_input') {
      onChange({ type: 'set_value', member_key: relevantMembers[0]?.key ?? '', suggested_value: '' })
    } else {
      onChange({ type: 'dismiss' })
    }
  }

  const handlePageChange = (pageCode: number) => {
    onChange({ type: 'redirect', page: pageCode, params: {} })
  }

  const handleParamChange = (key: string, value: string) => {
    onChange({ ...action, params: { ...(action.params ?? {}), [key]: value } })
  }

  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">Aksiyon</label>
      <select
        value={selectValue}
        onChange={(e) => handleTypeChange(e.target.value)}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
      >
        <option value="dismiss">Kapat</option>
        <option value="return_to">İşleme Dön</option>
        <option value="set_value_suggest">Öneri Uygula</option>
        <option value="set_value_input">Değer Gir</option>
        <option value="redirect">Sayfaya Git</option>
        <option value="url">URL Aç</option>
        <option value="deeplink">Deeplink</option>
      </select>

      {action.type === 'set_value' && (
        <div className="mt-2 space-y-2">
          {/* Member Key seçimi — her iki mod için ortak */}
          {relevantMembers.length === 0 ? (
            <p className="text-xs text-orange-500">
              Kayıtlı member bulunamadı. SDK'da{' '}
              <code className="bg-orange-50 px-1 rounded">AppInsight.shared.member.setInput(field, key:)</code>{' '}
              çağrısını yapın.
            </p>
          ) : (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Hedef Input</label>
              <select
                value={action.member_key ?? ''}
                onChange={(e) => onChange({ ...action, member_key: e.target.value })}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
              >
                <option value="">— Member seçin —</option>
                {relevantMembers.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.key} · {m.screen}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Öneri Uygula modu: değer zorunlu */}
          {selectValue === 'set_value_suggest' && (
            <>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Önerilen Değer</label>
                <input
                  value={action.suggested_value ?? ''}
                  onChange={(e) => onChange({ ...action, suggested_value: e.target.value })}
                  placeholder="{data.payload.value} veya sabit değer (örn: 4000)"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="p-2.5 bg-indigo-50 rounded-lg border border-indigo-100">
                <p className="text-xs text-indigo-700">
                  Kullanıcı <strong>"Öneri Uygula"</strong> butonuna basınca SDK değeri doğrudan set eder.
                  Başka ekrandaysa önce{' '}
                  <code className="bg-indigo-100 px-0.5 rounded">
                    {relevantMembers.find(m => m.key === action.member_key)?.screen ?? '…'}
                  </code>{' '}
                  ekranına döner, ardından uygular.
                </p>
              </div>
            </>
          )}

          {/* Değer Gir modu: bottom sheet */}
          {selectValue === 'set_value_input' && (
            <div className="p-2.5 bg-gray-50 rounded-lg border border-gray-200">
              <p className="text-xs text-gray-600">
                Kullanıcı <strong>"Değer Gir"</strong> butonuna basınca bir bottom sheet açılır.
                Değeri kendisi yazıp onaylayınca SDK input'a set eder.
              </p>
            </div>
          )}
        </div>
      )}

      {action.type === 'return_to' && (
        <div className="mt-2 space-y-1.5">
          <p className="text-xs text-gray-500">
            Kullanıcı hangi ekrana geri dönsün?
          </p>
          {targetScreens.length === 0 ? (
            <p className="text-xs text-orange-500">Önce hedef ekranlar seçilmeli.</p>
          ) : (
            <select
              value={action.screen ?? ''}
              onChange={(e) => onChange({ type: 'return_to', screen: e.target.value })}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
            >
              <option value="">— Ekran seçin —</option>
              {targetScreens.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          )}
          <p className="text-xs text-gray-400">
            SDK navigation stack'i pop ederek bu ekrana döner.
          </p>
        </div>
      )}

      {action.type === 'redirect' && (
        <div className="mt-2 space-y-2">
          {deeplinkPages.length === 0 ? (
            <p className="text-xs text-orange-500">
              Henüz deeplink sayfası tanımlanmamış.{' '}
              <a href="../deeplinks" className="underline hover:text-orange-700">
                Deeplink Sayfaları
              </a>{' '}
              bölümünden ekleyin.
            </p>
          ) : (
            <select
              value={action.page ?? ''}
              onChange={(e) => handlePageChange(Number(e.target.value))}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">— Sayfa seçin —</option>
              {deeplinkPages.map((p) => (
                <option key={p.id} value={p.pageCode}>
                  {p.name} ({p.pageCode})
                </option>
              ))}
            </select>
          )}

          {selectedPage && selectedPage.paramSchema.length > 0 && (
            <div className="p-3 bg-gray-50 rounded-lg border border-gray-200 space-y-2">
              <p className="text-xs font-medium text-gray-500">Parametreler</p>
              {selectedPage.paramSchema.map((f) => (
                <div key={f.key} className="flex items-center gap-2">
                  <label className="text-xs text-gray-600 w-32 shrink-0">
                    {f.label}
                    {f.required && <span className="text-red-400 ml-0.5">*</span>}
                  </label>
                  <input
                    value={(action.params?.[f.key] as string) ?? ''}
                    onChange={(e) => handleParamChange(f.key, e.target.value)}
                    placeholder={f.key}
                    className="flex-1 border border-gray-300 rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {(action.type === 'url' || action.type === 'deeplink') && (
        <input
          value={action.url ?? ''}
          onChange={(e) => onChange({ ...action, url: e.target.value })}
          placeholder={action.type === 'url' ? 'https://...' : 'app://screen'}
          className="mt-2 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      )}
    </div>
  )
}

// ── GCL field hint extractor ──────────────────────────────────────────────────

function extractGclFields(expression: string): string[] {
  const matches = expression.match(/([a-zA-Z_][a-zA-Z0-9_.]*)\s*[=!<>]/g) ?? []
  return [...new Set(
    matches
      .map((m) => m.replace(/\s*[=!<>]+$/, '').trim())
      .filter((f) => f.includes('.')),
  )]
}

function flattenObj(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(result, flattenObj(v as Record<string, unknown>, path))
    } else {
      result[path] = String(v ?? '')
    }
  }
  return result
}

// ── Copy Chip ─────────────────────────────────────────────────────────────────

function CopyChip({ label, copyValue }: { label: string; copyValue: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = () => {
    void navigator.clipboard.writeText(copyValue)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`Kopyala: ${copyValue}`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-mono transition-colors
        border-amber-300 bg-white text-amber-800 hover:bg-amber-100 active:bg-amber-200"
    >
      {copied ? '✓ kopyalandı' : label}
    </button>
  )
}

// ── GCL Data Panel ────────────────────────────────────────────────────────────

function GclDataPanel({
  gclSteps,
  gclDataStep,
  onStepChange,
  gclHintFields,
  latestHit,
  latestHitFields,
}: {
  gclSteps: FunnelStep[]
  gclDataStep: number | null
  onStepChange: (v: number | null) => void
  gclHintFields: string[]
  latestHit: GclQueryHit | null
  latestHitFields: Record<string, string>
}) {
  const [open, setOpen] = useState(false)
  const hasFields = Object.keys(latestHitFields).length > 0

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-amber-700 flex items-center gap-1.5">
          ⚡ GCL Verisi
          <span className="font-normal text-amber-500">— başlık/mesajda <code className="bg-amber-100 px-1 rounded">{'{alan.yolu}'}</code> yazarak kullan</span>
        </p>
        {latestHit && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="text-xs text-amber-600 hover:text-amber-900 underline decoration-dotted"
          >
            {open ? 'Gizle' : 'Son eşleşmeyi göster'}
          </button>
        )}
      </div>

      {gclSteps.length > 1 && (
        <div>
          <label className="block text-xs font-medium text-amber-700 mb-1">Hangi adımın verisi kullanılsın?</label>
          <select
            value={gclDataStep ?? ''}
            onChange={(e) => onStepChange(e.target.value ? Number(e.target.value) : null)}
            className="w-full border border-amber-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"
          >
            <option value="">— Son GCL adımı (otomatik) —</option>
            {gclSteps.map((s) => (
              <option key={s.order} value={s.order}>
                Adım {s.order}{s.gcl?.queryName ? ` — ${s.gcl.queryName}` : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {gclHintFields.length > 0 && (
        <div>
          <p className="text-xs font-medium text-amber-700 mb-1.5">Expression'dan tespit edilen alanlar:</p>
          <div className="flex flex-wrap gap-1.5">
            {gclHintFields.map((f) => {
              const short = f.startsWith('jsonPayload.') ? f.slice('jsonPayload.'.length) : f
              return <CopyChip key={f} label={short} copyValue={`{${short}}`} />
            })}
          </div>
        </div>
      )}

      {latestHit && open && (
        <div className="pt-3 border-t border-amber-200 space-y-2">
          <p className="text-xs text-amber-600 font-medium">
            Son eşleşme: {new Date(latestHit.ts).toLocaleString('tr-TR')} — cihaz: <span className="font-mono">{latestHit.deviceId}</span>
          </p>
          {hasFields ? (
            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {Object.entries(latestHitFields)
                .filter(([key]) => !key.startsWith('jsonPayload.'))
                .map(([key, val]) => (
                  <div key={key} className="flex items-start gap-2">
                    <CopyChip label={key} copyValue={`{${key}}`} />
                    <span
                      className="text-xs text-amber-900 font-mono break-all leading-5 mt-0.5"
                      title={val}
                    >
                      {val || <span className="text-amber-400 italic">boş</span>}
                    </span>
                  </div>
                ))}
            </div>
          ) : (
            <p className="text-xs text-amber-400 italic">eventData boş.</p>
          )}
        </div>
      )}

      {!latestHit && (
        <p className="text-xs text-amber-400 italic">Henüz eşleşme kaydı yok — query ilk çalışınca burada görünür.</p>
      )}
    </div>
  )
}

// ── Target Screen Picker ──────────────────────────────────────────────────────

function TargetScreenPicker({
  screens,
  selected,
  onChange,
}: {
  screens: { id: string; name: string; displayName: string }[]
  selected: string[]
  onChange: (v: string[]) => void
}) {
  const [search, setSearch] = useState('')

  const filtered = search.trim()
    ? screens.filter(
        (s) =>
          s.name.toLowerCase().includes(search.toLowerCase()) ||
          s.displayName.toLowerCase().includes(search.toLowerCase()),
      )
    : screens

  const toggle = (name: string) => {
    onChange(selected.includes(name) ? selected.filter((s) => s !== name) : [...selected, name])
  }

  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">
        Hedef Ekranlar
        <span className="ml-1 text-gray-400 font-normal">
          (opsiyonel — SDK bu ekranlardan herhangi birinde gösterir)
        </span>
      </label>

      {/* Selected chips */}
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {selected.map((name) => (
            <span
              key={name}
              className="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs rounded-md font-mono"
            >
              {name}
              <button
                type="button"
                onClick={() => toggle(name)}
                className="ml-0.5 text-indigo-400 hover:text-red-500 leading-none"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Search input */}
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Ekran ara..."
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />

      {/* Dropdown list */}
      {search.trim() && (
        <div className="mt-1 border border-gray-200 rounded-lg max-h-48 overflow-y-auto shadow-sm">
          {filtered.length === 0 ? (
            <p className="text-xs text-gray-400 text-center py-3">Eşleşen ekran yok</p>
          ) : (
            filtered.map((s) => {
              const isSelected = selected.includes(s.name)
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => { toggle(s.name); setSearch('') }}
                  className={`w-full flex items-center justify-between px-3 py-2 text-left text-xs hover:bg-gray-50 transition-colors ${isSelected ? 'bg-indigo-50' : ''}`}
                >
                  <span className="font-mono text-gray-700 truncate">{s.name}</span>
                  {isSelected && <span className="text-indigo-500 shrink-0 ml-2">✓ Seçili</span>}
                </button>
              )
            })
          )}
        </div>
      )}

      {screens.length === 0 && (
        <p className="text-xs text-gray-400 mt-1">Henüz kayıtlı ekran yok. SDK bağlanınca otomatik eklenir.</p>
      )}
      {selected.length === 0 && (
        <p className="text-xs text-gray-400 mt-1">Boş bırakılırsa tüm ekranlarda anında gösterir.</p>
      )}
    </div>
  )
}

// ── Create / Edit Form ────────────────────────────────────────────────────────

const INITIAL_FORM: CreateInsightInput = {
  title: '',
  body: '',
  display: { style: 'banner', duration_ms: 5000 },
  action: { type: 'dismiss' },
  target: { type: 'all' },
  targetScreens: [],
  data: {},
  templateId: undefined,
}

function InsightForm({
  appId,
  templates,
  editing,
  onDone,
}: {
  appId: string
  templates: PayloadTemplate[]
  editing?: Insight
  onDone: () => void
}) {
  const createInsight = useCreateInsight(appId)
  const updateInsight = useUpdateInsight(appId, editing?.id ?? '')
  const { data: sdkConfig } = useSdkConfig(appId)
  const { data: funnels = [] } = useFunnels(appId)
  const { data: deeplinkPages = [] } = useDeeplinkPages(appId)
  const { data: members = [] } = useMembers(appId)
  const registeredScreens = sdkConfig?.screens ?? []

  const [form, setForm] = useState<CreateInsightInput>(() =>
    editing
      ? {
          title: editing.title,
          body: editing.body,
          display: editing.display as InsightDisplay,
          action: editing.action as InsightAction,
          target: editing.target as InsightTarget,
          targetScreens: editing.targetScreens ?? [],
          data: editing.data,
          templateId: editing.templateId ?? undefined,
        }
      : INITIAL_FORM,
  )
  const [funnelId, setFunnelId] = useState<string>(editing?.funnelId ?? '')
  const [gclDataStep, setGclDataStep] = useState<number | null>(editing?.gclDataStep ?? null)
  const [showOnce, setShowOnce] = useState(
    editing ? (editing.frequency as { maxPerDevice: number })?.maxPerDevice === 1 : false,
  )
  const [dataMode, setDataMode] = useState<'template' | 'manual'>('template')
  const [jsonData, setJsonData] = useState<Record<string, unknown>>(editing?.data ?? {})

  const selectedTemplate = templates.find((t) => t.id === form.templateId)

  const handleTemplateSelect = (templateId: string) => {
    const tmpl = templates.find((t) => t.id === templateId)
    setForm({ ...form, templateId: templateId || undefined })
    if (tmpl) setJsonData({ ...tmpl.defaultData })
  }

  const handleSubmit = async (e: React.FormEvent, status: 'draft' | 'active' = 'draft') => {
    e.preventDefault()
    const data = dataMode === 'template' && selectedTemplate
      ? { ...selectedTemplate.defaultData, ...jsonData }
      : jsonData

    const frequency = showOnce
      ? { maxPerDevice: 1, windowHours: 0 }
      : { maxPerDevice: 9999, windowHours: 0 }

    if (editing) {
      await updateInsight.mutateAsync({ ...form, data, funnelId: funnelId || undefined, frequency, gclDataStep: gclDataStep ?? undefined })
    } else {
      await createInsight.mutateAsync({ ...form, data, funnelId: funnelId || undefined, status, frequency, gclDataStep: gclDataStep ?? undefined })
    }
    onDone()
  }

  const isPending = editing ? updateInsight.isPending : createInsight.isPending
  const isError = editing ? updateInsight.isError : createInsight.isError
  const errorMsg = editing ? updateInsight.error?.message : createInsight.error?.message
  const targetType = (form.target as InsightTarget)?.type ?? 'all'

  const selectedFunnel = funnels.find((f) => f.id === funnelId)
  const gclSteps = selectedFunnel?.steps.filter((s) => s.source === 'gcl') ?? []
  const activeGclStep = gclDataStep != null
    ? gclSteps.find((s) => s.order === gclDataStep) ?? gclSteps[gclSteps.length - 1]
    : gclSteps[gclSteps.length - 1]
  const gclHintFields = extractGclFields(activeGclStep?.gcl?.expression ?? '')
  const activeQueryId = activeGclStep?.gcl?.queryId

  const { data: latestHit } = useLatestGclQueryHit(appId, activeQueryId)
  const latestHitFields = useMemo(() => {
    if (!latestHit?.eventData) return {}
    return flattenObj(latestHit.eventData as Record<string, unknown>)
  }, [latestHit])

  return (
    <form onSubmit={handleSubmit} className="space-y-5 p-5 bg-white rounded-xl border border-gray-200 shadow-sm mb-6">
      <h2 className="font-semibold text-gray-800">{editing ? 'Insight Düzenle' : 'Yeni Insight'}</h2>

      {/* Funnel bağlantısı */}
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Funnel
          <span className="ml-1 text-gray-400 font-normal">(opsiyonel — seçilirse funnel tamamlanınca otomatik tetiklenir)</span>
        </label>
        <select
          value={funnelId}
          onChange={(e) => setFunnelId(e.target.value)}
          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="">— Funnel'a bağlama, manuel gönder —</option>
          {funnels.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} {f.isActive ? '(aktif)' : '(pasif)'}
            </option>
          ))}
        </select>
        {funnelId && (
          <p className="text-xs text-indigo-500 mt-1">
            Bu funnel tamamlanınca insight otomatik push edilir. Manuel "Gönder" butonu çalışmaz.
          </p>
        )}
      </div>

      {/* Gösterim sıklığı */}
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-2">Gösterim Sıklığı</label>
        <div className="flex gap-3">
          <label className={`flex-1 flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${showOnce ? 'border-indigo-400 bg-indigo-50' : 'border-gray-200 hover:border-gray-300'}`}>
            <input type="radio" name="frequency" checked={showOnce} onChange={() => setShowOnce(true)} className="accent-indigo-600" />
            <div>
              <p className="text-sm font-medium text-gray-800">1 kez göster</p>
              <p className="text-xs text-gray-400">Cihaz başına bir kez, bir daha gösterilmez</p>
            </div>
          </label>
          <label className={`flex-1 flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${!showOnce ? 'border-indigo-400 bg-indigo-50' : 'border-gray-200 hover:border-gray-300'}`}>
            <input type="radio" name="frequency" checked={!showOnce} onChange={() => setShowOnce(false)} className="accent-indigo-600" />
            <div>
              <p className="text-sm font-medium text-gray-800">Her seferinde göster</p>
              <p className="text-xs text-gray-400">Funnel her tamamlandığında tekrar göster</p>
            </div>
          </label>
        </div>
      </div>

      {/* GCL data step selector — shown when selected funnel has GCL steps */}
      {gclSteps.length > 0 && (
        <GclDataPanel
          gclSteps={gclSteps}
          gclDataStep={gclDataStep}
          onStepChange={setGclDataStep}
          gclHintFields={gclHintFields}
          latestHit={latestHit ?? null}
          latestHitFields={latestHitFields}
        />
      )}

      {/* Title + Body */}
      <div className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Başlık *</label>
          <input
            required
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Özel fırsat!"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Mesaj</label>
          <textarea
            value={form.body ?? ''}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            placeholder="Bugün %20 indirim"
            rows={3}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
          />
        </div>
      </div>

      {/* Target Screens — multi-select search */}
      <TargetScreenPicker
        screens={registeredScreens}
        selected={form.targetScreens ?? []}
        onChange={(screens) => setForm({ ...form, targetScreens: screens })}
      />

      {/* Display + Action */}
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Görünüm</label>
          <div className="flex gap-3 mt-1">
            {(['banner', 'modal', 'toast'] as const).map((s) => (
              <label key={s} className="flex items-center gap-1.5 text-sm cursor-pointer">
                <input
                  type="radio"
                  name="style"
                  checked={(form.display as InsightDisplay)?.style === s}
                  onChange={() => setForm({ ...form, display: { ...(form.display as InsightDisplay), style: s } })}
                />
                {s}
              </label>
            ))}
          </div>
          {(form.display as InsightDisplay)?.style !== 'modal' && <div className="mt-2">
            <label className="block text-xs text-gray-500 mb-1">Gösterim Süresi</label>
            <div className="flex gap-2 flex-wrap mb-1">
                      {[3000, 5000, 8000, 15000].map((ms) => (
                <button
                  key={ms}
                  type="button"
                  onClick={() => setForm({ ...form, display: { ...(form.display as InsightDisplay), duration_ms: ms } })}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                    (form.display as InsightDisplay)?.duration_ms === ms
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'border-gray-300 text-gray-600 hover:border-indigo-400'
                  }`}
                >
                  {ms / 1000}s
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1000}
                max={60000}
                step={500}
                value={(form.display as InsightDisplay)?.duration_ms ?? 5000}
                onChange={(e) =>
                  setForm({ ...form, display: { ...(form.display as InsightDisplay), duration_ms: Number(e.target.value) } })
                }
                className="w-32 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <span className="text-xs text-gray-400">ms (özel süre)</span>
            </div>
          </div>}
        </div>
        <ActionSection
          action={(form.action as InsightAction) ?? { type: 'dismiss' }}
          deeplinkPages={deeplinkPages}
          targetScreens={form.targetScreens ?? []}
          members={members}
          onChange={(action) => setForm({ ...form, action })}
        />
      </div>

      {/* Target */}
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">Hedef</label>
        <p className="text-xs text-gray-500 mb-2">
          Yalnız <strong>elle gönderimde</strong> geçerlidir. Bu insight bir funnel tarafından
          tetikleniyorsa hedefleme funnel'ın kendi filtresinden yapılır.
        </p>
        <div className="flex gap-4 flex-wrap">
          {([
            { value: 'all', label: 'Tüm cihazlar' },
            { value: 'platform', label: 'Platform' },
            { value: 'device', label: 'Cihaz ID' },
            { value: 'filter', label: 'Sürüm ölçütü' },
          ] as const).map(({ value, label }) => (
            <label key={value} className="flex items-center gap-1.5 text-sm cursor-pointer">
              <input
                type="radio"
                name="target"
                checked={targetType === value}
                onChange={() =>
                  setForm({
                    ...form,
                    target: (value === 'filter'
                      ? { type: 'filter', filter: { appVersionOp: '<', appVersion: '' } }
                      : { type: value }) as InsightTarget,
                  })
                }
              />
              {label}
            </label>
          ))}
        </div>

        {targetType === 'platform' && (
          <select
            value={(form.target as { type: 'platform'; platform?: string })?.platform ?? 'ios'}
            onChange={(e) => setForm({ ...form, target: { type: 'platform', platform: e.target.value as 'ios' | 'android' } })}
            className="mt-2 w-48 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ios">iOS</option>
            <option value="android">Android</option>
          </select>
        )}

        {targetType === 'device' && (
          <input
            value={(form.target as { type: 'device'; device_id?: string })?.device_id ?? ''}
            onChange={(e) => setForm({ ...form, target: { type: 'device', device_id: e.target.value } })}
            placeholder="Device ID (UUID)"
            className="mt-2 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        )}

        {targetType === 'filter' && (() => {
          const f = (form.target as { type: 'filter'; filter?: InsightDeviceFilter })?.filter ?? {}
          const patch = (next: Partial<InsightDeviceFilter>) =>
            setForm({ ...form, target: { type: 'filter', filter: { ...f, ...next } } })
          return (
            <div className="mt-2 space-y-2">
              <div className="flex gap-2 items-center flex-wrap">
                <span className="text-sm text-gray-600 w-24">App sürümü</span>
                <select
                  value={f.appVersionOp ?? '<'}
                  onChange={(e) => patch({ appVersionOp: e.target.value as VersionOp })}
                  className="w-44 border border-gray-300 rounded-lg px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="=">eşit</option>
                  <option value="!=">eşit değil</option>
                  <option value="<">altında</option>
                  <option value="<=">altında veya eşit</option>
                  <option value=">">üstünde</option>
                  <option value=">=">üstünde veya eşit</option>
                </select>
                <input
                  value={f.appVersion ?? ''}
                  onChange={(e) => patch({ appVersion: e.target.value })}
                  placeholder="3.9.1"
                  className="w-32 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex gap-2 items-center flex-wrap">
                <span className="text-sm text-gray-600 w-24">Platform</span>
                <select
                  value={f.platform ?? ''}
                  onChange={(e) => patch({ platform: (e.target.value || undefined) as 'ios' | 'android' | undefined })}
                  className="w-44 border border-gray-300 rounded-lg px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">farketmez</option>
                  <option value="ios">iOS</option>
                  <option value="android">Android</option>
                </select>
              </div>

              <p className="text-xs text-gray-500">
                Sürümler parça parça sayısal karşılaştırılır — 3.10.0, 3.9.0'dan büyüktür.
                Boş bırakılan ölçüt uygulanmaz.
              </p>
            </div>
          )
        })()}
      </div>

      {/* Data Payload */}
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-2">Data Payload</label>
        <div className="flex gap-4 mb-3">
          <label className="flex items-center gap-1.5 text-sm cursor-pointer">
            <input type="radio" name="dataMode" checked={dataMode === 'template'} onChange={() => setDataMode('template')} />
            Template seç
          </label>
          <label className="flex items-center gap-1.5 text-sm cursor-pointer">
            <input type="radio" name="dataMode" checked={dataMode === 'manual'} onChange={() => setDataMode('manual')} />
            Manuel gir
          </label>
        </div>

        {dataMode === 'template' ? (
          <div className="space-y-3">
            <select
              value={form.templateId ?? ''}
              onChange={(e) => handleTemplateSelect(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">— Template seç —</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.platforms.length ? ` (${t.platforms.join(', ')})` : ''}
                </option>
              ))}
            </select>
            {selectedTemplate && (
              <>
                <p className="text-xs text-gray-500">Değerleri düzenleyebilirsin:</p>
                <JsonEditor value={jsonData} onChange={setJsonData} />
              </>
            )}
          </div>
        ) : (
          <JsonEditor value={jsonData} onChange={setJsonData} />
        )}
      </div>

      <div className="flex gap-2 flex-wrap">
        {editing ? (
          <button
            type="button"
            onClick={(e) => handleSubmit(e as unknown as React.FormEvent)}
            disabled={isPending || !form.title}
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50"
          >
            {isPending ? 'Kaydediliyor…' : 'Güncelle'}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={(e) => handleSubmit(e as unknown as React.FormEvent, 'active')}
              disabled={isPending || !form.title}
              className="px-4 py-2 bg-green-600 text-white text-sm font-medium rounded-lg hover:bg-green-700 disabled:opacity-50"
            >
              {isPending ? 'Kaydediliyor…' : '✓ Kaydet ve Aktifleştir'}
            </button>
            <button
              type="button"
              onClick={(e) => handleSubmit(e as unknown as React.FormEvent, 'draft')}
              disabled={isPending}
              className="px-4 py-2 bg-gray-200 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-300 disabled:opacity-50"
            >
              Taslak Kaydet
            </button>
          </>
        )}
        <button type="button" onClick={onDone} className="px-4 py-2 text-gray-500 text-sm hover:text-gray-700">
          İptal
        </button>
      </div>
      {funnelId && !editing && (
        <p className="text-xs text-amber-600">
          ⚠️ Funnel bağlı — "Aktifleştir" seçilmezse funnel tetiklendiğinde insight gönderilmez.
        </p>
      )}
      {isError && <p className="text-xs text-red-600">{errorMsg}</p>}
    </form>
  )
}

// ── Insight Card ──────────────────────────────────────────────────────────────

function InsightCard({
  insight,
  appId,
  templates,
  funnels,
  deeplinkPages,
  onDelete,
}: {
  insight: Insight
  appId: string
  templates: PayloadTemplate[]
  funnels: { id: string; name: string }[]
  deeplinkPages: DeeplinkPage[]
  onDelete: () => void
}) {
  const sendInsight = useSendInsight(appId)
  const updateInsight = useUpdateInsight(appId, insight.id)
  const [sent, setSent] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState(false)

  const isOnce = (insight.frequency as { maxPerDevice: number })?.maxPerDevice === 1
  const handleToggleFrequency = () => {
    const frequency = isOnce
      ? { maxPerDevice: 9999, windowHours: 0 }
      : { maxPerDevice: 1, windowHours: 0 }
    updateInsight.mutate({ frequency })
  }

  const handleSend = async () => {
    if (!confirm(`"${insight.title}" gönderilsin mi?`)) return
    const result = await sendInsight.mutateAsync(insight.id)
    setSent(result.sent)
  }

  const display = insight.display as InsightDisplay | Record<string, never>
  const action = insight.action as InsightAction
  const target = insight.target as InsightTarget
  const hasData = Object.keys(insight.data).length > 0

  if (editing) {
    return (
      <div className="bg-white rounded-xl border border-indigo-300 shadow-sm">
        <InsightForm
          appId={appId}
          templates={templates}
          editing={insight}
          onDone={() => setEditing(false)}
        />
      </div>
    )
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-semibold text-gray-900">{insight.title}</p>
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
              insight.status === 'active'  ? 'bg-green-50 text-green-700' :
              insight.status === 'sent'    ? 'bg-blue-50 text-blue-700' :
              insight.status === 'paused'  ? 'bg-orange-50 text-orange-700' :
                                             'bg-gray-100 text-gray-500'
            }`}>
              {insight.status}
            </span>
            {'style' in display && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                {display.style}
                {'duration_ms' in display && display.duration_ms ? ` · ${display.duration_ms / 1000}s` : ''}
              </span>
            )}
          </div>
          {insight.body && <p className="text-sm text-gray-500 mt-1">{insight.body}</p>}
          {insight.funnelId && (
            <p className="text-xs text-purple-500 mt-1">
              🔀 {funnels.find(f => f.id === insight.funnelId)?.name ?? insight.funnelId}
            </p>
          )}
          {insight.targetScreens?.length > 0 && (
            <p className="text-xs text-indigo-500 mt-1 font-mono">
              📍 {insight.targetScreens.join(', ')}
            </p>
          )}
          {'type' in action && action.type !== 'dismiss' && (
            <p className="text-xs text-teal-600 mt-1">
              {action.type === 'redirect'
                ? `↪ ${deeplinkPages.find((p) => p.pageCode === (action as InsightAction).page)?.name ?? `Sayfa ${(action as InsightAction).page}`}`
                : action.type === 'url'
                ? `↗ ${(action as InsightAction).url ?? ''}`
                : `⚡ ${(action as InsightAction).url ?? ''}`}
            </p>
          )}
          <p className="text-xs text-gray-400 mt-1">
            Hedef: <span className="font-medium">{
              target.type === 'all' ? 'Tüm cihazlar' :
              target.type === 'filter' ? (() => {
                const f = (target as { type: 'filter'; filter?: InsightDeviceFilter }).filter ?? {}
                const parts: string[] = []
                if (f.appVersion) parts.push(`sürüm ${f.appVersionOp ?? ''} ${f.appVersion}`.trim())
                if (f.platform) parts.push(f.platform)
                return parts.length ? parts.join(' · ') : 'Sürüm ölçütü (boş)'
              })() :
              target.type === 'platform' ? `Platform: ${(target as { type: 'platform'; platform: string }).platform}` :
              target.type === 'device' ? 'Belirli cihaz' : 'Çoklu cihaz'
            }</span>
            {' · '}
            <button
              onClick={handleToggleFrequency}
              disabled={updateInsight.isPending}
              className="font-medium underline decoration-dotted hover:text-indigo-600 disabled:opacity-50"
              title="Tıkla: frekansı değiştir"
            >
              {isOnce ? '1 kez/cihaz' : 'Her seferinde'}
            </button>
            {' · '}Oluşturuldu: {new Date(insight.createdAt).toLocaleDateString('tr-TR')}
            {insight.sentAt && <span> · {new Date(insight.sentAt).toLocaleString('tr-TR')}</span>}
          </p>
        </div>
        <div className="flex gap-2 shrink-0 flex-wrap justify-end">
          {hasData && (
            <button
              onClick={() => setExpanded(!expanded)}
              className="text-xs text-gray-400 hover:text-indigo-600 px-2 py-1 rounded hover:bg-gray-100"
            >
              {expanded ? 'Gizle' : 'Data'}
            </button>
          )}
          <button
            onClick={() => setEditing(true)}
            className="text-xs text-gray-400 hover:text-indigo-600 px-2 py-1 rounded hover:bg-gray-100"
          >
            Düzenle
          </button>
          {insight.status === 'draft' && (
            <button
              onClick={() => updateInsight.mutate({ status: 'active' })}
              disabled={updateInsight.isPending}
              className="text-xs bg-green-600 text-white px-3 py-1.5 rounded-lg hover:bg-green-700 disabled:opacity-50"
            >
              Aktifleştir
            </button>
          )}
          {insight.status === 'active' && (
            <button
              onClick={() => updateInsight.mutate({ status: 'paused' })}
              disabled={updateInsight.isPending}
              className="text-xs bg-orange-50 text-orange-600 px-3 py-1.5 rounded-lg hover:bg-orange-100 disabled:opacity-50"
            >
              Duraklat
            </button>
          )}
          {insight.status === 'paused' && (
            <button
              onClick={() => updateInsight.mutate({ status: 'active' })}
              disabled={updateInsight.isPending}
              className="text-xs bg-green-50 text-green-600 px-3 py-1.5 rounded-lg hover:bg-green-100 disabled:opacity-50"
            >
              Devam Et
            </button>
          )}
          {insight.status === 'active' && !insight.funnelId && (
            <button
              onClick={handleSend}
              disabled={sendInsight.isPending}
              className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
            >
              {sendInsight.isPending ? '…' : 'Manuel Gönder'}
            </button>
          )}
          {insight.status !== 'sent' && (
            <button onClick={onDelete} className="text-xs text-gray-400 hover:text-red-500 px-2 py-1 rounded hover:bg-gray-100">
              Sil
            </button>
          )}
        </div>
      </div>

      {sent !== null && (
        <p className="mt-2 text-xs text-green-600">✓ {sent} cihaza gönderildi</p>
      )}

      {expanded && hasData && (
        <div className="mt-3 pt-3 border-t border-gray-100">
          <p className="text-xs font-medium text-gray-500 mb-1">Data Payload</p>
          <pre className="bg-gray-50 rounded-lg p-3 text-xs font-mono text-gray-600 overflow-auto max-h-40">
            {JSON.stringify(insight.data, null, 2)}
          </pre>
        </div>
      )}
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function InsightsPage() {
  const { id: appId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { data: app } = useApp(appId!)
  const { data: insights, isLoading } = useInsights(appId!)
  const { data: templates = [] } = useTemplates(appId!)
  const { data: funnels = [] } = useFunnels(appId!)
  const { data: deeplinkPages = [] } = useDeeplinkPages(appId!)
  const deleteInsight = useDeleteInsight(appId!)

  const [showCreate, setShowCreate] = useState(false)

  return (
    <div className="p-8 max-w-3xl">
      <button onClick={() => navigate(`/apps/${appId}`)} className="text-sm text-indigo-600 hover:underline mb-6 inline-flex items-center gap-1">
        ← {app?.name ?? 'App'}
      </button>

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Insights</h1>
          <p className="text-sm text-gray-500 mt-0.5">{insights?.length ?? 0} insight</p>
        </div>
        {!showCreate && (
          <button
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            + Yeni Insight
          </button>
        )}
      </div>

      {showCreate && (
        <InsightForm
          appId={appId!}
          templates={templates}
          onDone={() => setShowCreate(false)}
        />
      )}

      {isLoading ? (
        <div className="text-gray-400 text-sm">Yükleniyor…</div>
      ) : insights?.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400 text-sm shadow-sm">
          Henüz insight yok.
        </div>
      ) : (
        <div className="space-y-4">
          {insights?.map((insight) => (
            <InsightCard
              key={insight.id}
              insight={insight}
              appId={appId!}
              templates={templates}
              funnels={funnels}
              deeplinkPages={deeplinkPages}
              onDelete={() => {
                if (confirm(`"${insight.title}" silinsin mi?`)) deleteInsight.mutate(insight.id)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
