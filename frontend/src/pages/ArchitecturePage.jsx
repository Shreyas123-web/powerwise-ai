export default function ArchitecturePage({ dashboard }) {
  const layers = dashboard?.architecture_layers ?? []

  return (
    <div className="page-stack">
      {/* 5-Layer Edge Architecture Strip */}
      <section className="layers-strip">
        {layers.map((item) => (
          <div className="layer-card" key={item.layer}>
            <div className="layer-top">
              <span className="layer-name">{item.layer}</span>
              <span className="layer-badge">{item.status}</span>
            </div>
            <div className="layer-detail">{item.detail}</div>
          </div>
        ))}
      </section>

      <section className="main-grid">
        <div className="card">
          <h2 className="section-title">Local-First Flow &amp; Privacy Summary</h2>
          <p className="section-desc">
            All historical consumption logs and 24-hour predictions reside locally in SQLite (
            <code>data/powerwise.db</code>) served by FastAPI. Raw household consumption logs stay
            strictly on-device with zero outbound raw data transmission.
          </p>
          <p className="section-desc" style={{ marginBottom: 0 }}>
            <strong>Weather Input:</strong> Open-Meteo API is queried for public coordinates with
            automatic offline cache fallback (
            <code>is_fallback={dashboard?.weather_is_fallback ? '1' : '0'}</code>).
          </p>
        </div>

        <div className="card">
          <h2 className="section-title">Scope &amp; Prototype Boundaries</h2>
          <p className="section-desc">
            <strong>Advisory-Only Operation:</strong> PowerWise AI provides actionable ToU
            load-shifting recommendations without automated relay or smart-plug switching.
          </p>
          <p className="section-desc" style={{ marginBottom: 0 }}>
            <strong>Bootstrap &amp; Edge Target:</strong> Bootstrapped on single-home UCI
            household power data with local retraining support, targeting low-power edge
            deployment.
          </p>
        </div>
      </section>
    </div>
  )
}
