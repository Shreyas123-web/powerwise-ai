import { useEffect, useMemo, useState } from 'react'
import { Activity } from 'lucide-react'
import Sidebar from './components/Sidebar'
import ForecastPage from './pages/ForecastPage'
import TariffsPage from './pages/TariffsPage'
import ModelPage from './pages/ModelPage'
import ArchitecturePage from './pages/ArchitecturePage'

const API_BASE =
  import.meta.env.VITE_API_URL || `http://${window.location.hostname}:8000`;

const PAGE_META = {
  forecast: {
    title: 'Forecast & Simulator',
    subtitle: '24-hour XGBoost load forecast, Peak Alert threshold, and advisory load-shifting.',
  },
  tariffs: {
    title: 'Tariffs & Load Share',
    subtitle: 'Empirical ToU slab breakdown, 7-day sub-metered share, and KERC LT-1 context.',
  },
  model: {
    title: 'Model & Evaluation',
    subtitle: 'XGBoost forecast error metrics, model architecture, and 24-row FORECAST_ALERT log.',
  },
  architecture: {
    title: 'Architecture & Privacy',
    subtitle: '5-layer edge pipeline, local-first SQLite storage, and prototype boundaries.',
  },
}

export default function App() {
  const [activePage, setActivePage] = useState('forecast')
  const [dashboard, setDashboard] = useState(null)
  const [apiConnected, setApiConnected] = useState(false)
  const [peakThresholdW, setPeakThresholdW] = useState(1000)

  useEffect(() => {
    fetch(`${API_BASE}/api/dashboard`)
      .then((res) => res.json())
      .then((data) => {
        setDashboard(data)
        setApiConnected(true)
      })
      .catch(() => {
        setApiConnected(false)
      })
  }, [])

  const forecasts = dashboard?.forecasts ?? []
  const thresholdKwh = peakThresholdW / 1000

  const dynamicAlerts = useMemo(() => {
    return forecasts.map((f) => {
      const slabLower = (f.slab_name ?? '').toLowerCase()
      const isPeakSlab = slabLower.includes('peak') && !slabLower.includes('off')
      const isAlert = isPeakSlab && f.predicted_kwh > thresholdKwh
      const savings = isAlert ? Number((Math.max(0, f.predicted_kwh - 0.35) * 1.9).toFixed(2)) : 0
      return { ...f, isAlert, dynamicSavings: savings }
    })
  }, [forecasts, thresholdKwh])

  const dynamicAlertCount = dynamicAlerts.filter((a) => a.isAlert).length
  const dynamicSavingsTotal = Number(
    dynamicAlerts.reduce((acc, a) => acc + a.dynamicSavings, 0).toFixed(2)
  )

  const summary = dashboard?.summary ?? {
    total_predicted_kwh: 0,
    total_est_cost_inr: 0,
  }

  const meta = PAGE_META[activePage]

  return (
    <div className="layout-shell">
      <Sidebar
        activePage={activePage}
        onSelectPage={setActivePage}
        apiConnected={apiConnected}
      />

      <main className="main-content">
        <header className="page-header">
          <div>
            <h2 className="page-title">{meta.title}</h2>
            <p className="page-subtitle">{meta.subtitle}</p>
          </div>
          <div className="header-badges">
            <span
              className="status-pill"
              title="Empirical 99.9th-percentile capacity ceiling (distinct from the 1,000 W Peak Alert threshold)"
              style={{
                background: 'rgba(56, 189, 248, 0.12)',
                color: '#38bdf8',
                borderColor: 'rgba(56, 189, 248, 0.25)',
              }}
            >
              Sanctioned Load: {dashboard?.sanctioned_load_kw ?? 7.45} kW (P99.9)
            </span>
            <span className="status-pill">
              <Activity size={14} />
              {apiConnected ? 'FastAPI Connected' : 'Offline Fallback'}
            </span>
          </div>
        </header>

        {activePage === 'forecast' && (
          <ForecastPage
            summary={summary}
            peakThresholdW={peakThresholdW}
            setPeakThresholdW={setPeakThresholdW}
            dynamicAlerts={dynamicAlerts}
            dynamicAlertCount={dynamicAlertCount}
            dynamicSavingsTotal={dynamicSavingsTotal}
          />
        )}

        {activePage === 'tariffs' && (
          <TariffsPage dashboard={dashboard} forecasts={forecasts} />
        )}

        {activePage === 'model' && (
          <ModelPage metrics={dashboard?.metrics} dynamicAlerts={dynamicAlerts} />
        )}

        {activePage === 'architecture' && (
          <ArchitecturePage dashboard={dashboard} />
        )}
      </main>
    </div>
  )
}
