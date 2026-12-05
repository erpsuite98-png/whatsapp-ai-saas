import { useEffect, useState } from 'react'; import StatCard from '../components/StatCard'; import ChartPlaceholder from '../components/ChartPlaceholder'; import { apiClient } from '../api/client'; import type { DashboardStats } from '../api/types'; import { usePolling } from '../hooks/usePolling'
const FALLBACK: DashboardStats = { totalConversations:0, todayConversations:0, aiReplies:0, humanReplies:0, unanswered:0, totalCustomers:0, aiUsage:0, whatsappUsage:0, trialDaysLeft:7, subscriptionStatus:'Trial' }
export default function Dashboard() {
  const [s, setS] = useState<DashboardStats>(FALLBACK); const [live, setLive] = useState(false)
  const load = () => apiClient.dashboard().then(d=>{setS(d); setLive(true)}).catch(()=>setLive(false))
  useEffect(()=>{load()},[]); usePolling(load, 10000)
  return <div><div className="topbar"><h1>Owner Dashboard</h1><span className="badge">{s.subscriptionStatus} • {s.trialDaysLeft} trial days left {live?'• live':'• backend not live yet — showing 0s'}</span></div>
    <div className="grid grid4"><StatCard label="Total conversations" value={s.totalConversations} /><StatCard label="Today's conversations" value={s.todayConversations} /><StatCard label="AI replies" value={s.aiReplies} /><StatCard label="Human replies" value={s.humanReplies} /><StatCard label="Unanswered" value={s.unanswered} /><StatCard label="Total customers" value={s.totalCustomers} /><StatCard label="AI usage" value={s.aiUsage} /><StatCard label="WhatsApp usage" value={s.whatsappUsage} /></div>
    <div className="grid grid2" style={{marginTop:12}}><ChartPlaceholder title="Conversations / day" bars={[12,19,8,22,17,25,14]} /><ChartPlaceholder title="AI vs human replies" bars={[30,18,42,25,38,20,33]} /></div>
    <div className="card" style={{marginTop:12}}><h3>Response performance</h3><p className="muted">First-response time, % answered by AI, language split (Urdu / Roman Urdu / English) — shown here once GET /api/dashboard returns real data.</p></div></div>
}
