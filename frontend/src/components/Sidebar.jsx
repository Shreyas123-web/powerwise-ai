import { Activity, Cpu, Layers, PieChart, Zap } from 'lucide-react'

const NAV_ITEMS = [
  { id: 'forecast', label: 'Forecast & Simulator', icon: Zap },
  { id: 'tariffs', label: 'Tariffs & Load Share', icon: PieChart },
  { id: 'model', label: 'Model & Evaluation', icon: Cpu },
  { id: 'architecture', label: 'Architecture & Privacy', icon: Layers },
]

export default function Sidebar({ activePage, onSelectPage, apiConnected }) {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-icon">
          <Zap size={20} />
        </div>
        <div>
          <h1 className="sidebar-title">PowerWise AI</h1>
          <span className="advisory-pill">Advisory-Only · Local Edge</span>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="Dashboard sections">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const isActive = activePage === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectPage(item.id)}
              className={`nav-item ${isActive ? 'active' : ''}`}
            >
              <Icon size={17} />
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-status">
          <Activity size={13} />
          <span>{apiConnected ? 'SQLite + FastAPI Live' : 'Offline Fallback'}</span>
        </div>
        <div className="sidebar-note">Saved Snapshot: Dec 15 (24h)</div>
      </div>
    </aside>
  )
}
