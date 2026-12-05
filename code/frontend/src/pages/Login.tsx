import { useState } from 'react'; import { Link, useNavigate } from 'react-router-dom'; import { useAuth } from '../context/AuthContext'
export default function Login() {
  const { login } = useAuth(); const nav = useNavigate(); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [err, setErr] = useState('')
  async function submit(e: React.FormEvent) { e.preventDefault(); try { await login(email, password); nav('/dashboard') } catch { setErr('Login failed — check email / password. Backend must be live at VITE_API_URL.') } }
  return <div className="card" style={{maxWidth:420, margin:'60px auto'}}><h2>Login</h2>{err && <p style={{color:'red'}}>{err}</p>}
    <form onSubmit={submit}><label>Email</label><input value={email} onChange={e=>setEmail(e.target.value)} required type="email" />
    <label>Password</label><input value={password} onChange={e=>setPassword(e.target.value)} required type="password" />
    <button className="primary" type="submit" style={{width:'100%'}}>Login</button></form>
    <p className="muted">No account? <Link to="/register">Create account</Link></p></div>
}
