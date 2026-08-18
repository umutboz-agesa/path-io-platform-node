import { useState, useMemo } from 'react'
import { useParams } from 'react-router-dom'
import { useScreens, useUpdateScreenCanonical, useDeleteScreen } from '../api/screens'
import type { ScreenGroup, Screen } from '../types/api'

const PLATFORM_BADGE: Record<string, string> = {
  ios:     'bg-blue-900 text-blue-200',
  android: 'bg-green-900 text-green-200',
  '':      'bg-gray-700 text-gray-300',
}

function PlatformBadge({ platform }: { platform: string }) {
  const cls = PLATFORM_BADGE[platform] ?? PLATFORM_BADGE['']
  return (
    <span className={`px-2 py-0.5 rounded text-xs font-medium ${cls}`}>
      {platform || 'unknown'}
    </span>
  )
}

function ScreenRow({ screen, appId, onRename }: {
  screen: Screen
  appId: string
  onRename: (id: string, current: string | null) => void
}) {
  const deleteScreen = useDeleteScreen(appId)
  return (
    <div className="flex items-center gap-3 px-4 py-2 text-sm text-gray-300 border-t border-gray-700/50 hover:bg-gray-750">
      <PlatformBadge platform={screen.platform} />
      <span className="font-mono flex-1 text-gray-200">{screen.name}</span>
      <span className="text-gray-500 text-xs w-24 text-right">{screen.eventCount.toLocaleString()} events</span>
      <span className="text-gray-500 text-xs w-28 text-right">{new Date(screen.lastSeenAt).toLocaleDateString('tr-TR')}</span>
      <button
        onClick={() => onRename(screen.id, screen.canonicalName)}
        className="text-xs text-indigo-400 hover:text-indigo-200 transition-colors px-2 py-0.5 rounded hover:bg-indigo-900/30"
      >
        rename
      </button>
      <button
        onClick={() => deleteScreen.mutate(screen.id)}
        className="text-xs text-red-500 hover:text-red-300 transition-colors px-2"
      >
        ×
      </button>
    </div>
  )
}

