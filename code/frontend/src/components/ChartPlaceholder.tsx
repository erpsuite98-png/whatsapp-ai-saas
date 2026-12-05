// Placeholder chart (pure CSS bars) until the backend /dashboard endpoint returns real series.
// Replace with a chart library once real data exists — do not fake backend numbers as real.
export default function ChartPlaceholder({ title, bars }: { title: string; bars: number[] }) {
  const max = Math.max(...bars, 1)
  return <div className="card"><h3>{title}</h3><div className="chart">{bars.map((b,i)=><div key={i} style={{height:`${Math.round(b/max*100)}%`}} title={String(b)} />)}</div><p className="muted">Placeholder — real data comes from GET /api/dashboard once the backend is live.</p></div>
}
