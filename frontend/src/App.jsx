import { useEffect, useMemo, useState } from 'react'
import { Activity, LogOut, User } from 'lucide-react'
import { authFetch, clearToken, getToken, setUnauthorizedHandler } from './api'
import Sidebar from './components/Sidebar'
import LoginPage from './components/LoginPage'
import ForecastPage from './pages/ForecastPage'
import TariffsPage from './pages/TariffsPage'
import ModelPage from './pages/ModelPage'
import ArchitecturePage from './pages/ArchitecturePage'
import ModelAccuracyPanel from './components/ModelAccuracyPanel'

const PAGE_META = {
  forecast: {
    title: 'Forecast & Simulator',
    subtitle: '24-hour XGBoost load forecast, Peak Alert threshold, and advisory load-shifting.',
  },
  tariffs: {
    title: 'Tariffs & Load Share',
    subtitle: 'ToU slab breakdown and 7-day sub-metered share.',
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
  const [user, setUser] = useState(null)
  const [authChecking, setAuthChecking] = useState(true)
  const [activePage, setActivePage] = useState('forecast')
  const [dashboard, setDashboard] = useState(null)
  const [apiConnected, setApiConnected] = useState(false)
  const [peakThresholdW, setPeakThresholdW] = useState(1000)

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null)
      setDashboard(null)
    })

    const token = getToken()
    if (!token) {
      setAuthChecking(false)
      return
    }

    authFetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((u) => {
        setUser(u)
        setAuthChecking(false)
      })
      .catch(() => {
        setUser(null)
        setAuthChecking(false)
      })
  }, [])

  useEffect(() => {
    if (!user) return
    authFetch('/api/dashboard')
      .then((res) => {
        if (!res.ok) throw new Error('Dashboard fetch failed')
        return res.json()
      })
      .then((data) => {
        setDashboard(data)
        setApiConnected(true)
      })
      .catch(() => {
        setApiConnected(false)
      })
  }, [user])

  const handleLogout = async () => {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' })
    } catch {
      // ignore
    }
    clearToken()
    setUser(null)
    setDashboard(null)
  }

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

  if (authChecking) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#F8FAFC', color: '#475569' }}>
        Checking session...
      </div>
    )
  }

  if (!user) {
    return <LoginPage onLoginSuccess={(u) => setUser(u)} />
  }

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
            {activePage === 'forecast' && (
              <>
                <span
                  className="status-pill"
                  title="Empirical 99.9th-percentile capacity ceiling (distinct from the 1,000 W Peak Alert threshold)"
                  style={{
                    background: '#F0F9FF',
                    color: '#0369A1',
                    borderColor: '#BAE6FD',
                  }}
                >
                  Sanctioned Load: {dashboard?.sanctioned_load_kw ?? 7.45} kW
                </span>
                <span
                  className="status-pill"
                  style={{
                    background: '#F0F9FF',
                    color: '#0369A1',
                    borderColor: '#BAE6FD',
                  }}
                >
                  Observed Peak: (P99.9)
                </span>
                <span className="status-pill">
                  <Activity size={14} />
                  {apiConnected ? 'FastAPI Connected' : 'Offline Fallback'}
                </span>
              </>
            )}
            <span
              className="status-pill"
              style={{
                background: '#F1F5F9',
                color: '#334155',
                borderColor: '#CBD5E1',
              }}
            >
              <User size={13} />
              {user.username}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="toggle-btn"
              style={{ padding: '0.32rem 0.65rem', fontSize: '0.76rem' }}
            >
              <LogOut size={13} />
              Logout
            </button>
          </div>
        </header>

        {activePage === 'forecast' && (
          <ForecastPage
            summary={summary}
            sanctionedLoadKw={dashboard?.sanctioned_load_kw}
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
          <>
            <ModelPage metrics={dashboard?.metrics} dynamicAlerts={dynamicAlerts} />
            <ModelAccuracyPanel />
          </>
        )}

        {activePage === 'architecture' && (
          <ArchitecturePage dashboard={dashboard} />
        )}
      </main>
    </div>
  )
}
