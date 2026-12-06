import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
export default function Layout() {
  const { logout, email, role } = useAuth()
  return <div className="layout"><aside className="sidebar"><h2>AiSuite</h2><p className="muted" style={{color:'#cde'}}>from Erpsuite • {email || 'owner'}</p>
    <NavLink to="/dashboard">Dashboard</NavLink><NavLink to="/inbox">Inbox</NavLink><NavLink to="/onboarding">Onboarding</NavLink>
    <NavLink to="/knowledge">Knowledge Base</NavLink><NavLink to="/products">Products &amp; Prices</NavLink>
    <NavLink to="/billing">Plans &amp; Billing</NavLink><NavLink to="/settings">Settings</NavLink>
    {role === 'admin' && <NavLink to="/admin">Super Admin</NavLink>}
    <button onClick={logout} style={{marginTop:16}}>Logout</button></aside>
    <main className="main"><Outlet /></main></div>
}
