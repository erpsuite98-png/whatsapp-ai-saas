import { useState } from 'react'
export default function KnowledgeBase() { const [faq,setFaq]=useState(''); const [saved,setSaved]=useState('')
  return <div><h1>Knowledge Base</h1><p className="muted">FAQs, products, policies — Engine A (Smart FAQ) isi data se jawab deta hai. Gemini ko sensitive data nahi bheja jata.</p>
  <div className="card"><label>FAQs (Question — Answer)</label><textarea rows={8} value={faq} onChange={e=>setFaq(e.target.value)} placeholder="Delivery hai? — Yes" /><button className="primary" onClick={()=>setSaved('Saved locally — connect POST /api/knowledge/faqs when backend is live.')}>Save FAQs</button>{saved && <p style={{color:'green'}}>{saved}</p>}</div></div>
}
