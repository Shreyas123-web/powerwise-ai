import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Cpu } from 'lucide-react'
import { authFetch } from '../api'

export default function ModelAccuracyPanel() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showWhy, setShowWhy] = useState(false)

  useEffect(() => {
    authFetch('/api/model-accuracy')
      .then(async (res) => {
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          throw new Error(err.detail || `HTTP ${res.status}`)
        }
        return res.json()
      })
      .then((json) => {
        setData(json)
        setLoading(false)
      })
      .catch((err) => {
        setError(err.message)
        setLoading(false)
      })
  }, [])

  if (loading) {
    return (
      <section className="card" style={{ marginTop: '1.1rem' }}>
        <h2 className="section-title">Model Validation</h2>
        <p className="section-desc" style={{ marginBottom: 0 }}>
          Loading evaluation metrics from /api/model-accuracy...
        </p>
      </section>
    )
  }

  if (error || !data) {
    return (
      <section className="card" style={{ marginTop: '1.1rem', background: '#FFFBEB', borderColor: '#FCD34D' }}>
        <h2 className="section-title">Model Validation</h2>
        <p className="section-desc" style={{ color: '#78350F', marginBottom: 0 }}>
          Unable to load /api/model-accuracy: {error || 'No data'}
        </p>
      </section>
    )
  }

  const ratio = data.mae_kwh > 0 ? (data.rmse_kwh / data.mae_kwh).toFixed(2) : '—'
  const maePct = data.rmse_kwh > 0 ? Math.min(100, (data.mae_kwh / data.rmse_kwh) * 100) : 0
  const series = data.series_48h ?? []
  const maxKwh = Math.max(
    ...series.map((p) => Math.max(p.actual_kwh, p.predicted_kwh)),
    1
  )

  const chartW = 680
  const chartH = 160
  const padL = 36
  const padR = 12
  const padT = 12
  const padB = 22
  const plotW = chartW - padL - padR
  const plotH = chartH - padT - padB

  const toX = (idx) =>
    series.length > 1 ? padL + (idx / (series.length - 1)) * plotW : padL
  const toY = (val) => padT + plotH - (val / maxKwh) * plotH

  const actualPoints = series.map((p, i) => `${toX(i)},${toY(p.actual_kwh)}`).join(' ')
  const predPoints = series.map((p, i) => `${toX(i)},${toY(p.predicted_kwh)}`).join(' ')

  return (
    <section className="card" style={{ marginTop: '1.1rem' }}>
      <div className="chart-header" style={{ marginBottom: '0.9rem' }}>
        <div>
          <h2 className="section-title">
            <Cpu size={18} /> Model Validation
          </h2>
          <p className="section-desc" style={{ marginBottom: 0 }}>
            Held-out chronological evaluation (no future-value leakage)
          </p>
        </div>
        <span
          className="status-pill"
          style={{
            background: '#F0F9FF',
            color: '#0369A1',
            borderColor: '#BAE6FD',
          }}
        >
          {Number(data.train_rows).toLocaleString()} train / {Number(data.test_rows).toLocaleString()} test rows
        </span>
      </div>

      {/* 4 KPI Cards */}
      <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
        <div className="card" style={{ background: '#F1F5F9', borderColor: '#E2E8F0' }}>
          <div className="kpi-header">
            <span>Daily Accuracy</span>
          </div>
          <div className="kpi-value savings">{data.daily_accuracy_pct}%</div>
          <div className="kpi-sub">24-hr total energy</div>
        </div>

        <div className="card" style={{ background: '#F1F5F9', borderColor: '#E2E8F0' }}>
          <div className="kpi-header">
            <span>Peak-Alert Accuracy</span>
          </div>
          <div className="kpi-value">{data.peak_alert?.accuracy_pct}%</div>
          <div className="kpi-sub">&gt; 1,000 W threshold</div>
        </div>

        <div className="card" style={{ background: '#F1F5F9', borderColor: '#E2E8F0' }}>
          <div className="kpi-header">
            <span>MAE</span>
          </div>
          <div className="kpi-value">{Number(data.mae_kwh).toFixed(4)} kWh</div>
          <div className="kpi-sub">Linear avg error</div>
        </div>

        <div className="card" style={{ background: '#F1F5F9', borderColor: '#E2E8F0' }}>
          <div className="kpi-header">
            <span>RMSE</span>
          </div>
          <div className="kpi-value">{Number(data.rmse_kwh).toFixed(4)} kWh</div>
          <div className="kpi-sub">{ratio}× MAE (spike-sensitive)</div>
        </div>
      </div>

      {/* Horizontal MAE vs RMSE Comparison Bar + Collapsible Explanation */}
      <div
        style={{
          padding: '0.85rem 1rem',
          borderRadius: '10px',
          border: '1px solid #E2E8F0',
          background: '#F1F5F9',
          marginBottom: '1rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
          <span style={{ fontSize: '0.82rem', color: '#475569' }}>
            MAE relative to RMSE ({maePct.toFixed(1)}%) · <strong>RMSE / MAE = {ratio}×</strong>
          </span>
          <button
            type="button"
            className="toggle-btn"
            onClick={() => setShowWhy((prev) => !prev)}
          >
            {showWhy ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            Why is RMSE &gt; MAE?
          </button>
        </div>

        <div style={{ height: '10px', borderRadius: '999px', background: '#E2E8F0', overflow: 'hidden' }}>
          <div
            style={{
              width: `${maePct}%`,
              height: '100%',
              background: '#059669',
              borderRadius: '999px',
            }}
          />
        </div>

        {showWhy && (
          <p className="section-desc" style={{ marginTop: '0.65rem', marginBottom: 0 }}>
            MAE weights every miss equally, while RMSE squares errors before averaging so occasional
            high-load appliance bursts pull RMSE higher; across a full 24-hour day, positive and
            negative timing misses largely cancel out, giving higher daily total accuracy.
          </p>
        )}
      </div>

      {/* 48-Hour Actual vs Predicted Line Chart */}
      {series.length > 0 && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>
              48-Hour Actual vs. Predicted (kWh)
            </span>
            <span style={{ fontSize: '0.75rem', color: '#64748B' }}>
              <span style={{ color: '#059669' }}>━ Actual</span> ·{' '}
              <span style={{ color: '#0284C7' }}>━ Predicted</span>
            </span>
          </div>
          <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
            {/* Y-axis label */}
            <text x="4" y="14" fill="#64748B" fontSize="9">
              {maxKwh.toFixed(1)} kWh
            </text>
            <text x="4" y={chartH - padB} fill="#64748B" fontSize="9">
              0 kWh
            </text>

            {/* Baseline */}
            <line
              x1={padL}
              y1={chartH - padB}
              x2={chartW - padR}
              y2={chartH - padB}
              stroke="#CBD5E1"
              strokeWidth="1"
            />

            {/* Actual & Predicted Polylines */}
            <polyline
              fill="none"
              stroke="#059669"
              strokeWidth="2"
              points={actualPoints}
            />
            <polyline
              fill="none"
              stroke="#0284C7"
              strokeWidth="2"
              strokeDasharray="4 2"
              points={predPoints}
            />

            {/* Interactive Hover Points */}
            {series.map((p, i) => (
              <circle
                key={p.hour}
                cx={toX(i)}
                cy={toY(p.actual_kwh)}
                r="3"
                fill="#059669"
                opacity="0.85"
              >
                <title>{`Hour ${p.hour}: Actual ${p.actual_kwh} kWh | Predicted ${p.predicted_kwh} kWh`}</title>
              </circle>
            ))}
          </svg>
        </div>
      )}

      {/* (#4) Baseline Comparison: XGBoost vs. Same Hour Yesterday */}
      {data.baseline_comparison && (
        <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <h3 style={{ fontSize: '0.92rem', fontWeight: 600, color: '#0F172A' }}>
              Baseline Comparison: XGBoost vs. Same Hour Yesterday
            </h3>
            <span style={{ fontSize: '0.75rem', color: '#64748B' }}>
              {data.baseline_comparison.matched_rows} aligned test rows
            </span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>XGBoost</th>
                  <th>Same Hour Yesterday</th>
                  <th>Difference</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>MAE (kWh)</td>
                  <td><strong>{data.baseline_comparison.xgboost.mae_kwh.toFixed(4)}</strong></td>
                  <td>{data.baseline_comparison.naive.mae_kwh.toFixed(4)}</td>
                  <td style={{ color: '#059669', fontWeight: 600 }}>
                    {data.baseline_comparison.delta.mae_improvement_pct >= 0 ? '+' : ''}
                    {data.baseline_comparison.delta.mae_improvement_pct}% better
                  </td>
                </tr>
                <tr>
                  <td>RMSE (kWh)</td>
                  <td><strong>{data.baseline_comparison.xgboost.rmse_kwh.toFixed(4)}</strong></td>
                  <td>{data.baseline_comparison.naive.rmse_kwh.toFixed(4)}</td>
                  <td style={{ color: '#059669', fontWeight: 600 }}>
                    {data.baseline_comparison.delta.rmse_improvement_pct >= 0 ? '+' : ''}
                    {data.baseline_comparison.delta.rmse_improvement_pct}% better
                  </td>
                </tr>
                <tr>
                  <td>Daily Accuracy</td>
                  <td><strong>{data.baseline_comparison.xgboost.daily_accuracy_pct}%</strong></td>
                  <td>{data.baseline_comparison.naive.daily_accuracy_pct}%</td>
                  <td style={{ color: '#059669', fontWeight: 600 }}>
                    {data.baseline_comparison.delta.daily_accuracy_delta_pts >= 0 ? '+' : ''}
                    {data.baseline_comparison.delta.daily_accuracy_delta_pts} pts
                  </td>
                </tr>
                <tr>
                  <td>Peak-Alert Accuracy</td>
                  <td><strong>{data.baseline_comparison.xgboost.peak_alert_accuracy_pct}%</strong></td>
                  <td>{data.baseline_comparison.naive.peak_alert_accuracy_pct}%</td>
                  <td style={{ color: '#059669', fontWeight: 600 }}>
                    {data.baseline_comparison.delta.peak_accuracy_delta_pts >= 0 ? '+' : ''}
                    {data.baseline_comparison.delta.peak_accuracy_delta_pts} pts
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* (#6) Historical Unusual-Usage Alerts */}
      {data.unusual_usage_alerts && (
        <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.4rem' }}>
            <h3 style={{ fontSize: '0.92rem', fontWeight: 600, color: '#0F172A' }}>
              Historical Unusual-Usage Alerts ({data.unusual_usage_alerts.alert_count} / {data.unusual_usage_alerts.evaluated_rows} hrs · {data.unusual_usage_alerts.alert_rate_pct}%)
            </h3>
            <span style={{ fontSize: '0.75rem', color: '#64748B' }}>
              Rule: {data.unusual_usage_alerts.rule} (&gt; {data.unusual_usage_alerts.threshold_kwh} kWh)
            </span>
          </div>
          <p className="section-desc" style={{ marginBottom: '0.6rem' }}>
            Top 5 hours where actual usage far exceeded the forecast (possible unscheduled heavy load).
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actual</th>
                  <th>Predicted</th>
                  <th>Excess</th>
                  <th>Severity</th>
                </tr>
              </thead>
              <tbody>
                {data.unusual_usage_alerts.top_alerts.map((a) => (
                  <tr key={a.timestamp}>
                    <td>{a.timestamp}</td>
                    <td>{a.actual_kwh.toFixed(3)} kWh</td>
                    <td>{a.predicted_kwh.toFixed(3)} kWh</td>
                    <td><strong>+{a.excess_kwh.toFixed(3)} kWh</strong></td>
                    <td>
                      <span
                        className="status-pill"
                        style={{
                          padding: '0.15rem 0.5rem',
                          fontSize: '0.72rem',
                          background: a.severity === 'High' ? '#FEF2F2' : '#FFFBEB',
                          color: a.severity === 'High' ? '#DC2626' : '#D97706',
                          borderColor: a.severity === 'High' ? '#FECACA' : '#FDE68A',
                        }}
                      >
                        {a.severity}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}
