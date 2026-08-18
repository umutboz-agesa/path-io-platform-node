import { useState } from 'react'
import { useDraggable } from '@dnd-kit/core'
import type { Screen } from '../../types/api'

interface Props {
  screens: Screen[]
  onAdd: (screenName: string) => void
}

function DraggableScreen({ screen, onAdd }: { screen: Screen; onAdd: (name: string) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `palette-${screen.name}`,
  })

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`group flex items-center justify-between px-3 py-2 rounded-lg border border-gray-200 bg-white cursor-grab active:cursor-grabbing transition-all text-sm ${
        isDragging ? 'opacity-40' : 'hover:border-indigo-300 hover:bg-indigo-50'
      }`}
    >
      <div className="min-w-0">
        <p className="font-medium text-gray-800 truncate">{screen.displayName}</p>
        <p className="text-xs text-gray-400 font-mono truncate">{screen.name}</p>
      </div>
      <button
        onClick={(e) => { e.stopPropagation(); onAdd(screen.name) }}
        className="ml-2 shrink-0 text-gray-300 hover:text-indigo-600 text-lg leading-none"
        title="Ekle"
      >
        +
      </button>
    </div>
  )
}

export function ScreenPalette({ screens, onAdd }: Props) {
  const [search, setSearch] = useState('')

  const filtered = screens.filter(
    (s) =>
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.displayName.toLowerCase().includes(search.toLowerCase()),
  )

  return (
    <div className="w-56 shrink-0 border-r border-gray-200 bg-white flex flex-col">
      <div className="px-3 py-3 border-b border-gray-100">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Ekranlar</p>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Ara…"
          className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5">
        {filtered.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-4">Ekran bulunamadı</p>
        ) : (
          filtered.map((s) => (
            <DraggableScreen key={s.id} screen={s} onAdd={onAdd} />
          ))
        )}
      </div>

      <div className="px-3 py-2 border-t border-gray-100 text-xs text-gray-400 text-center">
        Sürükle veya + ile ekle
      </div>
    </div>
  )
}
