import { useState } from 'react'; import { STEPS } from './onboarding/steps'; import { apiClient } from '../api/client'
export default function Onboarding() {
  const [step, setStep] = useState(1); const [data, setData] = useState<Record<string, string>>({}); const [saved, setSaved] = useState(''); const [err, setErr] = useState('')
  const def = STEPS[step-1]; const pct = Math.round((step-1)/STEPS.length*100)
  async function saveAndNext() { setErr(''); try { await apiClient.saveOnboarding(step, data); setSaved(`Step ${step} saved.`); if (step < STEPS.length) setStep(step+1) } catch { setErr('Could not save — backend not live yet. Your answers are kept locally in this form.') } }
  return <div><h1>Onboarding — 14 steps</h1><p className="muted">Non-technical shop owners ke liye — aik step aik waqt mein.</p>
    <div className="progress"><div style={{width:`${pct}%`}} /></div>
    <div className="steps">{STEPS.map(s=><span key={s.id} className={`step ${s.id<step?'done':s.id===step?'now':''}`}>{s.id}. {s.title}</span>)}</div>
    <div className="card"><h2>Step {def.id}: {def.title}</h2><p className="muted">{def.hint}</p>
    {def.fields.map(f=><div key={f.key}><label>{f.label}</label>{f.type==='textarea' ? <textarea rows={4} value={data[f.key]||''} onChange={e=>setData({...data,[f.key]:e.target.value})} placeholder={f.placeholder} /> : f.type==='select' ? <select value={data[f.key]||''} onChange={e=>setData({...data,[f.key]:e.target.value})}><option value="">Select…</option>{f.options?.map(o=><option key={o} value={o}>{o}</option>)}</select> : <input type={f.type} value={data[f.key]||''} onChange={e=>setData({...data,[f.key]:e.target.value})} placeholder={f.placeholder} />}</div>)}
    {saved && <p style={{color:'green'}}>{saved}</p>}{err && <p style={{color:'red'}}>{err}</p>}
    <div style={{display:'flex',gap:8}}>{step>1 && <button onClick={()=>setStep(step-1)}>Back</button>}<button className="primary" onClick={saveAndNext}>{step===STEPS.length?'Save & Activate':'Save & Next'}</button></div>
    {step===STEPS.length && <p className="muted">Step 14 complete hone par AI agent activate ho jayega — WhatsApp connection aur Meta approval ke baad. Trial 7 din.</p>}</div></div>
}
