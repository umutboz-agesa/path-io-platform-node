import { useMemo, useState } from 'react'
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  closestCenter,
} from '@dnd-kit/core'
import type { DragEndEvent, DragOverEvent, DragStartEvent } from '@dnd-kit/core'
import {
  SortableContext,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable'
import type { Screen, Funnel, FunnelStep, CreateFunnelInput, FunnelTargetFilter, Device, VersionOp } from '../../types/api'
import { useCreateFunnel, useUpdateFunnel } from '../../api/funnels'
import { useGclQueries } from '../../api/gclQueries'
import { useDevices } from '../../api/devices'
import {
  deviceModelDetail,
  deviceModelName,
  isRecentlyActive,
  relativeTime,
} from '../../utils/device'
import { ScreenPalette } from './ScreenPalette'
import { StepCard } from './StepCard'

interface Props {
  appId: string
  screens: Screen[]
  funnel: Funnel | null
  onSave: (input: CreateFunnelInput) => void
  onClose: () => void
}

function makeStep(screen: string, order: number): FunnelStep {
  return { order, source: 'sdk', screen, matchType: 'exact' }
}

function makeGclStep(order: number): FunnelStep {
  return { order, source: 'gcl', gcl: {} }
}

export function FunnelBuilder({ appId, screens, funnel, onSave, onClose }: Props) {
  const createFunnel = useCreateFunnel(appId)
  const updateFunnel = useUpdateFunnel(appId, funnel?.id ?? '')
  const { data: gclQueries = [] } = useGclQueries(appId)

  const [name, setName] = useState(funnel?.name ?? '')
  const [steps, setSteps] = useState<FunnelStep[]>(
    funnel?.steps.map((s, i) => ({ ...s, order: i + 1 })) ?? [],
  )
  const [globalTimeoutMs, setGlobalTimeoutMs] = useState(funnel?.globalTimeoutMs ?? 1_800_000)
  const [targetFilter, setTargetFilter] = useState<FunnelTargetFilter>(funnel?.targetFilter ?? {})
  const [triggerMode, setTriggerMode] = useState<'session_once' | 'screen_visit'>(
    funnel?.triggerMode ?? 'session_once',
  )
  const [startsAt, setStartsAt] = useState<string>(
    funnel?.startsAt ? funnel.startsAt.slice(0, 16) : '',
  )
  const [expiresAt, setExpiresAt] = useState<string>(
    funnel?.expiresAt ? funnel.expiresAt.slice(0, 16) : '',
  )
  const [selectedStep, setSelectedStep] = useState<number | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  // ─── Drag handlers ──────────────────────────────────────────────────────────

  const handleDragStart = (e: DragStartEvent) => {
    setActiveId(String(e.active.id))
  }

  const handleDragEnd = (e: DragEndEvent) => {
    setActiveId(null)
    const { active, over } = e
    if (!over) return

    const activeIdStr = String(active.id)

    // Sürüklenen eleman palette'ten mi geliyor?
    if (activeIdStr.startsWith('palette-')) {
      const screenName = activeIdStr.replace('palette-', '')
      const newStep = makeStep(screenName, steps.length + 1)
      const newSteps = [...steps, newStep].map((s, i) => ({ ...s, order: i + 1 }))
      setSteps(newSteps)
      return
    }

    // Sıralama
    const oldIdx = steps.findIndex((_, i) => `step-${i}` === activeIdStr)
    const newIdx = steps.findIndex((_, i) => `step-${i}` === String(over.id))

    if (oldIdx !== -1 && newIdx !== -1 && oldIdx !== newIdx) {
      const reordered = arrayMove(steps, oldIdx, newIdx).map((s, i) => ({ ...s, order: i + 1 }))
      setSteps(reordered)
    }
  }

  const handleDragOver = (_e: DragOverEvent) => {}

  // ─── Step ops ───────────────────────────────────────────────────────────────

  const addScreenFromPalette = (screenName: string) => {
    const newStep = makeStep(screenName, steps.length + 1)
    setSteps((prev) => [...prev, newStep])
  }

  const addGclStep = () => {
    const newStep = makeGclStep(steps.length + 1)
    setSteps((prev) => [...prev, newStep])
    setSelectedStep(steps.length)
  }

  const removeStep = (idx: number) => {
    const updated = steps.filter((_, i) => i !== idx).map((s, i) => ({ ...s, order: i + 1 }))
    setSteps(updated)
    if (selectedStep === idx) setSelectedStep(null)
  }

  const updateStep = (idx: number, patch: Partial<FunnelStep>) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)))
  }

  // ─── Save ────────────────────────────────────────────────────────────────────

  const handleSave = async () => {
    if (!name.trim()) { setError('Funnel adı gerekli'); return }
    if (steps.length < 1) { setError('En az 1 adım gerekli'); return }
    setError('')
    setSaving(true)

    const input: CreateFunnelInput = {
      name: name.trim(),
      steps: steps.map((s, i) => {
        const step = { ...s, order: i + 1 }
        // Strip empty-string queryId so Zod uuid() validation doesn't reject it
        if (step.gcl && step.gcl.queryId === '') delete step.gcl.queryId
        return step
      }),
      globalTimeoutMs,
      targetFilter,
      triggerMode,
      startsAt: startsAt ? new Date(startsAt).toISOString() : null,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    }

    try {
      if (funnel) {
        await updateFunnel.mutateAsync(input)
      } else {
        await createFunnel.mutateAsync(input)
      }
      onSave(input)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Kaydetme hatası')
    } finally {
      setSaving(false)
    }
  }

  const activeScreen = activeId?.startsWith('palette-') ? activeId.replace('palette-', '') : null

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />

      {/* Panel */}
      <div className="relative ml-auto w-full max-w-5xl h-full bg-gray-50 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-gray-200">
          <div>
            <h2 className="text-lg font-bold text-gray-900">{funnel ? 'Funnel Düzenle' : 'Yeni Funnel'}</h2>
            <p className="text-xs text-gray-400 mt-0.5">Ekranları sürükleyerek akış oluştur</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl font-bold">✕</button>
        </div>

        <div className="flex-1 flex overflow-hidden">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
          >
            {/* Left: Screen Palette */}
            <ScreenPalette screens={screens} onAdd={addScreenFromPalette} />

            {/* Right: Builder */}
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* Funnel name */}
              <div className="px-6 pt-5 pb-3 bg-white border-b border-gray-100">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Funnel adı (ör: Checkout Flow)"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex-1 flex overflow-hidden">
                {/* Steps area */}
                <div className="flex-1 overflow-y-auto px-6 py-4">
                  <SortableContext
                    items={steps.map((_, i) => `step-${i}`)}
                    strategy={verticalListSortingStrategy}
                  >
                    {steps.length === 0 ? (
                      <div className="border-2 border-dashed border-gray-300 rounded-xl p-10 text-center text-gray-400 text-sm">
                        Sol panelden ekranları buraya sürükle veya tıkla
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {steps.map((step, idx) => (
                          <StepCard
                            key={`step-${idx}`}
                            id={`step-${idx}`}
                            step={step}
                            index={idx}
                            isSelected={selectedStep === idx}
                            onSelect={() => setSelectedStep(selectedStep === idx ? null : idx)}
                            onRemove={() => removeStep(idx)}
                            onChange={(patch) => updateStep(idx, patch)}
                          />
                        ))}
                      </div>
                    )}
                  </SortableContext>

                  {/* GCL step button */}
                  <button
                    onClick={addGclStep}
                    className="mt-3 w-full flex items-center justify-center gap-2 px-3 py-2 border border-dashed border-purple-300 rounded-xl text-sm text-purple-600 hover:bg-purple-50 transition-colors"
                  >
                    <span className="text-base">☁️</span> GCL Event Adımı Ekle
                  </button>
                </div>

                {/* Right config panel — selected step */}
                {selectedStep !== null && steps[selectedStep] && (
                  <StepConfigPanel
                    step={steps[selectedStep]}
                    onChange={(patch) => updateStep(selectedStep, patch)}
                    onClose={() => setSelectedStep(null)}
                    gclQueries={gclQueries}
                  />
                )}
              </div>
            </div>

            <DragOverlay>
              {activeScreen && (
                <div className="px-3 py-2 bg-indigo-600 text-white text-sm rounded-lg shadow-lg opacity-90">
                  {activeScreen}
                </div>
              )}
            </DragOverlay>
          </DndContext>
        </div>

        {/* Footer: filters + save */}
        <div className="bg-white border-t border-gray-200 px-6 py-4 space-y-4">
          <FilterPanel
            filter={targetFilter}
            onChange={setTargetFilter}
            timeoutMs={globalTimeoutMs}
            onTimeoutChange={setGlobalTimeoutMs}
            triggerMode={triggerMode}
            onTriggerModeChange={setTriggerMode}
            startsAt={startsAt}
            onStartsAtChange={setStartsAt}
            expiresAt={expiresAt}
            onExpiresAtChange={setExpiresAt}
            appId={appId}
            hasGclStep={steps.some((s) => s.source === 'gcl')}
          />

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex justify-end gap-3">
            <button onClick={onClose} className="px-4 py-2 text-sm text-gray-600 hover:text-gray-900">
              İptal
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Kaydediliyor…' : funnel ? 'Güncelle' : 'Oluştur'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function FilterPanel({
  filter,
  onChange,
  timeoutMs,
  onTimeoutChange,
  triggerMode,
  onTriggerModeChange,
  startsAt,
  onStartsAtChange,
  expiresAt,
  onExpiresAtChange,
  appId,
  hasGclStep,
}: {
  filter: FunnelTargetFilter
  onChange: (f: FunnelTargetFilter) => void
  timeoutMs: number
  onTimeoutChange: (ms: number) => void
  triggerMode: 'session_once' | 'screen_visit'
  onTriggerModeChange: (v: 'session_once' | 'screen_visit') => void
  startsAt: string
  onStartsAtChange: (v: string) => void
  expiresAt: string
  onExpiresAtChange: (v: string) => void
  appId: string
  hasGclStep: boolean
}) {
  const expr = filter.filterExpression ?? ''
  const hasExpr = expr.trim().length > 0

  const { data: devices = [] } = useDevices(appId)
  const selectedDeviceIds = filter.deviceIds ?? []
  const [deviceOpen, setDeviceOpen] = useState(false)
  const [deviceSearch, setDeviceSearch] = useState('')

  // Seçili cihazlar ve son görülenler en üstte: test cihazını aramadan bulabilmek için.
  const sortedDevices = useMemo(() => {
    const selected = new Set(selectedDeviceIds)
    return [...devices].sort((a: Device, b: Device) => {
      const bySelection = Number(selected.has(b.deviceId)) - Number(selected.has(a.deviceId))
      if (bySelection !== 0) {
        return bySelection
      }
      return new Date(b.lastSeen ?? 0).getTime() - new Date(a.lastSeen ?? 0).getTime()
    })
  }, [devices, selectedDeviceIds])

  // Arama modele, pazarlama adına, ID'ye ve sürümlere birden bakar — operatör hangisini
  // hatırlıyorsa onunla bulsun.
  const filteredDevices = useMemo(() => {
    const term = deviceSearch.trim().toLowerCase()
    if (!term) {
      return sortedDevices
    }
    return sortedDevices.filter((d: Device) =>
      [
        d.deviceId,
        d.model,
        deviceModelName(d.model, d.platform),
        d.appVersion,
        d.osVersion,
        d.platform,
      ]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(term)),
    )
  }, [sortedDevices, deviceSearch])

  const toggleDevice = (deviceId: string) => {
    const next = selectedDeviceIds.includes(deviceId)
      ? selectedDeviceIds.filter((id) => id !== deviceId)
      : [...selectedDeviceIds, deviceId]
    onChange({ ...filter, deviceIds: next.length ? next : undefined })
  }

  return (
    <div className="space-y-3">
      {/* ── Platform selector ─────────────────────────────────────────────── */}
      <div className="flex items-center gap-3">
        <label className="text-xs font-medium text-gray-500 shrink-0">Platform</label>
        <div className="flex rounded-lg border border-gray-200 overflow-hidden text-xs">
          {(['', 'ios', 'android'] as const).map((p) => (
            <button
              key={p || 'all'}
              onClick={() => onChange({ ...filter, platform: p || undefined })}
              className={`px-3 py-1.5 font-medium transition-colors ${
                (filter.platform ?? '') === p
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              {p === '' ? 'Tümü' : p === 'ios' ? 'iOS' : 'Android'}
            </button>
          ))}
        </div>
      </div>

      {/* ── Sürüm ölçütü ──────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 flex-wrap">
        <label className="text-xs font-medium text-gray-500 shrink-0">App sürümü</label>
        <select
          value={filter.appVersionOp ?? ''}
          onChange={(e) => {
            const op = (e.target.value || undefined) as VersionOp | undefined
            onChange({ ...filter, appVersionOp: op, appVersion: op ? filter.appVersion : filter.appVersion })
          }}
          className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          {/* Boş operatör backend'de TAM EŞİTLİK demek (StepMatcher.versionCriterionMatches).
              "ile başlayan" yazıyordu — önek karşılaştırması hiçbir katmanda yok. */}
          <option value="">eşit (varsayılan)</option>
          <option value="=">eşit</option>
          <option value="!=">eşit değil</option>
          <option value="<">altında</option>
          <option value="<=">altında veya eşit</option>
          <option value=">">üstünde</option>
          <option value=">=">üstünde veya eşit</option>
        </select>
        <input
          value={filter.appVersion ?? ''}
          onChange={(e) => onChange({ ...filter, appVersion: e.target.value || undefined })}
          placeholder="3.9.0"
          className="w-28 border border-gray-300 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        {filter.appVersion && (
          <button
            type="button"
            onClick={() => onChange({ ...filter, appVersion: undefined, appVersionOp: undefined })}
            className="text-xs text-gray-400 hover:text-red-400"
          >
            Temizle
          </button>
        )}
      </div>

      {hasExpr && filter.appVersion && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          Aşağıdaki sorgu ifadesi doluyken <strong>yalnız o</strong> uygulanır — buradaki sürüm
          ölçütü yok sayılır. Sürüm koşulunu ifadeye yazın: <code>appVersion &lt; "3.9.0"</code>
        </p>
      )}

      {/* ── Device picker ─────────────────────────────────────────────────── */}
      <div className="border border-gray-200 rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => setDeviceOpen((v) => !v)}
          className="w-full flex items-center justify-between px-3 py-2 bg-gray-50 hover:bg-gray-100 transition-colors text-left"
        >
          <span className="text-xs font-medium text-gray-600">Cihaz Listesi</span>
          <span className="text-xs text-gray-400">
            {selectedDeviceIds.length > 0
              ? `${selectedDeviceIds.length} cihaz seçili`
              : `Tümü (${devices.length} cihaz)`}
            <span className="ml-1">{deviceOpen ? '▲' : '▼'}</span>
          </span>
        </button>

        {deviceOpen && (
          <div className="border-t border-gray-200">
            <div className="px-3 py-2">
              <input
                type="text"
                value={deviceSearch}
                onChange={(e) => setDeviceSearch(e.target.value)}
                placeholder="Cihaz ara (model, ID, sürüm)…"
                className="w-full border border-gray-300 rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-400"
              />
            </div>

            {selectedDeviceIds.length > 0 && (
              <div className="px-3 pb-2">
                <button
                  type="button"
                  onClick={() => onChange({ ...filter, deviceIds: undefined })}
                  className="text-xs text-red-400 hover:text-red-600"
                >
                  Seçimi temizle
                </button>
              </div>
            )}

            <div className="max-h-48 overflow-y-auto divide-y divide-gray-100">
              {filteredDevices.length === 0 ? (
                <p className="px-3 py-3 text-xs text-gray-400 text-center">Cihaz bulunamadı</p>
              ) : (
                filteredDevices.map((device: Device) => {
                  const checked = selectedDeviceIds.includes(device.deviceId)
                  const modelName = deviceModelName(device.model, device.platform)
                  const modelDetail = deviceModelDetail(device.model)
                  const active = isRecentlyActive(device.lastSeen)
                  return (
                    <label
                      key={device.deviceId}
                      className="flex items-start gap-2 px-3 py-2 hover:bg-gray-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDevice(device.deviceId)}
                        className="mt-0.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span
                        className={`text-xs px-1.5 py-0.5 rounded font-medium shrink-0 ${
                          device.platform === 'ios'
                            ? 'bg-blue-50 text-blue-600'
                            : 'bg-green-50 text-green-600'
                        }`}
                      >
                        {device.platform === 'ios' ? 'iOS' : 'Android'}
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          {active && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                              title="Son 15 dakikada görüldü"
                            />
                          )}
                          <span className="text-xs text-gray-800 font-medium truncate">
                            {modelName}
                          </span>
                          {modelDetail && (
                            <span className="text-[10px] text-gray-400 font-mono truncate">
                              {modelDetail}
                            </span>
                          )}
                        </span>
                        <span className="flex items-center gap-2 text-[11px] text-gray-400">
                          <span className="font-mono truncate">{device.deviceId.slice(0, 8)}…</span>
                          {device.appVersion && <span>uyg. {device.appVersion}</span>}
                          {device.osVersion && <span>OS {device.osVersion}</span>}
                        </span>
                      </span>

                      <span
                        className={`text-[11px] shrink-0 ml-auto ${
                          active ? 'text-emerald-600' : 'text-gray-400'
                        }`}
                      >
                        {relativeTime(device.lastSeen)}
                      </span>
                    </label>
                  )
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── Query filter — only relevant for GCL funnels ─────────────────── */}
      {hasGclStep && (
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-medium text-gray-500">Cihaz Filtresi (Query)</label>
            <span className="text-xs text-gray-400">
              Alanlar: <code className="bg-gray-100 px-1 rounded">platform</code>{' '}
              <code className="bg-gray-100 px-1 rounded">appVersion</code>{' '}
              <code className="bg-gray-100 px-1 rounded">osVersion</code>{' '}
              <code className="bg-gray-100 px-1 rounded">model</code>{' '}
              · Operatörler: <code className="bg-gray-100 px-1 rounded">= != &gt; &gt;= &lt; &lt;=</code>
            </span>
          </div>
          <div className="relative">
            <textarea
              rows={2}
              value={expr}
              onChange={(e) => onChange({ ...filter, filterExpression: e.target.value || undefined })}
              placeholder={`platform = "ios" AND appVersion >= "3.6.0"\nplatform = "android" OR osVersion >= "14"`}
              spellCheck={false}
              className={`w-full border rounded-lg px-3 py-2 text-sm font-mono resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                hasExpr ? 'border-indigo-300 bg-indigo-50/30' : 'border-gray-300'
              }`}
            />
            {hasExpr && (
              <button
                type="button"
                onClick={() => onChange({ ...filter, filterExpression: undefined })}
                className="absolute top-2 right-2 text-gray-300 hover:text-red-400 text-xs"
              >
                Temizle
              </button>
            )}
          </div>
          {!hasExpr && (
            <p className="text-xs text-gray-400 mt-1">Boş bırakılırsa tüm cihazlara uygulanır.</p>
          )}
        </div>
      )}

      {/* ── Row: timeout, trigger mode, dates ────────────────────────────── */}
      <div className="flex flex-wrap gap-4 items-end">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Global Timeout</label>
          <select
            value={timeoutMs}
            onChange={(e) => onTimeoutChange(Number(e.target.value))}
            className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value={60_000}>1 dk</option>
            <option value={300_000}>5 dk</option>
            <option value={600_000}>10 dk</option>
            <option value={1_800_000}>30 dk</option>
            <option value={3_600_000}>1 saat</option>
            <option value={86_400_000}>24 saat</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Gösterim Sıklığı</label>
          <select
            value={triggerMode}
            onChange={(e) => onTriggerModeChange(e.target.value as 'session_once' | 'screen_visit')}
            className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="session_once">Session başına 1 kez</option>
            <option value="screen_visit">Her ekran ziyaretinde</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Başlangıç Tarihi</label>
          <div className="flex items-center gap-1">
            <input
              type="datetime-local"
              value={startsAt}
              onChange={(e) => onStartsAtChange(e.target.value)}
              className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {startsAt && (
              <button type="button" onClick={() => onStartsAtChange('')} className="text-xs text-gray-400 hover:text-red-500">✕</button>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Bitiş Tarihi</label>
          <div className="flex items-center gap-1">
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => onExpiresAtChange(e.target.value)}
              className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {expiresAt && (
              <button type="button" onClick={() => onExpiresAtChange('')} className="text-xs text-gray-400 hover:text-red-500">✕</button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function StepConfigPanel({
  step,
  onChange,
  onClose,
  gclQueries = [],
}: {
  step: FunnelStep
  onChange: (patch: Partial<FunnelStep>) => void
  onClose: () => void
  gclQueries?: import('../../api/gclQueries').GclQuery[]
}) {
  const patchGcl = (patch: Partial<NonNullable<FunnelStep['gcl']>>) =>
    onChange({ gcl: { ...step.gcl, ...patch } })

  return (
    <div className="w-64 border-l border-gray-200 bg-white overflow-y-auto p-4 shrink-0">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-gray-900">
          {step.source === 'gcl' ? (
            <span className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded">GCL</span>
              Adım Ayarları
            </span>
          ) : 'Adım Ayarları'}
        </h3>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-sm">✕</button>
      </div>

      {step.source === 'gcl' ? (
        <div className="space-y-4">
          {gclQueries.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Kayıtlı Query</label>
              <select
                value={step.gcl?.queryId ?? ''}
                onChange={(e) => {
                  const q = gclQueries.find((q) => q.id === e.target.value)
                  if (q) patchGcl({ queryId: q.id, queryName: q.name, expression: q.expression })
                  else    patchGcl({ queryId: undefined, queryName: undefined })
                }}
                className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              >
                <option value="">— Manuel expression yaz —</option>
                {gclQueries.filter((q) => q.isActive).map((q) => (
                  <option key={q.id} value={q.id}>{q.name}</option>
                ))}
              </select>
              {step.gcl?.queryId && (
                <p className="text-xs text-purple-500 mt-1">
                  Query seçildi — expression otomatik dolduruldu
                </p>
              )}
            </div>
          )}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-gray-600">Event Filtresi</label>
              {step.gcl?.expression && (
                <button
                  type="button"
                  onClick={() => patchGcl({ expression: undefined, queryId: undefined, queryName: undefined })}
                  className="text-xs text-gray-300 hover:text-red-400"
                >Temizle</button>
              )}
            </div>
            <textarea
              rows={4}
              spellCheck={false}
              value={step.gcl?.expression ?? ''}
              onChange={(e) => patchGcl({ expression: e.target.value || undefined })}
              placeholder={`payload.content = "katki_payi_tutari"\nAND payload.value < 2000\n\nBoş = tümünü eşleştir`}
              className={`w-full border rounded-lg px-2 py-2 text-xs font-mono resize-none focus:outline-none focus:ring-2 focus:ring-purple-400 ${
                step.gcl?.expression ? 'border-purple-300 bg-purple-50/30' : 'border-gray-300'
              }`}
            />
            <div className="mt-1.5 space-y-1">
              <p className="text-xs text-gray-400">
                <span className="font-medium">jsonPayload içindeki her alan</span> dot-notation ile kullanılabilir.
              </p>
              <div className="text-xs text-gray-400 bg-gray-50 rounded px-2 py-1.5 font-mono space-y-0.5">
                <div>category = <span className="text-purple-600">'BES'</span></div>
                <div>source.platform = <span className="text-purple-600">'android'</span></div>
                <div>data.payload.content = <span className="text-purple-600">'katki_payi_tutari'</span></div>
                <div>data.payload.value &lt; <span className="text-purple-600">2000</span></div>
                <div>type = <span className="text-purple-600">'BUSINESS'</span> AND stage = <span className="text-purple-600">'PROD'</span></div>
              </div>
              <p className="text-xs text-gray-400">Operatörler: = != &gt; &gt;= &lt; &lt;=  · AND / OR · Boş = tümünü eşleştir</p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Adım Timeout (sn)</label>
            <input
              type="number"
              min={0}
              value={step.timeoutMs ? step.timeoutMs / 1000 : ''}
              onChange={(e) =>
                onChange({ timeoutMs: e.target.value ? Number(e.target.value) * 1000 : undefined })
              }
              placeholder="Global timeout kullan"
              className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm"
            />
            <p className="text-xs text-gray-400 mt-1">Bu adımda beklenecek max süre (boş = global timeout)</p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Eşleşme Tipi</label>
            <select
              value={step.matchType}
              onChange={(e) => onChange({ matchType: e.target.value as FunnelStep['matchType'] })}
              className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm"
            >
              <option value="exact">Tam eşleşme</option>
              <option value="regex">Regex</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Event Tipi</label>
            <select
              value={step.conditions?.eventType ?? ''}
              onChange={(e) => {
                const val = e.target.value as 'appeared' | 'disappeared' | 'dwell' | ''
                onChange({
                  conditions: {
                    ...step.conditions,
                    eventType: val || undefined,
                    minDurationMs: val === 'dwell' && !step.conditions?.minDurationMs ? 3_000 : step.conditions?.minDurationMs,
                  },
                })
              }}
              className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm"
            >
              <option value="">Herhangi biri</option>
              <option value="appeared">Ekran göründü</option>
              <option value="disappeared">Ekran kapandı</option>
              <option value="dwell">Ekranda bekledi (dwell)</option>
            </select>
            {step.conditions?.eventType === 'dwell' && (
              <p className="text-xs text-indigo-500 mt-1">
                SDK, kullanıcı ekranda kaldığı sürece 3s · 10s · 30s · 60s aralıklarında dwell event gönderir.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              {step.conditions?.eventType === 'dwell' ? 'Dwell Eşiği (sn)' : 'Min Bekleme Süresi (sn)'}
            </label>
            {step.conditions?.eventType === 'dwell' ? (
              <>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    value={step.conditions?.minDurationMs ? step.conditions.minDurationMs / 1000 : 3}
                    onChange={(e) =>
                      onChange({
                        conditions: {
                          ...step.conditions,
                          minDurationMs: e.target.value ? Math.max(1, Number(e.target.value)) * 1000 : 3_000,
                        },
                      })
                    }
                    className="w-24 border border-gray-300 rounded-lg px-2 py-1.5 text-sm"
                  />
                  <span className="text-sm text-gray-500">saniye</span>
                </div>
                <p className="text-xs text-gray-400 mt-1">
                  SDK'da <code className="bg-gray-100 px-1 rounded">dwellThresholds</code> bu değeri içermeli.
                  Default: 3 · 10 · 30 · 60s
                </p>
              </>
            ) : (
              <>
                <input
                  type="number"
                  min={0}
                  value={step.conditions?.minDurationMs ? step.conditions.minDurationMs / 1000 : ''}
                  onChange={(e) =>
                    onChange({
                      conditions: {
                        ...step.conditions,
                        minDurationMs: e.target.value ? Number(e.target.value) * 1000 : undefined,
                      },
                    })
                  }
                  placeholder="0"
                  className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm"
                />
                <p className="text-xs text-gray-400 mt-1">Cihazın bu ekranda en az kaç saniye kalması gerekir</p>
              </>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Adım Timeout (sn)</label>
            <input
              type="number"
              min={0}
              value={step.timeoutMs ? step.timeoutMs / 1000 : ''}
              onChange={(e) =>
                onChange({ timeoutMs: e.target.value ? Number(e.target.value) * 1000 : undefined })
              }
              placeholder="Global timeout kullan"
              className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm"
            />
            <p className="text-xs text-gray-400 mt-1">Bu adımda beklenecek max süre (boş = global timeout)</p>
          </div>
        </div>
      )}
    </div>
  )
}
