import { createContext, useContext, useState, ReactNode, useEffect } from 'react'
import { apiClient, setToken, getToken } from '../api/client'
interface Auth { token: string | null; email: string | null; role: string | null; login: (e: string, p: string) => Promise<void>; register: (b: Record<string, unknown>) => Promise<void>; logout: () => void }
const Ctx = createContext<Auth | null>(null)
export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setTok] = useState<string | null>(getToken())
  const [email, setEmail] = useState<string | null>(localStorage.getItem('aiagent_email'))
  const [role, setRole] = useState<string | null>(localStorage.getItem('aiagent_role'))
  useEffect(() => { if (token && !email) apiClient.me().then(r => { setEmail(r.user.email); setRole(r.user.role) }).catch(() => logout()) }, []) // eslint-disable-line
  async function login(e: string, p: string) { const r = await apiClient.login(e, p); setToken(r.token); setTok(r.token); localStorage.setItem('aiagent_email', e); setEmail(e) }
  async function register(b: Record<string, unknown>) { const r = await apiClient.register(b); setToken(r.token); setTok(r.token); localStorage.setItem('aiagent_email', String(b.email)); setEmail(String(b.email)) }
  function logout() { setToken(null); setTok(null); setEmail(null); setRole(null); localStorage.removeItem('aiagent_email'); localStorage.removeItem('aiagent_role') }
  return <Ctx.Provider value={{ token, email, role, login, register, logout }}>{children}</Ctx.Provider>
}
export function useAuth() { const v = useContext(Ctx); if (!v) throw new Error('useAuth outside provider'); return v }
