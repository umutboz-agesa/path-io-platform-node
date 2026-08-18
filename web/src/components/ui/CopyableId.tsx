import { useState } from 'react'

interface Props {
  id: string
  truncate?: number
  className?: string
}

export function CopyableId({ id, truncate = 14, className = '' }: Props) {
  const [copied, setCopied] = useState(false)

  function handleCopy(e: React.MouseEvent) {
    e.stopPropagation()
    navigator.clipboard.writeText(id).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  const display = id.length > truncate ? `${id.slice(0, truncate)}…` : id

  return (
    <button
      onClick={handleCopy}
      title={copied ? 'Kopyalandı!' : `Kopyala: ${id}`}
      className={`group inline-flex items-center gap-1 font-mono text-xs rounded px-1 py-0.5 transition-colors ${
        copied
          ? 'bg-green-50 text-green-700'
          : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
      } ${className}`}
    >
      <span>{copied ? '✓ Kopyalandı' : display}</span>
      {!copied && (
        <span className="opacity-0 group-hover:opacity-100 transition-opacity text-gray-400 text-[10px]">⎘</span>
      )}
    </button>
  )
}
