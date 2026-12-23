import { useState } from 'react'
import { ChevronDown, ChevronUp, Cpu } from 'lucide-react'

export default function ModelPage({ metrics, dynamicAlerts }) {
  const [tableOpen, setTableOpen] = useState(false)

  return (
    <div className="page-stack">
      <section className="main-grid">
        {/* XGBoost Forecast Error Card */}
        <div className="card">
          <div className="kpi-header">
            <span>XGBoost Forecast Error</span>
            <Cpu size={16} />
          </div>
          <div className="kpi-value">
            RMSE: {metrics?.rmse_kwh !== undefined ? `${metrics.rmse_kwh} kWh` : '—'}
          </div>
          <div className="kpi-sub">
            MAE: {metrics?.mae_kwh !== undefined ? `${metrics.mae_kwh} kWh` : '—'} · Test rows:{' '}
            {metrics?.test_rows ?? '—'} (lower error is better)
          </div>
        </div>

        {/* Model Summary Card */}
        <div className="card">
          <h2 className="section-title">Model Summary</h2>
          <p className="section-desc">
            <code>XGBRegressor</code> · 180 sequential shallow trees · <code>max_depth=4</code> ·
            chronological 80/20 split · 6 inputs: <code>hour</code>, <code>dayofweek</code>,{' '}
            <code>is_weekend</code>, <code>temperature_c</code>, <code>lag_1h_kwh</code>,{' '}
            <code>lag_24h_kwh</code>.
          </p>
          <p className="section-desc" style={{ marginBottom: 0 }}>
            <strong>Model grading</strong> evaluates unseen past test rows ({metrics?.test_rows ?? '—'}{' '}
            rows), whereas <strong>next-day forecasting</strong> runs a 24-hour recursive loop.
          </p>
        </div>
      </section>

      {/* Collapsible 24-Row FORECAST_ALERT Table */}
      <section className="card">
        <div className="chart-header" style={{ marginBottom: tableOpen ? '1rem' : 0 }}>
          <div>
            <h2 className="section-title">24-Row FORECAST_ALERT Table</h2>
            <p className="section-desc" style={{ marginBottom: 0 }}>
              Hourly predictions, tariff rates, shiftable kWh (0.35 kWh floor), and ₹1.90/kWh savings.
            </p>
          </div>
          <button
            type="button"
            className="toggle-btn"
            onClick={() => setTableOpen((prev) => !prev)}
          >
            {tableOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            {tableOpen ? 'Collapse Table' : 'Expand 24 Rows'}
          </button>
        </div>

        {tableOpen && (
          <div className="table-wrap" style={{ maxHeight: '380px', overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Hour</th>
                  <th>Predicted kWh</th>
                  <th>Avg Power (W)</th>
                  <th>Slab</th>
                  <th>Rate</th>
                  <th>Hour Cost</th>
                  <th>Flagged</th>
                  <th>Shiftable kWh</th>
                  <th>Shift Saving</th>
                </tr>
              </thead>
              <tbody>
                {dynamicAlerts.map((f) => {
                  const shiftableKwh = Math.max(0, f.predicted_kwh - 0.35)
                  return (
                    <tr key={f.forecast_hour}>
                      <td>{f.forecast_hour.slice(11, 16)}</td>
                      <td>{f.predicted_kwh.toFixed(3)}</td>
                      <td>{Math.round(f.predicted_kwh * 1000)} W</td>
                      <td>{f.slab_name}</td>
                      <td>₹{Number(f.rate_inr_per_kwh).toFixed(2)}</td>
                      <td>₹{Number(f.estimated_cost_inr).toFixed(2)}</td>
                      <td>{f.isAlert ? 'Yes' : 'No'}</td>
                      <td>{shiftableKwh.toFixed(2)}</td>
                      <td>₹{f.dynamicSavings.toFixed(2)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
