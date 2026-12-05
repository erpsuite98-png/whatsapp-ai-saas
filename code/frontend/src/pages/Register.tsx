import { useState } from 'react'; import { Link, useNavigate } from 'react-router-dom'; import { useAuth } from '../context/AuthContext'
export default function Register() {
  const { register } = useAuth(); const nav = useNavigate(); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState(''); const [err, setErr] = useState('')
  async function submit(e: React.FormEvent) { e.preventDefault(); try { await register({ name, email, password }); nav('/onboarding') } catch { setErr('Registration failed — backend must be live at VITE_API_URL.') } }
  return <div className="card" style={{maxWidth:420, margin:'60px auto'}}><h2>Create account — 7-day free trial</h2>{err && <p style={{color:'red'}}>{err}</p>}
    <form onSubmit={submit}><label>Your name</label><input value={name} onChange={e=>setName(e.target.value)} required />
    <label>Email</label><input value={email} onChange={e=>setEmail(e.target.value)} required type="email" />
    <label>Password</label><input value={password} onChange={e=>setPassword(e.target.value)} required type="password" minLength={8} />
    <button className="primary" type="submit" style={{width:'100%'}}>Create account &amp; start trial</button></form>
    <p className="muted">Already have an account? <Link to="/login">Login</Link></p></div>
}
