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
    </div>
  )
}
