const DONUT_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#a78bfa', '#f87171']

export default function TariffsPage({ dashboard, forecasts }) {
  const tariffs = dashboard?.tariffs ?? []
  const subMetering = dashboard?.sub_metering ?? []
  const subTotal = subMetering.reduce((acc, s) => acc + s.total_kwh, 0) || 1

  // Compute kWh, avg W, and ₹ subtotal per slab from the 24 hourly forecast rows
  const slabStats = tariffs.map((t) => {
    const matching = forecasts.filter((f) => f.slab_name === t.slab_name)
    const totalKwh = matching.reduce((acc, f) => acc + f.predicted_kwh, 0)
    const avgWatts = matching.length > 0 ? (totalKwh / matching.length) * 1000 : 0
    const subtotalInr = totalKwh * t.rate_inr_per_kwh
    return {
      ...t,
      hoursCount: matching.length,
      totalKwh,
      avgWatts,
      subtotalInr,
    }
  })

  return (
    <div className="page-stack">
      <section className="main-grid">
        {/* Empirical ToU Slab Breakdown */}
        <div className="card">
          <h2 className="section-title">Empirical ToU Slab Breakdown (24h Forecast)</h2>
          <p className="section-desc">
            Derived from UCI dataset load percentiles (25th/75th) and electricity_bill_dataset.csv
            (₹7.40 / ₹8.40 / ₹9.30/kWh) — not official utility rates.
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Slab</th>
                  <th>Window</th>
                  <th>Rate</th>
                  <th>Total kWh</th>
                  <th>Avg Power</th>
                  <th>Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {slabStats.map((s) => (
                  <tr key={s.slab_id}>
                    <td>
                      <strong>{s.slab_name}</strong>
                    </td>
                    <td>
                      {String(s.start_hour).padStart(2, '0')}:00–{String(s.end_hour).padStart(2, '0')}:00
                    </td>
                    <td>₹{Number(s.rate_inr_per_kwh).toFixed(2)}/kWh</td>
                    <td>{s.totalKwh.toFixed(2)} kWh</td>
                    <td>{Math.round(s.avgWatts)} W</td>
                    <td>₹{s.subtotalInr.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 7-Day Sub-Metered Load Share Donut Chart */}
        <div className="card">
          <div className="chart-header">
            <div>
              <h2 className="section-title">7-Day Sub-Metered Load Share</h2>
              <p className="section-desc">Saved 7-Day Snapshot (Dec 15)</p>
            </div>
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
          </div>

          <div className="donut-row">
            <svg width="130" height="130" viewBox="0 0 42 42">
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
            <div className="donut-legend">
              {subMetering.map((s, idx) => {
                const isShiftable = !s.appliance_name.toLowerCase().includes('unmetered')
                return (
                  <div key={s.appliance_name} className="legend-item">
                    <span
                      className="legend-dot"
                      style={{ background: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                    />
                    <span>
                      {s.appliance_name}:{' '}
                      <strong>{((s.total_kwh / subTotal) * 100).toFixed(1)}%</strong> (
                      {s.total_kwh.toFixed(1)} kWh · {isShiftable ? 'Shiftable' : 'Base'})
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      {/* KERC FY 2026-27 Tariff Context Callout */}
      <section className="card">
        <h2 className="section-title">Tariff Context: KERC FY 2026–27 Karnataka LT-1</h2>
        <p className="section-desc" style={{ marginBottom: 0 }}>
          Under KERC FY 2026–27, domestic LT-1 consumers pay a flat energy charge of{' '}
          <strong>₹5.80/unit</strong> + <strong>₹150/kW</strong> fixed charge +{' '}
          <strong>₹0.35/unit</strong> P&amp;G + <strong>9%</strong> electricity tax on energy +
          variable FPPCA/true-up. PowerWise AI simulates residential Time-of-Use (ToU) slabs for
          future smart-meter readiness.
        </p>
      </section>
    </div>
  )
}
