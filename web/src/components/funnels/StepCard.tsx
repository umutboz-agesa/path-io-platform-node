import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { FunnelStep } from '../../types/api'

interface Props {
  id: string
  step: FunnelStep
  index: number
  isSelected: boolean
  onSelect: () => void
  onRemove: () => void
  onChange: (patch: Partial<FunnelStep>) => void
}

export function StepCard({ id, step, index, isSelected, onSelect, onRemove }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })

  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }
  const isGcl = step.source === 'gcl'

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-start gap-3 p-3 rounded-xl border transition-all cursor-pointer select-none ${
        isSelected
          ? 'border-indigo-400 bg-indigo-50 shadow-sm'
          : 'border-gray-200 bg-white hover:border-indigo-200 hover:bg-gray-50'
      }`}
      onClick={onSelect}
    >
      <button
        {...listeners}
        {...attributes}
        onClick={(e) => e.stopPropagation()}
        className="mt-0.5 text-gray-300 hover:text-gray-500 cursor-grab active:cursor-grabbing text-lg leading-none"
      >⠿</button>

      <span className={`shrink-0 w-6 h-6 rounded-full text-white text-xs font-bold flex items-center justify-center mt-0.5 ${isGcl ? 'bg-purple-500' : 'bg-indigo-600'}`}>
        {index + 1}
      </span>

      <div className="flex-1 min-w-0">
        {isGcl ? (
          <>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded">GCL</span>
              <p className="font-medium text-gray-900 text-sm truncate">
                {step.gcl?.payloadContent ?? step.gcl?.event ?? step.gcl?.category ?? 'GCL Event'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 mt-1">
              {step.gcl?.category     && <Badge label={step.gcl.category} color="purple" />}
              {step.gcl?.event        && <Badge label={step.gcl.event} color="blue" />}
              {step.gcl?.payloadValueLt !== undefined && <Badge label={`< ${step.gcl.payloadValueLt}`} color="amber" />}
              {step.gcl?.payloadValueGt !== undefined && <Badge label={`> ${step.gcl.payloadValueGt}`} color="amber" />}
              {step.timeoutMs         && <Badge label={`⏱${step.timeoutMs / 1000}s`} color="gray" />}
            </div>
          </>
        ) : (
          <>
            <p className="font-medium text-gray-900 text-sm truncate">{step.screen}</p>
            <div className="flex flex-wrap gap-2 mt-1">
              {step.matchType                && <Badge label={step.matchType} />}
              {step.conditions?.eventType    && <Badge label={step.conditions.eventType} color="blue" />}
              {step.conditions?.minDurationMs && <Badge label={`≥${step.conditions.minDurationMs / 1000}s`} color="amber" />}
              {step.timeoutMs                && <Badge label={`⏱${step.timeoutMs / 1000}s`} color="gray" />}
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-2">
        {isSelected && <span className="text-xs text-indigo-500 font-medium">Ayarlar →</span>}
        <button
          onClick={(e) => { e.stopPropagation(); onRemove() }}
          className="text-gray-300 hover:text-red-500 text-lg leading-none"
        >×</button>
      </div>
    </div>
  )
}

function Badge({ label, color = 'gray' }: { label: string | undefined; color?: 'gray' | 'blue' | 'amber' | 'indigo' | 'purple' }) {
  if (!label) return null
  const colors = {
    gray:   'bg-gray-100 text-gray-500',
    blue:   'bg-blue-50 text-blue-600',
    amber:  'bg-amber-50 text-amber-600',
    indigo: 'bg-indigo-50 text-indigo-600',
    purple: 'bg-purple-50 text-purple-600',
  }
  return <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${colors[color]}`}>{label}</span>
}
