import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { LANGUAGES, landingStringsFor, type Lang } from '../i18n'
import { PLANS } from '../api/types'
import Reveal from '../components/Reveal'

// Hero phone mockup — scripted Roman Urdu chat loop (demo shop data only;
// the Rs 1,150 price is the mock shop's, not an AiSuite price).
const HERO_CHAT: { from: 'customer' | 'ai'; text: string }[] = [
  { from: 'customer', text: 'Atta 10kg ki price kya hai?' },
  { from: 'ai', text: 'Atta 10kg \u2014 Rs 1,150. Delivery aaj shaam 6 baje tak available hai. Order confirm kar dun?' },
  { from: 'customer', text: 'Ji, 2 bags chahiye.' },
  { from: 'ai', text: 'Done! 2 bags Atta 10kg \u2014 total Rs 2,300. Aap ka order note kar liya hai, hamari team confirm karegi.' },
]
const PERIOD_MULT = [1, 3, 6, 12]
const SVG = {
  inbox: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#128c7e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>,
  handover: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#128c7e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>,
  notes: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#128c7e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>,
  reply: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#128c7e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 17 4 12 9 7" /><path d="M20 18v-2a4 4 0 0 0-4-4H4" /></svg>,
  billing: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#128c7e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2" /><path d="M6 12h.01M18 12h.01" /></svg>,
  dashboard: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#128c7e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="9" /><rect x="14" y="3" width="7" height="5" /><rect x="14" y="12" width="7" height="9" /><rect x="3" y="16" width="7" height="5" /></svg>,
  check: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#00a884" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>,
}

