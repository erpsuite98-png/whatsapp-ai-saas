import { useEffect, useState } from 'react'; import ChatBubble from '../components/ChatBubble'; import { apiClient } from '../api/client'; import type { Conversation, ChatMessage } from '../api/types'; import { usePolling } from '../hooks/usePolling'
const SAMPLE_CONVS: Conversation[] = [
  { id:'c1', customerName:'Ayesha Khan', waId:'923001234567', lastMessage:'Atta 10kg ki price kya hai?', unread:2, aiPaused:false, language:'roman', updatedAt:new Date().toISOString() },
  { id:'c2', customerName:'Bilal Ahmed', waId:'923219876543', lastMessage:'Delivery Lahore mein hai?', unread:0, aiPaused:true, language:'ur', updatedAt:new Date().toISOString() },
]
const SAMPLE_MSGS: ChatMessage[] = [
  { id:'m1', direction:'in', sender:'customer', body:'Atta 10kg ki price kya hai?', createdAt:new Date().toISOString() },
  { id:'m2', direction:'out', sender:'ai', body:'Atta 10kg ki price PKR 1,250 hai. Delivery available hai.', createdAt:new Date().toISOString() },
]
export default function Inbox() {
  const [convs, setConvs] = useState<Conversation[]>(SAMPLE_CONVS); const [sel, setSel] = useState<Conversation>(SAMPLE_CONVS[0])
  const [msgs, setMsgs] = useState<ChatMessage[]>(SAMPLE_MSGS); const [draft, setDraft] = useState(''); const [note, setNote] = useState(''); const [filter, setFilter] = useState('all'); const [live, setLive] = useState(false)
  const load = () => { apiClient.conversations().then(c=>{setConvs(c); setLive(true)}).catch(()=>setLive(false)); if (sel) apiClient.messages(sel.id).then(setMsgs).catch(()=>{}) }
  useEffect(()=>{load()},[]) // eslint-disable-line
  usePolling(load, 8000)
  const filtered = convs.filter(c=> filter==='all' ? true : filter==='unread' ? c.unread>0 : filter==='ai' ? !c.aiPaused : c.aiPaused)
  async function togglePause() { try { sel.aiPaused ? await apiClient.resumeAI(sel.id) : await apiClient.pauseAI(sel.id); setSel({...sel, aiPaused:!sel.aiPaused}) } catch { alert('Backend not live yet — pause/resume needs the API.') } }
  async function send() { if (!draft.trim()) return; try { await apiClient.sendMessage(sel.id, draft); setMsgs([...msgs, { id:`m${Date.now()}`, direction:'out', sender:'human', body:draft, createdAt:new Date().toISOString() }]); setDraft('') } catch { alert('Backend not live yet — message kept as draft.') } }
  return <div><div className="topbar"><h1>WhatsApp Inbox</h1><span className="badge">{live?'live (polling 8s)':'sample data — backend not live yet'}</span></div>
    <div style={{marginBottom:8}}><select value={filter} onChange={e=>setFilter(e.target.value)} style={{maxWidth:220}}><option value="all">All</option><option value="unread">Unread</option><option value="ai">AI-handled</option><option value="human">Human-handled</option></select></div>
    <div className="chat"><div className="convlist">{filtered.map(c=><div key={c.id} className={`conv ${c.id===sel.id?'sel':''}`} onClick={()=>setSel(c)}><b>{c.customerName}</b> {c.unread>0 && <span className="badge unread">{c.unread}</span>} <span className={`badge ${c.aiPaused?'human':'ai'}`}>{c.aiPaused?'Human':'AI'}</span><div className="muted">{c.lastMessage}</div><div className="muted">{c.language} • {c.waId}</div></div>)}</div>
    <div style={{display:'flex',flexDirection:'column',padding:12}}><div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}><b>{sel.customerName}</b><span className="muted">{sel.waId}</span><button onClick={togglePause}>{sel.aiPaused?'Resume AI':'Pause AI'}</button><button onClick={togglePause}>Human handover</button></div>
    <div style={{flex:1,overflow:'auto'}}>{msgs.map(m=><ChatBubble key={m.id} m={m} />)}</div>
    <div><label>Internal notes (never sent to customer)</label><input value={note} onChange={e=>setNote(e.target.value)} placeholder="e.g. Customer wants delivery after 6pm" /></div>
    <div style={{display:'flex',gap:8}}><input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Type a manual reply…" onKeyDown={e=>e.key==='Enter' && send()} /><button className="primary" onClick={send}>Send</button></div></div></div></div>
}