function GroupCard({ group, appId, onRename }: {
  group: ScreenGroup
  appId: string
  onRename: (id: string, current: string | null) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const isMultiPlatform = group.platforms.length > 1

  return (
    <div className={`bg-gray-800 rounded-lg overflow-hidden border ${isMultiPlatform ? 'border-indigo-600/40' : 'border-gray-700'}`}>
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-750 transition-colors"
      >
        <span className="text-gray-400 text-xs w-4">{expanded ? '▼' : '▶'}</span>
        <span className="font-semibold text-white flex-1">{group.canonicalName}</span>
        {isMultiPlatform && (
          <span className="text-xs text-indigo-400 font-medium px-2 py-0.5 bg-indigo-900/30 rounded">
            cross-platform
          </span>
        )}
        <div className="flex gap-1.5">
          {group.platforms.map(p => <PlatformBadge key={p} platform={p} />)}
        </div>
        <span className="text-gray-400 text-xs ml-4">
          {group.members.length} variant{group.members.length !== 1 ? 's' : ''}
        </span>
        <span className="text-gray-400 text-xs ml-4">{group.totalEvents.toLocaleString()} events</span>
        <span className="text-gray-500 text-xs ml-4">{new Date(group.lastSeenAt).toLocaleDateString('tr-TR')}</span>
      </button>

      {expanded && (
        <div>
          {group.members.map(s => (
            <ScreenRow key={s.id} screen={s} appId={appId} onRename={onRename} />
          ))}
        </div>
      )}
    </div>
  )
}

function RenameModal({ appId, screenId, current, allCanonicals, onClose }: {
  appId: string
  screenId: string
  current: string | null
  allCanonicals: string[]
  onClose: () => void
}) {
  const [value, setValue] = useState(current ?? '')
  const update = useUpdateScreenCanonical(appId)

  const suggestions = allCanonicals.filter(c =>
    c !== current && c.toLowerCase().includes(value.toLowerCase()) && value.length > 0
  ).slice(0, 5)

  const save = async (val: string) => {
    await update.mutateAsync({ id: screenId, canonicalName: val.trim() || null })
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
      <div className="bg-gray-800 rounded-xl shadow-2xl p-6 w-[440px] border border-gray-700">
        <h3 className="text-white font-semibold mb-1">Canonical name</h3>
        <p className="text-gray-400 text-sm mb-1">
          iOS ve Android'deki farklı isimli ekranları aynı canonical name ile gruplayabilirsin.
        </p>
        <p className="text-gray-500 text-xs mb-4">
          Örn: iOS <span className="font-mono text-gray-400">HomeDetay</span> + Android <span className="font-mono text-gray-400">HomeDetail</span> → <span className="font-mono text-indigo-400">Home Detail</span>
        </p>

        <input
          autoFocus
          value={value}
          onChange={e => setValue(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && save(value)}
          placeholder="Canonical name gir ya da mevcut birini seç…"
          className="w-full bg-gray-900 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
        />

        {/* Suggestions from existing canonical names */}
        {suggestions.length > 0 && (
          <div className="mt-2 border border-gray-700 rounded-lg overflow-hidden">
            <p className="text-xs text-gray-500 px-3 py-1.5 bg-gray-900">Mevcut gruplar</p>
            {suggestions.map(s => (
              <button
                key={s}
                onClick={() => save(s)}
                className="w-full text-left px-3 py-2 text-sm text-gray-200 hover:bg-gray-700 transition-colors border-t border-gray-700/50"
              >
                {s}
                <span className="ml-2 text-xs text-indigo-400">← bu gruba ekle</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-3 justify-end mt-4">
          <button onClick={onClose} className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors">
            İptal
          </button>
          {current && (
            <button
              onClick={() => save('')}
              className="px-4 py-2 text-sm text-red-400 hover:text-red-300 transition-colors"
            >
              Sıfırla
            </button>
          )}
          <button
            onClick={() => save(value)}
            disabled={update.isPending}
            className="px-4 py-2 text-sm bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors disabled:opacity-50"
          >
            {update.isPending ? 'Kaydediliyor…' : 'Kaydet'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function ScreensPage() {
  const { id: appId } = useParams<{ id: string }>()
  const { data, isLoading } = useScreens(appId!)
  const [renaming, setRenaming] = useState<{ id: string; current: string | null } | null>(null)
  const [search, setSearch] = useState('')
  const [filterPlatform, setFilterPlatform] = useState<'all' | 'ios' | 'android'>('all')

  const allCanonicals = useMemo(
    () => [...new Set((data?.groups ?? []).map(g => g.canonicalName))],
    [data]
  )

  const groups = useMemo(() => {
    return (data?.groups ?? []).filter(g => {
      const matchSearch = g.canonicalName.toLowerCase().includes(search.toLowerCase())
      const matchPlatform = filterPlatform === 'all' || g.platforms.includes(filterPlatform)
      return matchSearch && matchPlatform
    })
  }, [data, search, filterPlatform])

  const counts = useMemo(() => ({
    all:     (data?.groups ?? []).length,
    ios:     (data?.groups ?? []).filter(g => g.platforms.includes('ios')).length,
    android: (data?.groups ?? []).filter(g => g.platforms.includes('android')).length,
  }), [data])

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-xl font-bold text-white">Screens</h1>
          <p className="text-gray-400 text-sm mt-0.5">
            SDK'dan otomatik algılanır. iOS & Android varyantlarını canonical name ile grupla.
          </p>
        </div>
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Ekran ara…"
          className="bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500 w-48"
        />
      </div>

      {/* Platform filter tabs */}
      <div className="flex gap-1 mb-5 bg-gray-800 rounded-lg p-1 w-fit">
        {(['all', 'ios', 'android'] as const).map(p => (
          <button
            key={p}
            onClick={() => setFilterPlatform(p)}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
              filterPlatform === p
                ? 'bg-indigo-600 text-white'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            {p === 'all' ? `Tümü (${counts.all})` : p === 'ios' ? `iOS (${counts.ios})` : `Android (${counts.android})`}
          </button>
        ))}
      </div>

      {isLoading && <p className="text-gray-400 text-sm">Yükleniyor…</p>}

      {!isLoading && groups.length === 0 && (
        <div className="text-center py-16 text-gray-500">
          <p className="text-4xl mb-3">📱</p>
          <p className="font-medium text-gray-300">Henüz ekran yok</p>
          <p className="text-sm mt-1">SDK event gönderdikçe ekranlar otomatik listelenir.</p>
        </div>
      )}

      <div className="space-y-2">
        {groups.map(g => (
          <GroupCard
            key={g.canonicalName}
            group={g}
            appId={appId!}
            onRename={(id, current) => setRenaming({ id, current })}
          />
        ))}
      </div>

      {renaming && (
        <RenameModal
          appId={appId!}
          screenId={renaming.id}
          current={renaming.current}
          allCanonicals={allCanonicals}
          onClose={() => setRenaming(null)}
        />
      )}
    </div>
  )
}
