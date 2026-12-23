import { useEffect, useMemo, useState } from 'react'
import { Download, RotateCcw, Sliders, Sparkles } from 'lucide-react'

const DEFAULT_APPLIANCES = [
  { id: 'geyser', name: 'Water Heater / Geyser', defaultKwh: 1.5 },
  { id: 'kitchen', name: 'Kitchen (Oven/Dishwasher)', defaultKwh: 1.2 },
  { id: 'laundry', name: 'Laundry (Washer/Dryer)', defaultKwh: 1.0 },
]

export default function ActionSimulatorPanel({
  forecasts,
  summary,
  sanctionedLoadKw,
  peakThresholdW,
  dynamicAlertCount,
  dynamicSavingsTotal,
}) {
  const hasForecasts = forecasts && forecasts.length > 0

  // Identify highest-rate peak hour and lowest-rate off-peak hour from live API data
  const { defaultFromIdx, defaultToIdx, peakRate, offPeakRate } = useMemo(() => {
    if (!hasForecasts) {
      return { defaultFromIdx: 0, defaultToIdx: 0, peakRate: 0, offPeakRate: 0 }
    }
    let maxIdx = 0
    let minIdx = 0
    forecasts.forEach((f, i) => {
      if (
        f.rate_inr_per_kwh > forecasts[maxIdx].rate_inr_per_kwh ||
        (f.rate_inr_per_kwh === forecasts[maxIdx].rate_inr_per_kwh &&
          f.predicted_kwh > forecasts[maxIdx].predicted_kwh)
      ) {
        maxIdx = i
      }
      if (
        f.rate_inr_per_kwh < forecasts[minIdx].rate_inr_per_kwh ||
        (f.rate_inr_per_kwh === forecasts[minIdx].rate_inr_per_kwh &&
          f.predicted_kwh < forecasts[minIdx].predicted_kwh)
      ) {
        minIdx = i
      }
    })
    return {
      defaultFromIdx: maxIdx,
      defaultToIdx: minIdx,
      peakRate: Number(forecasts[maxIdx].rate_inr_per_kwh),
      offPeakRate: Number(forecasts[minIdx].rate_inr_per_kwh),
    }
  }, [forecasts, hasForecasts])

  const [shifts, setShifts] = useState(() =>
    DEFAULT_APPLIANCES.map((a) => ({
      ...a,
      enabled: false,
      kwh: a.defaultKwh,
      fromIdx: 0,
      toIdx: 0,
    }))
  )

  // Sync default from/to indices once forecasts load
  useEffect(() => {
    if (!hasForecasts) return
    setShifts((prev) =>
      prev.map((s) => ({
        ...s,
        fromIdx: defaultFromIdx,
        toIdx: defaultToIdx,
      }))
    )
  }, [hasForecasts, defaultFromIdx, defaultToIdx])

  const baseDailyCost = Number(summary?.total_est_cost_inr ?? 0)
  const baseDailyKwh = Number(summary?.total_predicted_kwh ?? 0)
  const defaultBudget = Math.max(500, Math.ceil((baseDailyCost * 30) / 500) * 500)

  const [budget, setBudget] = useState(() => {
    const saved = localStorage.getItem('powerwise_monthly_budget')
    return saved ? Number(saved) : defaultBudget
  })

  useEffect(() => {
    if (!localStorage.getItem('powerwise_monthly_budget') && baseDailyCost > 0) {
      setBudget(Math.max(500, Math.ceil((baseDailyCost * 30) / 500) * 500))
    }
  }, [baseDailyCost])

  const handleBudgetChange = (val) => {
    const num = Math.max(0, Number(val) || 0)
    setBudget(num)
    localStorage.setItem('powerwise_monthly_budget', String(num))
  }

  const updateShift = (id, patch) => {
    setShifts((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }

  const resetShifts = () => {
    setShifts(
      DEFAULT_APPLIANCES.map((a) => ({
        ...a,
        enabled: false,
        kwh: a.defaultKwh,
        fromIdx: defaultFromIdx,
        toIdx: defaultToIdx,
      }))
    )
  }

  // Recalculate 24 hourly slots
  const simData = useMemo(() => {
    const activeShifts = shifts.filter((s) => s.enabled)
    const simHours = forecasts.map((f) => ({
      ...f,
      simKwh: f.predicted_kwh,
    }))

    activeShifts.forEach((s) => {
      if (simHours[s.fromIdx]) {
        simHours[s.fromIdx].simKwh = Math.max(0, simHours[s.fromIdx].simKwh - s.kwh)
      }
      if (simHours[s.toIdx]) {
        simHours[s.toIdx].simKwh += s.kwh
      }
    })

    const thresholdKwh = peakThresholdW / 1000
    let simCost = 0
    let simPeakCount = 0
    let maxHourKw = 0

    simHours.forEach((h) => {
      simCost += h.simKwh * h.rate_inr_per_kwh
      if (h.simKwh > maxHourKw) maxHourKw = h.simKwh
      const slabLower = (h.slab_name ?? '').toLowerCase()
      const isPeak = slabLower.includes('peak') && !slabLower.includes('off')
      if (isPeak && h.simKwh > thresholdKwh) simPeakCount += 1
    })

    return {
      anyActive: activeShifts.length > 0,
      simHours,
      simCost,
      netDelta: simCost - baseDailyCost,
      simPeakCount,
      maxHourKw,
    }
  }, [forecasts, shifts, peakThresholdW, baseDailyCost])

  const exportCsv = () => {
    const headers = [
      'Hour',
      'Slab',
      'Rate_INR_per_kWh',
      'Base_Forecast_kWh',
      'Base_Cost_INR',
      'Peak_Alert',
      'Simulated_kWh',
      'Simulated_Cost_INR',
    ]
    const rows = simData.simHours.map((h) => {
      const slabLower = (h.slab_name ?? '').toLowerCase()
      const isPeak = slabLower.includes('peak') && !slabLower.includes('off')
      const flagged = isPeak && h.predicted_kwh > peakThresholdW / 1000 ? 'YES' : 'NO'
      return [
        h.forecast_hour,
        h.slab_name,
        Number(h.rate_inr_per_kwh).toFixed(2),
        h.predicted_kwh.toFixed(3),
        Number(h.estimated_cost_inr).toFixed(2),
        flagged,
        h.simKwh.toFixed(3),
        (h.simKwh * h.rate_inr_per_kwh).toFixed(2),
      ].join(',')
    })
    const csv = [headers.join(','), ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'powerwise_24h_plan.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!hasForecasts) return null

  const rateGap = Math.max(0, peakRate - offPeakRate)
  const capPct = sanctionedLoadKw > 0 ? (simData.maxHourKw / sanctionedLoadKw) * 100 : 0
  const guardrailColor = capPct > 100 ? '#DC2626' : capPct >= 85 ? '#D97706' : '#059669'
  const guardrailBg = capPct > 100 ? '#FEF2F2' : capPct >= 85 ? '#FFFBEB' : '#ECFDF5'

  const activeDailyCost = simData.anyActive ? simData.simCost : baseDailyCost
  const monthlyEstimate = activeDailyCost * 30
  const budgetPct = budget > 0 ? (monthlyEstimate / budget) * 100 : 0
  const budgetBarColor = budgetPct > 100 ? '#DC2626' : budgetPct >= 85 ? '#D97706' : '#059669'
  const maxStripKwh = Math.max(...simData.simHours.map((h) => Math.max(h.predicted_kwh, h.simKwh)), 1)

  return (
    <div className="page-stack">
      {/* A. Offline Daily Action Briefing + CSV Export */}
      <section
        className="card"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
          flexWrap: 'wrap',
          background: '#F0F9FF',
          borderColor: '#BAE6FD',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flex: 1, minWidth: '240px' }}>
          <Sparkles size={18} color="#0369A1" style={{ flexShrink: 0 }} />
          <p style={{ fontSize: '0.84rem', color: '#0F172A' }}>
            <strong>Daily Briefing:</strong> Forecasted 24h usage is{' '}
            <strong>{baseDailyKwh.toFixed(2)} kWh</strong> (₹{baseDailyCost.toFixed(2)}), with{' '}
            <strong>{dynamicAlertCount} peak-alert hours</strong> (&gt; {peakThresholdW} W) and{' '}
            <strong>₹{dynamicSavingsTotal.toFixed(2)}</strong> in potential ToU shift savings.
          </p>
        </div>
        <button type="button" className="toggle-btn" onClick={exportCsv}>
          <Download size={15} />
          Export 24h Plan (CSV)
        </button>
      </section>

      <section className="main-grid">
        {/* B. (#1) Appliance Shift Recommendations */}
        <div className="card">
          <h2 className="section-title">Appliance Shift Recommendations</h2>
          <p className="section-desc">
            Avoid <strong>{forecasts[defaultFromIdx].forecast_hour.slice(11, 16)}</strong> (₹
            {peakRate.toFixed(2)}/kWh) and shift flexible runs to{' '}
            <strong>{forecasts[defaultToIdx].forecast_hour.slice(11, 16)}</strong> (₹
            {offPeakRate.toFixed(2)}/kWh). <em>Illustrative single-run estimates:</em>
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            {DEFAULT_APPLIANCES.map((a) => {
              const estSave = a.defaultKwh * rateGap
              return (
                <div className="alert-item" key={a.id}>
                  <span className="alert-text">
                    <strong>{a.name}</strong> ({a.defaultKwh.toFixed(1)} kWh run): Shift to Off-Peak
                  </span>
                  <span className="alert-save">~₹{estSave.toFixed(2)} / run</span>
                </div>
              )
            })}
          </div>
        </div>

        {/* D. (#5) Monthly Bill Estimate + Budget Guard */}
        <div className="card">
          <h2 className="section-title">Monthly Bill Estimate &amp; Budget Guard</h2>
          <p className="section-desc">
            Linear 30-day estimate from today&apos;s forecast — excludes progressive utility slabs
            and fixed charges.
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <div className="kpi-value">₹{monthlyEstimate.toFixed(2)}</div>
              <div className="kpi-sub">
                {simData.anyActive ? 'Simulated 30-day projection' : 'Baseline 30-day projection'}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem' }}>
              <label htmlFor="monthly-budget-input" style={{ color: '#475569' }}>
                Monthly budget (₹):
              </label>
              <input
                id="monthly-budget-input"
                type="number"
                min="0"
                step="100"
                value={budget}
                onChange={(e) => handleBudgetChange(e.target.value)}
                style={{
                  width: '92px',
                  padding: '0.3rem 0.5rem',
                  borderRadius: '6px',
                  border: '1px solid #CBD5E1',
                  color: '#0F172A',
                  fontSize: '0.82rem',
                }}
              />
            </div>
          </div>

          <div style={{ height: '10px', borderRadius: '999px', background: '#E2E8F0', overflow: 'hidden', marginBottom: '0.45rem' }}>
            <div
              style={{
                width: `${Math.min(100, budgetPct)}%`,
                height: '100%',
                background: budgetBarColor,
                borderRadius: '999px',
              }}
            />
          </div>
          <div style={{ fontSize: '0.78rem', color: budgetBarColor, fontWeight: 600 }}>
            {budgetPct.toFixed(1)}% of budget ·{' '}
            {monthlyEstimate <= budget
              ? `₹${(budget - monthlyEstimate).toFixed(2)} remaining`
              : `₹${(monthlyEstimate - budget).toFixed(2)} over budget`}
          </div>
        </div>
      </section>

      {/* C. (#3) Hour-Picker What-If Simulator */}
      <section className="card">
        <div className="chart-header" style={{ marginBottom: '0.85rem' }}>
          <div>
            <h2 className="section-title">
              <Sliders size={18} /> Hour-Picker What-If Simulator
            </h2>
            <p className="section-desc" style={{ marginBottom: 0 }}>
              Simulate shifting appliance runs between hours and check the Sanctioned Load (
              {sanctionedLoadKw} kW) guardrail.
            </p>
          </div>
          <button type="button" className="toggle-btn" onClick={resetShifts}>
            <RotateCcw size={14} /> Reset
          </button>
        </div>

        <div className="table-wrap" style={{ marginBottom: '0.9rem' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Appliance</th>
                <th>Action</th>
                <th>Run kWh</th>
                <th>Move From</th>
                <th>Move To</th>
              </tr>
            </thead>
            <tbody>
              {shifts.map((s) => (
                <tr key={s.id}>
                  <td><strong>{s.name}</strong></td>
                  <td>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={s.enabled}
                        onChange={(e) => updateShift(s.id, { enabled: e.target.checked })}
                      />
                      {s.enabled ? 'Simulate shift' : 'Keep as forecast'}
                    </label>
                  </td>
                  <td>
                    <input
                      type="number"
                      min="0.1"
                      max="5"
                      step="0.1"
                      value={s.kwh}
                      onChange={(e) => updateShift(s.id, { kwh: Math.max(0.1, Number(e.target.value) || 0.1) })}
                      style={{ width: '64px', padding: '0.2rem 0.35rem', borderRadius: '6px', border: '1px solid #CBD5E1' }}
                    />
                  </td>
                  <td>
                    <select
                      value={s.fromIdx}
                      onChange={(e) => updateShift(s.id, { fromIdx: Number(e.target.value) })}
                      style={{ padding: '0.25rem', borderRadius: '6px', border: '1px solid #CBD5E1' }}
                    >
                      {forecasts.map((f, idx) => (
                        <option key={f.forecast_hour} value={idx}>
                          {f.forecast_hour.slice(11, 16)} (₹{Number(f.rate_inr_per_kwh).toFixed(2)})
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select
                      value={s.toIdx}
                      onChange={(e) => updateShift(s.id, { toIdx: Number(e.target.value) })}
                      style={{ padding: '0.25rem', borderRadius: '6px', border: '1px solid #CBD5E1' }}
                    >
                      {forecasts.map((f, idx) => (
                        <option key={f.forecast_hour} value={idx}>
                          {f.forecast_hour.slice(11, 16)} (₹{Number(f.rate_inr_per_kwh).toFixed(2)})
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Live Simulator Readout & Sanctioned-Load Guardrail */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.82rem', color: '#334155' }}>
            <span>
              Simulated 24h Cost: <strong>₹{simData.simCost.toFixed(2)}</strong> (
              {simData.netDelta <= 0 ? `−₹${Math.abs(simData.netDelta).toFixed(2)}` : `+₹${simData.netDelta.toFixed(2)}`} vs baseline)
            </span>
            <span>
              Peak Alerts: <strong>{simData.simPeakCount}</strong> (vs {dynamicAlertCount} baseline)
            </span>
            <span>
              Max Hour Load: <strong>{simData.maxHourKw.toFixed(2)} kW</strong>
            </span>
          </div>

          <span
            className="status-pill"
            style={{
              background: guardrailBg,
              color: guardrailColor,
              borderColor: guardrailColor,
            }}
          >
            {capPct > 100
              ? 'Avoid stacking appliances into the same hour — exceeds sanctioned load'
              : capPct >= 85
                ? `Near Sanctioned Load (${capPct.toFixed(0)}%)`
                : `Within Sanctioned Load (${capPct.toFixed(0)}%)`}
          </span>
        </div>

        {/* Mini 24h Baseline vs Simulated Comparison Strip */}
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '64px', borderBottom: '1px solid #CBD5E1', paddingTop: '6px' }}>
          {simData.simHours.map((h) => (
            <div
              key={h.forecast_hour}
              style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', gap: '1px' }}
              title={`${h.forecast_hour.slice(11, 16)}: Base ${h.predicted_kwh.toFixed(2)} kWh | Sim ${h.simKwh.toFixed(2)} kWh`}
            >
              <div style={{ flex: 1, height: `${Math.max(6, (h.predicted_kwh / maxStripKwh) * 100)}%`, background: '#CBD5E1', borderRadius: '2px 2px 0 0' }} />
              <div style={{ flex: 1, height: `${Math.max(6, (h.simKwh / maxStripKwh) * 100)}%`, background: '#0284C7', borderRadius: '2px 2px 0 0' }} />
            </div>
          ))}
        </div>
        <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '4px' }}>
          Grey = Baseline · Blue = Simulated 24-hour load
        </div>
      </section>
    </div>
  )
}
