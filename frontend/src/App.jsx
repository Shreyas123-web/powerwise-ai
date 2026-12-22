import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Cpu,
  IndianRupee,
  Layers,
  Zap,
} from 'lucide-react'

const API_BASE = 'http://127.0.0.1:8000'

const BASE_HOURLY_LOAD = [
  1.1, 0.9, 0.8, 0.8, 0.9, 1.3, 1.9, 2.4, 2.1, 1.8, 1.7, 2.0,
  2.3, 2.5, 2.4, 2.2, 2.6, 3.2, 3.8, 4.1, 3.7, 2.9, 2.1, 1.5,
]

const DONUT_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#a78bfa', '#f87171']

export default function App() {
  const [dashboard, setDashboard] = useState(null)
  const [apiConnected, setApiConnected] = useState(false)

  // What-if simulator state
  const [tempC, setTempC] = useState(29)
  const [acHours, setAcHours] = useState(6)
  const [tariff, setTariff] = useState(6.5)
  const [peakThresholdW, setPeakThresholdW] = useState(1000)
  const [selectedAppliances, setSelectedAppliances] = useState([])
  const [simResult, setSimResult] = useState(null)

  useEffect(() => {
    fetch(`${API_BASE}/api/dashboard`)
      .then((res) => res.json())
      .then((data) => {
        setDashboard(data)
        setApiConnected(true)
        if (data.appliances?.length) {
          setSelectedAppliances(data.appliances.map((a) => a.appliance_id))
        }
      })
      .catch(() => {
        setApiConnected(false)
      })
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${API_BASE}/api/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        temp_c: tempC,
        ac_hours: acHours,
        tariff,
        selected_appliances: selectedAppliances,
      }),
      signal: controller.signal,
    })
      .then((res) => res.json())
      .then((data) => setSimResult(data))
      .catch(() => {})

    return () => controller.abort()
  }, [tempC, acHours, tariff, selectedAppliances])

  const toggleAppliance = (id) => {
    setSelectedAppliances((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const fallbackSim = useMemo(() => {
    const tempFactor = 1 + Math.max(0, tempC - 24) * 0.035
    const acLoad = acHours * 1.45
    const hourly = BASE_HOURLY_LOAD.map((v, idx) => {
      const eveningBoost = idx >= 18 && idx <= 22 ? acLoad / 5 : 0
      return Number((v * tempFactor + eveningBoost).toFixed(2))
    })
    const dailyKwh = Number(hourly.reduce((acc, val) => acc + val, 0).toFixed(1))
    const monthlyKwh = Math.round(dailyKwh * 30)
    const monthlyBill = Math.round(monthlyKwh * tariff)
    return { hourly, daily_kwh: dailyKwh, monthly_kwh: monthlyKwh, monthly_bill: monthlyBill }
  }, [tempC, acHours, tariff])

  const sim = simResult ?? fallbackSim
  const forecasts = dashboard?.forecasts ?? []
  const thresholdKwh = peakThresholdW / 1000
  const maxForecast = Math.max(...forecasts.map((f) => f.predicted_kwh), thresholdKwh, 1)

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
    total_predicted_kwh: sim.daily_kwh,
    total_est_cost_inr: Math.round(sim.daily_kwh * tariff),
  }

  const subMetering = dashboard?.sub_metering ?? []
  const subTotal = subMetering.reduce((acc, s) => acc + s.total_kwh, 0) || 1

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Zap size={22} />
          </div>
          <div>
            <h1>PowerWise AI</h1>
            <p>5-Layer Smart Energy Forecasting &amp; ToU Load-Shifting System</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div
            className="status-pill"
            title="Empirical 99.9th-percentile capacity ceiling (distinct from the 1,000 W Peak Alert threshold)"
            style={{
              background: 'rgba(56, 189, 248, 0.12)',
              color: '#38bdf8',
              borderColor: 'rgba(56, 189, 248, 0.25)',
            }}
          >
            Sanctioned Load: {dashboard?.sanctioned_load_kw ?? 7.45} kW (P99.9)
          </div>
          {dashboard?.weather_is_fallback && (
            <div
              className="status-pill"
              style={{
                background: 'rgba(251, 191, 36, 0.12)',
                color: '#fbbf24',
                borderColor: 'rgba(251, 191, 36, 0.25)',
              }}
            >
              Open-Meteo: Weather Cache Fallback (is_fallback=1)
            </div>
          )}
          <div className="status-pill">
            <Activity size={14} />
            {apiConnected ? 'FastAPI + XGBoost Connected' : 'Offline Fallback'}
          </div>
        </div>
      </header>

      {/* 5-Layer Architecture Strip */}
      {dashboard?.architecture_layers && (
        <section className="layers-strip">
          {dashboard.architecture_layers.map((item) => (
            <div className="layer-card" key={item.layer}>
              <div className="layer-top">
                <span className="layer-name">{item.layer}</span>
                <span className="layer-badge">{item.status}</span>
              </div>
              <div className="layer-detail">{item.detail}</div>
            </div>
          ))}
        </section>
      )}

      {/* KPI Summary */}
      <section className="kpi-grid">
        <div className="card">
          <div className="kpi-header">
            <span>24h XGBoost Forecast</span>
            <Zap size={16} />
          </div>
          <div className="kpi-value">{summary.total_predicted_kwh} kWh</div>
          <div className="kpi-sub">Next 24 hours predicted load</div>
        </div>

        <div className="card">
          <div className="kpi-header">
            <span>Estimated Daily Cost</span>
            <IndianRupee size={16} />
          </div>
          <div className="kpi-value">₹{summary.total_est_cost_inr}</div>
          <div className="kpi-sub">Based on Empirical ToU slabs</div>
        </div>

        <div className="card">
          <div className="kpi-header">
            <span>Load-Shift Savings</span>
            <AlertTriangle size={16} />
          </div>
          <div className="kpi-value savings">₹{dynamicSavingsTotal}</div>
          <div className="kpi-sub" title="Live savings use the unified 0.35 kWh essential base-load floor (₹1.90/kWh Peak-to-Off-Peak gap)">
            {dynamicAlertCount} alerts &gt; {peakThresholdW} W (0.35 kWh floor)
          </div>
        </div>

        <div className="card">
          <div className="kpi-header">
            <span>XGBoost Accuracy</span>
            <Cpu size={16} />
          </div>
          <div className="kpi-value">
            {dashboard?.metrics?.rmse_kwh ? `${dashboard.metrics.rmse_kwh} kWh` : 'Active'}
          </div>
          <div className="kpi-sub">
            MAE: {dashboard?.metrics?.mae_kwh ?? '—'} kWh | Test rows: {dashboard?.metrics?.test_rows ?? '—'}
          </div>
        </div>
      </section>

      {/* Main Grid: 24h XGBoost Forecast + Load-Shifting Recommendations */}
      <section className="main-grid">
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <h2 className="section-title">
              <Layers size={18} /> 24-Hour XGBoost Load Forecast &amp; ToU Slabs
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem' }}>
              <label htmlFor="peak-threshold-slider" style={{ color: '#9ca3af' }}>
                Peak Alert Threshold (W):
              </label>
              <strong style={{ color: '#fbbf24' }}>{peakThresholdW} W</strong>
              <input
                id="peak-threshold-slider"
                type="range"
                min="500"
                max="1500"
                step="50"
                value={peakThresholdW}
                onChange={(e) => setPeakThresholdW(Number(e.target.value))}
                style={{ width: '110px' }}
              />
            </div>
          </div>
          <p className="section-desc">
            Green = Off-Peak | Blue = Standard | Amber = Peak above {peakThresholdW} W threshold.
          </p>
          <div className="bar-chart" style={{ position: 'relative' }}>
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: `${Math.min(95, (thresholdKwh / maxForecast) * 100)}%`,
                borderTop: '2px dashed #fbbf24',
                pointerEvents: 'none',
                zIndex: 2,
              }}
              title={`Peak Alert Threshold: ${peakThresholdW} W`}
            />
            {dynamicAlerts.map((f, idx) => {
              const slabLower = (f.slab_name ?? '').toLowerCase()
              const barColor = f.isAlert
                ? 'linear-gradient(180deg, #fbbf24 0%, #d97706 100%)'
                : slabLower.includes('off')
                  ? 'linear-gradient(180deg, #34d399 0%, #059669 100%)'
                  : 'linear-gradient(180deg, #38bdf8 0%, #0284c7 100%)'
              const hourLabel = f.forecast_hour.slice(11, 13)
              return (
                <div
                  className="bar-col"
                  key={f.forecast_hour}
                  title={`${f.forecast_hour} | ${f.predicted_kwh} kWh (${Math.round(f.predicted_kwh * 1000)} W) | ${f.slab_name} (₹${f.rate_inr_per_kwh}/kWh)`}
                >
                  <div
                    className="bar-fill"
                    style={{
                      height: `${Math.max(8, (f.predicted_kwh / maxForecast) * 100)}%`,
                      background: barColor,
                    }}
                  />
                  <span className="bar-label">{idx % 4 === 0 ? `${hourLabel}h` : ''}</span>
                </div>
              )
            })}
          </div>
        </div>

        <div className="card">
          <h2 className="section-title">
            <AlertTriangle size={18} /> ToU Load-Shifting Recommendations
          </h2>
          <p className="section-desc">
            Filtered by Peak-slab hours strictly above {peakThresholdW} W (unified 0.35 kWh essential base-load floor).
          </p>
          <div className="alerts-list">
            {dynamicAlerts.filter((f) => f.isAlert).length === 0 ? (
              <div className="alert-item">
                <span className="alert-text" style={{ color: '#9ca3af' }}>
                  No Peak-slab hours exceed {peakThresholdW} W. Lower the threshold to inspect shiftable peak alerts.
                </span>
              </div>
            ) : (
              dynamicAlerts
                .filter((f) => f.isAlert)
                .map((f) => (
                  <div className="alert-item peak" key={f.forecast_hour}>
                    <span className="alert-hour">{f.forecast_hour.slice(11, 16)}</span>
                    <span className="alert-text">{f.recommendation}</span>
                    <span className="alert-save">Save ₹{f.dynamicSavings}</span>
                  </div>
                ))
            )}
          </div>
        </div>
      </section>

      {/* Bottom Grid: What-If Simulator + Appliances, Tariff Slabs, Datasets & Donut */}
      <section className="main-grid">
        <div className="card">
          <h2 className="section-title">What-If Simulator (Deterministic)</h2>
          <p className="section-desc">
            Adjust temperature, AC runtime, tariff, and selected appliances via <code>POST /api/simulate</code>.
          </p>
          <div className="sim-group">
            <div className="control-row">
              <div className="control-label">
                <span>Outdoor Temperature</span>
                <span>{tempC} °C</span>
              </div>
              <input
                type="range"
                min="18"
                max="44"
                step="1"
                value={tempC}
                onChange={(e) => setTempC(Number(e.target.value))}
              />
            </div>

            <div className="control-row">
              <div className="control-label">
                <span>Daily AC Runtime</span>
                <span>{acHours} hrs</span>
              </div>
              <input
                type="range"
                min="0"
                max="16"
                step="1"
                value={acHours}
                onChange={(e) => setAcHours(Number(e.target.value))}
              />
            </div>

            <div className="control-row">
              <div className="control-label">
                <span>Electricity Tariff</span>
                <span>₹{tariff.toFixed(2)} / kWh</span>
              </div>
              <input
                type="range"
                min="3"
                max="12"
                step="0.5"
                value={tariff}
                onChange={(e) => setTariff(Number(e.target.value))}
              />
            </div>

            <div className="sim-result">
              <span className="sim-result-label">Projected Monthly Cost</span>
              <span className="sim-result-value">
                ₹{Number(sim.monthly_bill).toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>

        <div className="card">
          <h2 className="section-title">Shiftable Appliances &amp; Empirical ToU Slabs</h2>
          <p className="section-desc">
            Click appliances to toggle them in the simulator (green = shiftable).
          </p>
          <div className="pill-list" style={{ marginBottom: '1rem' }}>
            {(dashboard?.appliances ?? []).map((a) => {
              const isSelected = selectedAppliances.includes(a.appliance_id)
              return (
                <button
                  type="button"
                  key={a.appliance_id}
                  onClick={() => toggleAppliance(a.appliance_id)}
                  className={`tag-pill ${a.is_shiftable ? 'shiftable' : ''}`}
                  style={{
                    cursor: 'pointer',
                    opacity: isSelected ? 1 : 0.45,
                    outline: isSelected ? '1px solid #38bdf8' : 'none',
                  }}
                >
                  {isSelected ? '✓ ' : ''}
                  {a.name ?? a.appliance_name ?? `Appliance #${a.appliance_id}`} {a.is_shiftable ? '• Shiftable' : ''}
                </button>
              )
            })}
          </div>
          <div className="pill-list">
            {(dashboard?.tariffs ?? []).map((t) => (
              <span key={t.slab_id} className="tag-pill">
                {t.slab_name} ({t.start_hour}:00–{t.end_hour}:00): ₹{t.rate_inr_per_kwh}/kWh
              </span>
            ))}
          </div>

          <p className="section-desc" style={{ marginTop: '0.5rem', marginBottom: '0.5rem' }}>
            Derived from UCI dataset load percentiles (25th/75th) and electricity_bill_dataset.csv (₹7.40 / ₹8.40 / ₹9.30/kWh) — not official utility rates.
          </p>

          <h3 className="section-title" style={{ fontSize: '0.9rem', marginTop: '1rem' }}>
            7-Day Sub-Metered Load Share
          </h3>
          <p className="section-desc" style={{ marginBottom: '0.5rem' }}>
            Saved 7-Day Snapshot (Dec 15)
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
            <svg width="104" height="104" viewBox="0 0 42 42">
              {(() => {
                let cumulative = 0
                return subMetering.map((s, idx) => {
                  const pct = (s.total_kwh / subTotal) * 100
                  const dashArray = `${pct} ${100 - pct}`
                  const dashOffset = 25 - cumulative
                  cumulative += pct
                  const isShiftable = !s.appliance_name.toLowerCase().includes('unmetered')
                  return (
                    <circle
                      key={s.appliance_name}
                      cx="21"
                      cy="21"
                      r="15.915"
                      fill="transparent"
                      stroke={DONUT_COLORS[idx % DONUT_COLORS.length]}
                      strokeWidth="6"
                      strokeDasharray={dashArray}
                      strokeDashoffset={dashOffset}
                    >
                      <title>{`${s.appliance_name}: ${pct.toFixed(1)}% (${isShiftable ? 'Shiftable' : 'Non-shiftable'})`}</title>
                    </circle>
                  )
                })
              })()}
            </svg>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.78rem' }}>
              {subMetering.map((s, idx) => (
                <div key={s.appliance_name} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      background: DONUT_COLORS[idx % DONUT_COLORS.length],
                      display: 'inline-block',
                    }}
                  />
                  <span>
                    {s.appliance_name}: <strong>{((s.total_kwh / subTotal) * 100).toFixed(1)}%</strong> ({s.total_kwh.toFixed(1)} kWh)
                  </span>
                </div>
              ))}
            </div>
          </div>

          <h3 className="section-title" style={{ fontSize: '0.9rem', marginTop: '1rem' }}>
            Raw Datasets (data/raw)
          </h3>
          <div className="pill-list" style={{ marginTop: '0.5rem' }}>
            {(dashboard?.datasets ?? []).map((d) => (
              <span
                key={d.file}
                className={`tag-pill ${d.exists ? 'shiftable' : ''}`}
                title={d.file}
              >
                {d.name} ({d.exists ? `${d.size_mb} MB` : 'Missing'})
              </span>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
