import { Link } from 'react-router-dom'
export default function Landing() {
  return <div style={{maxWidth:760, margin:'40px auto', padding:20}}>
    <h1>AiSuite from Erpsuite — WhatsApp AI Assistant</h1>
    <p>Apni dukaan ke liye WhatsApp AI assistant — Urdu, Roman Urdu aur English mein customers ko 24/7 jawab. Official Meta WhatsApp Cloud API. Koi unofficial automation nahi.</p>
    <p className="muted">Web preview: backend (aiagent.erpsuite.store) abhi live nahi hai — login / register / inbox backend deploy hone ke baad kaam karega. Neeche plans aur payment details dekh sakte hain.</p>
    <p><Link to="/register"><button className="primary">7 din ka free trial shuru karein</button></Link> <Link to="/login"><button>Login</button></Link></p>
    <div className="grid grid3"><div className="card"><b>Smart FAQ</b><p className="muted">Price, timing, address, delivery — apne data se jawab, bina AI call ke.</p></div>
    <div className="card"><b>Gemini AI</b><p className="muted">General sawalon ke liye Gemini Free Tier, quota khatam ho to FAQ fallback.</p></div>
    <div className="card"><b>Human handover</b><p className="muted">Jab aap takeover karein, AI ruk jata hai.</p></div></div>
    <p className="muted">Plans: Trial 7 days free • Starter PKR 999/mo • Growth PKR 1,999/mo • Business PKR 3,999/mo. Meta messaging charges business owner ki apni hongi.</p>
  </div>
}
