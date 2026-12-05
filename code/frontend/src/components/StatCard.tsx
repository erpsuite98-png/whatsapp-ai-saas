export default function StatCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return <div className="card"><div className="muted">{label}</div><div className="stat">{value}</div>{sub && <div className="muted">{sub}</div>}</div>
}
