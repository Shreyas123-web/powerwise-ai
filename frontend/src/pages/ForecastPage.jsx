import { AlertTriangle, IndianRupee, Layers, Zap } from 'lucide-react'
import ActionSimulatorPanel from '../components/ActionSimulatorPanel'

const SLAB_BANDS = [
  { start: 0, end: 7, label: 'Off-Peak ₹7.40', bg: 'rgba(5, 150, 105, 0.06)' },
  { start: 7, end: 8, label: '', bg: 'transparent' },
  { start: 8, end: 9, label: 'Peak ₹9.30', bg: 'rgba(217, 119, 6, 0.07)' },
  { start: 9, end: 18, label: 'Standard ₹8.40', bg: 'transparent' },
  { start: 18, end: 23, label: 'Peak ₹9.30', bg: 'rgba(217, 119, 6, 0.07)' },
  { start: 23, end: 24, label: '', bg: 'transparent' },
]

export default function ForecastPage({
  summary,
  sanctionedLoadKw,
  peakThresholdW,
  setPeakThresholdW,
  dynamicAlerts,
  dynamicAlertCount,
  dynamicSavingsTotal,
}) {
  const maxHourW = Math.max(...dynamicAlerts.map((f) => f.predicted_kwh * 1000), 1)
  const yMaxW = Math.ceil(Math.max(maxHourW, peakThresholdW) / 250) * 250
  const yTicks = [0, 500, 1000, 1500].filter((t) => t <= yMaxW)
  const thresholdPct = (peakThresholdW / yMaxW) * 100
  const flaggedAlerts = dynamicAlerts.filter((f) => f.isAlert)

  return (
    <div className="page-stack">
      {/* 4 Headline KPI Cards */}
      <section className="kpi-grid">
        <div className="card">
          <div className="kpi-header">
            <span>24-Hour Forecast Usage</span>
            <Zap size={16} />
          </div>
          <div className="kpi-value">{Number(summary.total_predicted_kwh).toFixed(2)} kWh</div>
          <div className="kpi-sub">Next 24 hours predicted load</div>
        </div>

        <div className="card">
          <div className="kpi-header">
            <span>Estimated Daily Cost</span>
            <IndianRupee size={16} />
          </div>
          <div className="kpi-value">₹{Number(summary.total_est_cost_inr).toFixed(2)}</div>
          <div className="kpi-sub">24-hour tariff estimate</div>
        </div>

        <div className="card">
          <div className="kpi-header">
            <span>Load-Shift Savings</span>
            <AlertTriangle size={16} />
          </div>
          <div className="kpi-value savings">₹{dynamicSavingsTotal.toFixed(2)}</div>
          <div
            className="kpi-sub"
            title="Live savings use the unified 0.35 kWh essential base-load floor (₹1.90/kWh Peak-to-Off-Peak gap)"
          >
            {dynamicAlertCount} alerts &gt; {peakThresholdW} W · 0.35 kWh floor
          </div>
        </div>

        <div className="card">
          <div className="kpi-header">
            <span>Peak Alerts</span>
            <AlertTriangle size={16} />
          </div>
          <div className="kpi-value">{dynamicAlertCount}</div>
          <div className="kpi-sub">Peak hours strictly above {peakThresholdW} W</div>
        </div>
      </section>

      {/* Main 2-Column Row: 24h Chart + Advisory Load-Shifting Card */}
      <section className="main-grid">
        <div className="card">
          <div className="chart-header">
            <div>
              <h2 className="section-title">
                <Layers size={18} /> 24-Hour Load Forecast &amp; ToU Slab Zones
              </h2>
              <p className="section-desc" style={{ marginBottom: '0.6rem' }}>
                <span style={{ color: '#059669' }}>■ Off-Peak</span> ·{' '}
                <span style={{ color: '#0284C7' }}>■ Standard</span> ·{' '}
                <span style={{ color: '#D97706' }}>□ Peak ≤ {peakThresholdW} W</span> ·{' '}
                <span style={{ color: '#B45309' }}>■ Flagged Peak &gt; {peakThresholdW} W</span>
              </p>
            </div>
            <div className="slider-inline">
              <label htmlFor="peak-threshold-slider">Peak Alert Threshold (W):</label>
              <strong>{peakThresholdW} W</strong>
              <input
                id="peak-threshold-slider"
                type="range"
                min="500"
                max="1500"
                step="50"
                value={peakThresholdW}
                onChange={(e) => setPeakThresholdW(Number(e.target.value))}
              />
            </div>
          </div>

          {/* Chart Plot with Y-axis, ToU Bands, Shared Baseline, and X-axis */}
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'stretch' }}>
            {/* Y-Axis Labels */}
            <div
              style={{
                width: '48px',
                height: '210px',
                position: 'relative',
                fontSize: '0.68rem',
                color: '#64748B',
                flexShrink: 0,
              }}
            >
              {yTicks.map((tick) => (
                <span
                  key={tick}
                  style={{
                    position: 'absolute',
                    right: 0,
                    bottom: `${(tick / yMaxW) * 100}%`,
                    transform: 'translateY(50%)',
                  }}
                >
                  {tick} W
                </span>
              ))}
            </div>

            {/* Plot Area + X-Axis */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  position: 'relative',
                  height: '210px',
                  borderBottom: '1px solid #CBD5E1',
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: '3px',
                  paddingTop: '18px',
                }}
              >
                {/* ToU Background Bands */}
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    pointerEvents: 'none',
                    zIndex: 0,
                  }}
                >
                  {SLAB_BANDS.map((band) => (
                    <div
                      key={`${band.start}-${band.end}`}
                      style={{
                        flex: band.end - band.start,
                        background: band.bg,
                        borderRight: band.end < 24 ? '1px dashed rgba(156,163,175,0.12)' : 'none',
                        padding: '3px 4px',
                        fontSize: '0.64rem',
                        color: '#9ca3af',
                        overflow: 'hidden',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {band.label}
                    </div>
                  ))}
                </div>

                {/* Horizontal Gridlines */}
                {yTicks.map((tick) => (
                  <div
                    key={tick}
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: `${(tick / yMaxW) * 100}%`,
                      borderTop: '1px solid #E2E8F0',
                      pointerEvents: 'none',
                      zIndex: 1,
                    }}
                  />
                ))}

                {/* Dashed Peak Alert Threshold Line */}
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: `${Math.min(100, thresholdPct)}%`,
                    borderTop: '2px dashed #D97706',
                    pointerEvents: 'none',
                    zIndex: 3,
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      right: '4px',
                      top: '-18px',
                      background: '#FFFFFF',
                      color: '#B45309',
                      border: '1px solid #FDE68A',
                      borderRadius: '999px',
                      padding: '1px 6px',
                      fontSize: '0.65rem',
                      fontWeight: 600,
                    }}
                  >
                    Alert: {peakThresholdW} W
                  </span>
                </div>

                {/* 24 Bars on Shared y = 0 W Baseline */}
                {dynamicAlerts.map((f) => {
                  const watts = Math.round(f.predicted_kwh * 1000)
                  const heightPct = Math.max(2, (watts / yMaxW) * 100)
                  const slabLower = (f.slab_name ?? '').toLowerCase()
                  const isOffPeak = slabLower.includes('off')
                  const isPeakSlab = slabLower.includes('peak') && !isOffPeak

                  let bg = '#0284C7'
                  let border = 'none'
                  if (isOffPeak) {
                    bg = '#059669'
                  } else if (f.isAlert) {
                    bg = '#D97706'
                  } else if (isPeakSlab) {
                    bg = '#FEF3C7'
                    border = '1px solid #D97706'
                  }

                  const hr = f.forecast_hour.slice(11, 13)
                  const nextHr = String((Number(hr) + 1) % 24).padStart(2, '0')
                  const shiftableKwh = Math.max(0, f.predicted_kwh - 0.35)
                  const statusText = f.isAlert
                    ? `Flagged — Shift ${shiftableKwh.toFixed(3)} kWh · Save ₹${f.dynamicSavings.toFixed(2)}`
                    : isPeakSlab
                      ? 'Within threshold'
                      : 'Non-Peak slab'

                  return (
                    <div
                      key={f.forecast_hour}
                      style={{
                        flex: 1,
                        height: `${heightPct}%`,
                        background: bg,
                        border,
                        borderRadius: '4px 4px 0 0',
                        zIndex: 2,
                        cursor: 'pointer',
                      }}
                      title={`Hour: ${hr}:00–${nextHr}:00\nLoad: ${f.predicted_kwh.toFixed(3)} kWh · ${watts} W\nSlab: ${f.slab_name} · ₹${Number(f.rate_inr_per_kwh).toFixed(2)}/kWh\nHour Cost: ₹${Number(f.estimated_cost_inr).toFixed(2)}\nStatus: ${statusText}`}
                    />
                  )
                })}
              </div>

              {/* Separate X-Axis Row Strictly Below Baseline */}
              <div style={{ display: 'flex', gap: '3px', marginTop: '4px' }}>
                {dynamicAlerts.map((f, idx) => (
                  <div
                    key={f.forecast_hour}
                    style={{
                      flex: 1,
                      textAlign: 'center',
                      fontSize: '0.68rem',
                      color: '#9ca3af',
                    }}
                  >
                    {idx % 4 === 0 ? `${f.forecast_hour.slice(11, 13)}h` : ''}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <h2 className="section-title">
            <AlertTriangle size={18} /> Advisory Load-Shifting
          </h2>
          <p className="section-desc">
            Move deferrable loads (washing machine, geyser pre-heat, EV/inverter charging) to{' '}
            <strong>00:00–07:00 Off-Peak</strong>. Unified 0.35 kWh base-load floor.
          </p>
          <div className="alerts-list">
            {flaggedAlerts.length === 0 ? (
              <div className="alert-item">
                <span className="alert-text" style={{ color: '#9ca3af' }}>
                  No Peak-slab hours exceed {peakThresholdW} W. Lower the threshold to inspect shiftable peak alerts.
                </span>
              </div>
            ) : (
              flaggedAlerts.map((f) => (
                <div className="alert-item peak" key={f.forecast_hour}>
                  <span className="alert-hour">{f.forecast_hour.slice(11, 16)}</span>
                  <span className="alert-text">{f.recommendation}</span>
                  <span className="alert-save">Save ₹{f.dynamicSavings.toFixed(2)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <ActionSimulatorPanel
        forecasts={dynamicAlerts}
        summary={summary}
        sanctionedLoadKw={sanctionedLoadKw}
        peakThresholdW={peakThresholdW}
        dynamicAlertCount={dynamicAlertCount}
        dynamicSavingsTotal={dynamicSavingsTotal}
      />
    </div>
  )
}