export default function Landing() {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('aisuite_lang') as Lang) || 'en')
  const L = landingStringsFor(lang)
  useEffect(() => { localStorage.setItem('aisuite_lang', lang) }, [lang])

  // --- Hero phone mockup: scripted chat loop ---
  const reduced = useMemo(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  const [shown, setShown] = useState(reduced ? HERO_CHAT.length : 0)
  const [typing, setTyping] = useState(false)
  const [chip, setChip] = useState(reduced)
  useEffect(() => {
    if (reduced) return
    let t: ReturnType<typeof setTimeout>
    if (shown < HERO_CHAT.length) {
      const next = HERO_CHAT[shown]
      if (next.from === 'ai') { setTyping(true); t = setTimeout(() => { setTyping(false); setShown(s => s + 1) }, 1600) }
      else { t = setTimeout(() => setShown(s => s + 1), 1200) }
    } else if (!chip) { t = setTimeout(() => setChip(true), 900) }
    else { t = setTimeout(() => { setShown(0); setChip(false) }, 4500) }
    return () => clearTimeout(t)
  }, [shown, chip, reduced])

  // --- Interactive demo: 3 preset questions x 3 languages, local state only ---
  const [demoLang, setDemoLang] = useState<Lang>('roman')
  const [demoSel, setDemoSel] = useState(0)
  const [demoMsgs, setDemoMsgs] = useState<{ from: 'customer' | 'ai'; text: string }[]>([])
  const [demoTyping, setDemoTyping] = useState(false)
  const demoTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function askDemo(i: number) {
    const qa = landingStringsFor(demoLang).demoQs[i]
    if (demoTimer.current) clearTimeout(demoTimer.current)
    setDemoSel(i); setDemoTyping(true)
    setDemoMsgs([{ from: 'customer', text: qa.q }])
    demoTimer.current = setTimeout(() => { setDemoTyping(false); setDemoMsgs([{ from: 'customer', text: qa.q }, { from: 'ai', text: qa.a }]) }, 1100)
  }
  function switchDemoLang(l: Lang) { setDemoLang(l); setDemoMsgs([]); setDemoSel(-1); if (demoTimer.current) clearTimeout(demoTimer.current) }

  // --- Pricing period toggle ---
  const [period, setPeriod] = useState(0)

  // --- FAQ accordion: one open at a time ---
  const [openFaq, setOpenFaq] = useState(0)

  return <div className="landing">
    {/* 0 — Sticky nav */}
    <header className="lnav">
      <a className="lnav-logo" href="#top">AiSuite <span>from Erpsuite</span></a>
      <nav className="lnav-links">
        <a href="#features">{L.navFeatures}</a><a href="#how">{L.navHow}</a><a href="#pricing">{L.navPricing}</a><a href="#faq">{L.navFaq}</a>
      </nav>
      <div className="lnav-right">
        <div className="lang-switch" role="group" aria-label="Language">
          {LANGUAGES.map(l => <button key={l.code} className={lang === l.code ? 'on' : ''} onClick={() => setLang(l.code)}>{l.code === 'ur' ? '\u0627\u0631\u062f\u0648' : l.label}</button>)}
        </div>
        <Link to="/register"><button className="primary">{L.navCta}</button></Link>
      </div>
    </header>

    {/* 1 — Hero */}
    <section className="lhero" id="top">
      <div className="lhero-bg" aria-hidden="true" />
      <div className="lhero-copy">
        <span className="badge hero-badge">{L.heroBadge}</span>
        <h1>{L.heroA} <span className="accent-text">{L.heroB}</span></h1>
        <p className="lhero-sub">{L.heroSub}</p>
        <p className="lhero-cta">
          <Link to="/register"><button className="primary big">{L.ctaTrial}</button></Link>
          <a href="#how"><button className="big">{L.ctaHow}</button></a>
        </p>
        <p className="trust-line">{L.trustStrip}</p>
      </div>
      <div className="lhero-phone">
        <div className="phone">
          <div className="phone-head"><span className="phone-avatar">A</span><div><b>AiSuite Demo Shop</b><small>online \u00b7 replies instantly</small></div></div>
          <div className="phone-body">
            {HERO_CHAT.slice(0, shown).map((m, i) => (
              <div key={i} className={`bubble ${m.from === 'customer' ? 'in' : 'out'}`}>{m.text}
                {m.from === 'ai' && <span className="ai-tag">AI \u00b7 2s</span>}
              </div>
            ))}
            {typing && <div className="bubble in typing"><span /><span /><span /></div>}
            {chip && <div className="handover-chip">{L.heroHandover}</div>}
          </div>
          <div className="phone-foot"><span className="badge">{L.heroAiBadge}</span></div>
        </div>
        <div className="float-card fc1">{L.floatOrder}</div>
        <div className="float-card fc2">{L.floatAway}</div>
        <p className="muted hero-caption">{L.heroCaption}</p>
      </div>
    </section>

    {/* 2 — Trust strip */}
    <Reveal><section className="lsection center">
      <h2>{L.trustTitle}</h2>
      <div className="chips">{L.trustTypes.map((c, i) => <span key={c} className="chip" style={{ animationDelay: `${i * 80}ms` }}>{c}</span>)}</div>
      <div className="chips">{L.trustChips.map(c => <span key={c} className="chip green">{c}</span>)}</div>
    </section></Reveal>

    {/* 3 — Interactive demo */}
    <Reveal><section className="lsection demo">
      <h2>{L.demoTitle}</h2>
      <p className="muted">{L.demoSub}</p>
      <div className="demo-lang">
        {LANGUAGES.map(l => <button key={l.code} className={demoLang === l.code ? 'primary' : ''} onClick={() => switchDemoLang(l.code)}>{l.code === 'ur' ? '\u0627\u0631\u062f\u0648' : l.label}</button>)}
      </div>
      <p className="muted">{L.demoHint}</p>
      <div className="chips">
        {landingStringsFor(demoLang).demoQs.map((q, i) => <button key={q.label} className={`chip-btn${demoSel === i ? ' on' : ''}`} onClick={() => askDemo(i)}>{q.label}: {q.q}</button>)}
      </div>
      <div className="demo-chat" aria-live="polite">
        {demoMsgs.length === 0 && <p className="muted">{L.demoHint}</p>}
        {demoMsgs.map((m, i) => <div key={i} className={`bubble ${m.from === 'customer' ? 'in' : 'out'}`}>{m.text}</div>)}
        {demoTyping && <div className="bubble in typing"><span /><span /><span /></div>}
      </div>
      <p className="muted small">{L.demoNote}</p>
    </section></Reveal>

    {/* 4 — How it works */}
    <Reveal><section className="lsection" id="how">
      <h2>{L.howTitle}</h2>
      <p className="muted">{L.howSub}</p>
      <div className="steps-line">
        {L.howSteps.map((s, i) => (
          <div key={s.t} className="step-card">
            <span className="step-num">{i + 1}</span>
            <b>{s.t}</b>
            <p className="muted">{s.d}</p>
          </div>
        ))}
      </div>
    </section></Reveal>

    {/* 5 — Smart FAQ engine */}
    <Reveal><section className="lsection">
      <h2>{L.engineTitle}</h2>
      <p className="muted">{L.engineSub}</p>
      <div className="grid grid2">
        <div className="card engine"><h3>{L.engineA}</h3><p>{L.engineADesc}</p></div>
        <div className="card engine"><h3>{L.engineB}</h3><p>{L.engineBDesc}</p></div>
      </div>
      <div className="card never">
        <h3>{L.neverTitle}</h3>
        <ul>{L.neverItems.map(n => <li key={n}>{SVG.check} {n}</li>)}</ul>
      </div>
    </section></Reveal>

    {/* 6 — Features */}
    <Reveal><section className="lsection" id="features">
      <h2>{L.featTitle}</h2>
      <p className="muted">{L.featSub}</p>
      <div className="grid grid3">
        {L.features.map((f, i) => (
          <div key={f.t} className="card feat">{[SVG.inbox, SVG.handover, SVG.notes, SVG.reply, SVG.billing, SVG.dashboard][i]}<b>{f.t}</b><p className="muted">{f.d}</p></div>
        ))}
      </div>
    </section></Reveal>

    {/* 7 — Languages strip */}
    <Reveal><section className="lsection langstrip center">
      <h2>{L.langTitle}</h2>
      <p className="muted">{L.langSub}</p>
      <div className="lang-bubbles">
        <div className="bubble out">What is the price of Atta 10kg?</div>
        <div className="bubble out">Atta 10kg ki price kya hai?</div>
        <div className="bubble out">\u0622\u0679\u0627 10 \u06a9\u0644\u0648 \u06a9\u06cc \u0642\u06cc\u0645\u062a \u06a9\u06cc\u0627 \u06c1\u06d2\u061f</div>
      </div>
    </section></Reveal>

    {/* 8 — Pricing */}
    <Reveal><section className="lsection" id="pricing">
      <h2>{L.priceTitle}</h2>
      <p className="muted">{L.priceSub}</p>
      <div className="period-toggle" role="group" aria-label="Billing period">
        {L.periodLabels.map((p, i) => <button key={p} className={period === i ? 'primary' : ''} onClick={() => setPeriod(i)}>{p}</button>)}
      </div>
      <div className="grid grid4 pricing">
        {PLANS.map(p => {
          const price = p.id === 'trial' ? 0 : p.pricePkr * PERIOD_MULT[period]
          const aiCap = p.id === 'trial' ? 100 : p.id === 'starter' ? 500 : p.id === 'growth' ? 2000 : 5000
          const convCap = p.id === 'trial' ? 50 : p.id === 'starter' ? 300 : p.id === 'growth' ? 1000 : 3000
          return <div key={p.id} className={`card plan${p.id === 'growth' ? ' popular' : ''}`}>
            {p.id === 'growth' && <span className="badge popular-badge">{L.popular}</span>}
            <h3>{p.name}</h3>
            <div className="stat">{p.id === 'trial' ? 'PKR 0' : `PKR ${price.toLocaleString('en-PK')}`}</div>
            <p className="muted">{p.id === 'trial' ? L.per7days : `${L.periodLabels[period]} \u00b7 ${L.perMonth}`}</p>
            <ul>
              <li>{aiCap.toLocaleString('en-PK')} {L.aiMsgs}</li>
              <li>{convCap.toLocaleString('en-PK')} {L.convs}</li>
              {p.features.filter(f => !/AI messages|conversations/i.test(f)).map(f => <li key={f}>{f}</li>)}
            </ul>
            <Link to="/register"><button className="primary">{p.id === 'trial' ? L.ctaTrial : `${L.choose} ${p.name}`}</button></Link>
          </div>
        })}
      </div>
      <p className="muted center">{L.priceLine}</p>
      <div className="card pay">
        <h3>{L.payTitle}</h3>
        <p>{L.payText}</p>
        <p className="muted">{L.metaNote}</p>
      </div>
    </section></Reveal>

    {/* 9 — SMART FAQ */}
    <Reveal><section className="lsection" id="faq">
      <h2>{L.faqTitle}</h2>
      <p className="muted">{L.faqSub}</p>
      <div className="faq">
        {L.faq.map((f, i) => (
          <div key={f.q} className={`faq-item${openFaq === i ? ' open' : ''}`}>
            <button className="faq-q" aria-expanded={openFaq === i} onClick={() => setOpenFaq(openFaq === i ? -1 : i)}>
              <span>{f.q}</span><span className="chev">{openFaq === i ? '\u2212' : '+'}</span>
            </button>
            {openFaq === i && <div className="faq-a"><p>{f.a}</p></div>}
          </div>
        ))}
      </div>
      <p className="muted center">{L.faqMore}</p>
    </section></Reveal>

    {/* 10 — Final CTA */}
    <Reveal><section className="cta-band">
      <h2>{L.ctaTitle}</h2>
      <p>{L.ctaSub}</p>
      <Link to="/register"><button className="primary big pulse">{L.ctaTrial}</button></Link>
      <p className="small">{L.ctaNote} {L.early}</p>
    </section></Reveal>

    {/* 11 — Footer */}
    <footer className="lfooter">
      <p><b>AiSuite</b> from Erpsuite \u00b7 <a href="https://aiagent.erpsuite.store">aiagent.erpsuite.store</a></p>
      <p><a href="#pricing">{L.navPricing}</a> \u00b7 <a href="#faq">{L.navFaq}</a> \u00b7 <Link to="/login">Login</Link> \u00b7 <Link to="/register">Register</Link></p>
      <p className="muted small">{L.footerNote}</p>
      <p className="muted small">{L.footerOfficial}</p>
    </footer>
  </div>
}
