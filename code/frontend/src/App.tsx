import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import Layout from './components/Layout'; import Landing from './pages/Landing'; import Login from './pages/Login'; import Register from './pages/Register'
import Onboarding from './pages/Onboarding'; import Dashboard from './pages/Dashboard'; import Inbox from './pages/Inbox'
import KnowledgeBase from './pages/KnowledgeBase'; import Products from './pages/Products'; import Settings from './pages/Settings'
import Billing from './pages/Billing'; import Admin from './pages/Admin'; import NotFound from './pages/NotFound'
import type { JSX } from 'react'
function Protected({ children }: { children: JSX.Element }) { const { token } = useAuth(); return token ? children : <Navigate to="/login" replace /> }
export default function App() { return <AuthProvider><BrowserRouter basename={import.meta.env.BASE_URL}><Routes>
  <Route path="/" element={<Landing />} /><Route path="/login" element={<Login />} /><Route path="/register" element={<Register />} />
  <Route element={<Protected><Layout /></Protected>}>
    <Route path="/dashboard" element={<Dashboard />} /><Route path="/inbox" element={<Inbox />} /><Route path="/onboarding" element={<Onboarding />} />
    <Route path="/knowledge" element={<KnowledgeBase />} /><Route path="/products" element={<Products />} /><Route path="/settings" element={<Settings />} />
    <Route path="/billing" element={<Billing />} /><Route path="/admin" element={<Admin />} />
  </Route><Route path="*" element={<NotFound />} /></Routes></BrowserRouter></AuthProvider> }
