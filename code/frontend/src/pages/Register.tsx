import { useState } from 'react'; import { Link, useNavigate } from 'react-router-dom'; import { useAuth } from '../context/AuthContext'
export default function Register() {
  const { register } = useAuth(); const nav = useNavigate(); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState(''); const [businessName, setBusinessName] = useState(''); const [cnic, setCnic] = useState(''); const [businessRegistration, setBusinessRegistration] = useState(''); const [err, setErr] = useState('')
  async function submit(e: React.FormEvent) { e.preventDefault(); try { await register({ fullName: name, businessName, email, password, cnic: cnic || undefined, businessRegistration: businessRegistration || undefined }); nav('/onboarding') } catch { setErr('Registration failed — backend must be live at VITE_API_URL.') } }
  return <div className="card" style={{maxWidth:420, margin:'60px auto'}}><h2>Create account — 7-day free trial</h2>{err && <p style={{color:'red'}}>{err}</p>}
    <form onSubmit={submit}><label>Your name</label><input value={name} onChange={e=>setName(e.target.value)} required />
    <label>Business name</label><input value={businessName} onChange={e=>setBusinessName(e.target.value)} required placeholder="e.g. Ahmed Super Store" />
    <label>Email</label><input value={email} onChange={e=>setEmail(e.target.value)} required type="email" />
    <label>Password</label><input value={password} onChange={e=>setPassword(e.target.value)} required type="password" minLength={8} />
    <label>CNIC (optional — second trial refuse karne ke liye check hota hai)</label><input value={cnic} onChange={e=>setCnic(e.target.value)} placeholder="35202-1234567-1" />
    <label>Business registration / NTN (optional)</label><input value={businessRegistration} onChange={e=>setBusinessRegistration(e.target.value)} placeholder="Business registration number" />
    <button className="primary" type="submit" style={{width:'100%'}}>Create account &amp; start trial</button></form>
    <p className="muted">Already have an account? <Link to="/login">Login</Link></p></div>
}
