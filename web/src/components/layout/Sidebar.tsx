import { NavLink, useMatch, useNavigate } from 'react-router-dom'
import { useApp } from '../../api/apps'

const globalLinks = [
  { to: '/apps', label: 'Apps', icon: '📱' },
  { to: '/live', label: 'Live Feed', icon: '📡' },
]

const appLinks = (id: string) => [
  { to: `/apps/${id}/insights`,  label: 'Insights',           icon: '📨' },
  { to: `/apps/${id}/screens`,   label: 'Screens',            icon: '🖥️' },
  { to: `/apps/${id}/funnels`,   label: 'Funnels',            icon: '🔀' },
  { to: `/apps/${id}/templates`, label: 'Payload Templates',  icon: '📋' },
  { to: `/apps/${id}/deeplinks`,     label: 'Deeplink Sayfaları', icon: '🔗' },
  { to: `/apps/${id}/integrations`,  label: 'Integrations',       icon: '🔌' },
  { to: `/apps/${id}/devices`,       label: 'Cihazlar',           icon: '📱' },
  { to: `/apps/${id}/activity`,      label: 'Activity Log',       icon: '📊' },
  { to: `/apps/${id}`,               label: 'SDK Config',         icon: '⚙️',  end: true },
]

export function Sidebar() {
  const navigate = useNavigate()

  const matchSub = useMatch('/apps/:id/*')
  const matchRoot = useMatch('/apps/:id')
  const appId = matchSub?.params?.id ?? matchRoot?.params?.id ?? null

  const { data: app } = useApp(appId ?? '')

  if (appId) {
    return (
      <aside className="w-56 bg-gray-900 text-gray-100 flex flex-col shrink-0">
        <div className="px-5 py-5 border-b border-gray-700">
          <button
            onClick={() => navigate('/apps')}
            className="text-xs text-gray-400 hover:text-gray-200 transition-colors mb-2 flex items-center gap-1"
          >
            ← Apps
          </button>
          <p className="text-sm font-bold text-white truncate">{app?.name ?? '…'}</p>
          <p className="text-xs text-gray-500 mt-0.5 truncate font-mono">
            {app?.apiKey?.slice(0, 14) ?? ''}…
          </p>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {appLinks(appId).map(({ to, label, icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-indigo-600 text-white'
                    : 'text-gray-300 hover:bg-gray-800 hover:text-white'
                }`
              }
            >
              <span>{icon}</span>
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="px-5 py-4 border-t border-gray-700 text-xs text-gray-500">
          v1.0.0
        </div>
      </aside>
    )
  }

  return (
    <aside className="w-56 bg-gray-900 text-gray-100 flex flex-col shrink-0">
      <div className="px-5 py-5 border-b border-gray-700">
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest">Insight</p>
        <p className="text-lg font-bold">Platform</p>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1">
        {globalLinks.map(({ to, label, icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-300 hover:bg-gray-800 hover:text-white'
              }`
            }
          >
            <span>{icon}</span>
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="px-5 py-4 border-t border-gray-700 text-xs text-gray-500">
        v1.0.0
      </div>
    </aside>
  )
}
