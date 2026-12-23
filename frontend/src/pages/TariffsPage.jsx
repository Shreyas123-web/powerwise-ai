import { useState } from 'react'

const DONUT_COLORS = ['#0284C7', '#059669', '#D97706', '#7C3AED', '#DC2626']

function getShortChipLabel(name) {
  const lower = name.toLowerCase()
  if (lower.includes('unmetered')) return { label: 'Base Load', raw: 'Unmetered' }
  if (lower.includes('sub_metering_3')) return { label: 'Water Heater & AC', raw: 'Sub_metering_3' }
  if (lower.includes('sub_metering_1')) return { label: 'Kitchen', raw: 'Sub_metering_1' }
  if (lower.includes('sub_metering_2')) return { label: 'Laundry', raw: 'Sub_metering_2' }
  return { label: name, raw: '' }
}

export default function TariffsPage({ dashboard, forecasts }) {
  const [selectedCategory, setSelectedCategory] = useState('ALL')

  const tariffs = dashboard?.tariffs ?? []
  const subMetering = dashboard?.sub_metering ?? []
  const dailyByCategory = dashboard?.daily_by_category ?? []
  const subTotal = subMetering.reduce((acc, s) => acc + s.total_kwh, 0) || 1

  const toggleCategory = (name) => {
    setSelectedCategory((prev) => (prev === name ? 'ALL' : name))
  }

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

  const selectedIdx = subMetering.findIndex((s) => s.appliance_name === selectedCategory)
  const selectedItem = selectedIdx >= 0 ? subMetering[selectedIdx] : null
  const selectedColor = selectedIdx >= 0 ? DONUT_COLORS[selectedIdx % DONUT_COLORS.length] : '#0284C7'
  const selectedPct = selectedItem ? ((selectedItem.total_kwh / subTotal) * 100).toFixed(1) : null
  const selectedIsShiftable = selectedItem
    ? !selectedItem.appliance_name.toLowerCase().includes('unmetered')
    : false

  const soloDaily = selectedItem
    ? dailyByCategory.map((d) => ({
        date: d.date,
        label: d.label,
        kwh: Number(d.values?.[selectedItem.appliance_name] ?? 0),
      }))
    : []
  const soloMaxDayKwh = Math.max(...soloDaily.map((d) => d.kwh), 0.1)
  const busiestDay = soloDaily.reduce(
    (best, cur) => (cur.kwh > best.kwh ? cur : best),
    { date: '—', label: '—', kwh: 0 }
  )

  return (
    <div className="page-stack">
      <section className="main-grid">
        {/* ToU Slab Breakdown */}
        <div className="card">
          <h2 className="section-title">ToU Slab Breakdown (24h Forecast)</h2>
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
            </div>
          </div>

          {/* Clickable Filter Chips */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.6rem', marginBottom: '0.85rem' }}>
            <button
              type="button"
              aria-pressed={selectedCategory === 'ALL'}
              onClick={() => setSelectedCategory('ALL')}
              className="toggle-btn"
              style={{
                padding: '0.28rem 0.65rem',
                fontSize: '0.75rem',
                background: selectedCategory === 'ALL' ? '#F0F9FF' : '#FFFFFF',
                borderColor: selectedCategory === 'ALL' ? '#BAE6FD' : '#CBD5E1',
                color: selectedCategory === 'ALL' ? '#0369A1' : '#475569',
                fontWeight: selectedCategory === 'ALL' ? 600 : 500,
              }}
            >
              All
            </button>
            {subMetering.map((s) => {
              const info = getShortChipLabel(s.appliance_name)
              const active = selectedCategory === s.appliance_name
              return (
                <button
                  key={s.appliance_name}
                  type="button"
                  aria-pressed={active}
                  title={info.raw ? `${info.label} (${info.raw})` : info.label}
                  onClick={() => toggleCategory(s.appliance_name)}
                  className="toggle-btn"
                  style={{
                    padding: '0.28rem 0.65rem',
                    fontSize: '0.75rem',
                    background: active ? '#F0F9FF' : '#FFFFFF',
                    borderColor: active ? '#BAE6FD' : '#CBD5E1',
                    color: active ? '#0369A1' : '#475569',
                    fontWeight: active ? 600 : 500,
                  }}
                >
                  {info.label}
                </button>
              )
            })}
          </div>

          <div className="donut-row">
            <div style={{ position: 'relative', width: '140px', height: '140px', flexShrink: 0 }}>
              <svg width="140" height="140" viewBox="0 0 42 42">
                {(() => {
                  let cumulative = 0
                  return subMetering.map((s, idx) => {
                    const pct = (s.total_kwh / subTotal) * 100
                    const dashArray = `${pct} ${100 - pct}`
                    const dashOffset = 25 - cumulative
                    cumulative += pct
                    const isShiftable = !s.appliance_name.toLowerCase().includes('unmetered')
                    const isSelected = selectedCategory === s.appliance_name
                    const opacity = selectedCategory === 'ALL' || isSelected ? 1 : 0.22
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
                        style={{ opacity, cursor: 'pointer', transition: 'opacity 0.2s ease' }}
                        onClick={() => toggleCategory(s.appliance_name)}
                      >
                        <title>{`${s.appliance_name}: ${pct.toFixed(1)}% (${isShiftable ? 'Shiftable' : 'Non-shiftable'})`}</title>
                      </circle>
                    )
                  })
                })()}
              </svg>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                  textAlign: 'center',
                  padding: '0 18px',
                }}
              >
                {selectedItem ? (
                  <>
                    <strong style={{ fontSize: '0.85rem', color: '#0F172A', lineHeight: 1.1 }}>
                      {selectedPct}%
                    </strong>
                    <span style={{ fontSize: '0.62rem', color: '#475569' }}>
                      {selectedItem.total_kwh.toFixed(1)} kWh
                    </span>
                  </>
                ) : (
                  <>
                    <strong style={{ fontSize: '0.82rem', color: '#0F172A', lineHeight: 1.1 }}>
                      {subTotal.toFixed(1)}
                    </strong>
                    <span style={{ fontSize: '0.62rem', color: '#64748B' }}>kWh (7d)</span>
                  </>
                )}
              </div>
            </div>

            <div className="donut-legend" style={{ flex: 1 }}>
              {subMetering.map((s, idx) => {
                const isShiftable = !s.appliance_name.toLowerCase().includes('unmetered')
                const isSelected = selectedCategory === s.appliance_name
                const dimmed = selectedCategory !== 'ALL' && !isSelected
                return (
                  <button
                    key={s.appliance_name}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleCategory(s.appliance_name)}
                    className="legend-item"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      padding: '0.15rem 0',
                      textAlign: 'left',
                      cursor: 'pointer',
                      opacity: dimmed ? 0.45 : 1,
                      fontWeight: isSelected ? 600 : 400,
                      color: '#334155',
                    }}
                  >
                    <span
                      className="legend-dot"
                      style={{ background: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                    />
                    <span>
                      {s.appliance_name}:{' '}
                      <strong>{((s.total_kwh / subTotal) * 100).toFixed(1)}%</strong> (
                      {s.total_kwh.toFixed(1)} kWh · {isShiftable ? 'Shiftable' : 'Base'})
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Solo Focus Panel */}
          {selectedItem && (
            <div
              style={{
                marginTop: '1rem',
                padding: '0.85rem 1rem',
                borderRadius: '10px',
                background: '#F1F5F9',
                border: '1px solid #E2E8F0',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.6rem' }}>
                <strong style={{ fontSize: '0.85rem', color: '#0F172A' }}>
                  Solo Focus: {selectedItem.appliance_name}
                </strong>
                <span
                  className="status-pill"
                  style={{
                    padding: '0.15rem 0.55rem',
                    fontSize: '0.7rem',
                    background: selectedIsShiftable ? '#ECFDF5' : '#F8FAFC',
                    color: selectedIsShiftable ? '#059669' : '#475569',
                    borderColor: selectedIsShiftable ? '#A7F3D0' : '#CBD5E1',
                  }}
                >
                  {selectedIsShiftable ? 'Shiftable' : 'Base Load'}
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.78rem', color: '#334155', marginBottom: soloDaily.length ? '0.75rem' : 0 }}>
                <span>
                  7-Day Total: <strong>{selectedItem.total_kwh.toFixed(1)} kWh</strong>
                </span>
                <span>
                  Share: <strong>{selectedPct}%</strong>
                </span>
                <span>
                  Daily Avg: <strong>{(selectedItem.total_kwh / 7).toFixed(2)} kWh</strong>
                </span>
                {soloDaily.length > 0 && (
                  <span>
                    Busiest Day: <strong>{busiestDay.date} ({busiestDay.kwh.toFixed(1)} kWh)</strong>
                  </span>
                )}
              </div>

              {soloDaily.length > 0 && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '72px', borderBottom: '1px solid #CBD5E1', paddingTop: '6px' }}>
                    {soloDaily.map((d) => (
                      <div
                        key={d.date}
                        style={{
                          flex: 1,
                          height: `${Math.max(8, (d.kwh / soloMaxDayKwh) * 100)}%`,
                          background: selectedColor,
                          borderRadius: '4px 4px 0 0',
                        }}
                        title={`${d.date}: ${d.kwh.toFixed(2)} kWh`}
                      />
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: '6px', marginTop: '3px' }}>
                    {soloDaily.map((d) => (
                      <div key={d.date} style={{ flex: 1, textAlign: 'center', fontSize: '0.66rem', color: '#64748B' }}>
                        {d.label}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
