// Single API client for the whole app. Base URL from env, default = production subdomain.
// JWT is attached from localStorage; tenant is NEVER sent from the client — the server
// derives it from the JWT (see 01-architecture §4). No real credentials are stored here.
//
// CONTRACT FIX (dedup, 2026-12-06): the client previously called backend
// routes that did not exist (/api/dashboard flat, /api/inbox/*, /api/billing/plans)
// and expected response shapes the backend never returned. The backend is
// canonical; this client now maps the backend's real shapes:
//  - auth returns { accessToken, refreshToken, user } (not { token })
//  - GET /api/dashboard returns flat DashboardStats
//  - GET /api/conversations returns { data, pagination }; messages live at
//    GET /api/conversations/:id -> { data, messages: { data, pagination } }
//  - manual reply is POST /api/conversations/:id/reply { body }
//  - plans are GET /api/subscriptions/plans -> { data: DB plan rows }
const BASE = (import.meta.env.VITE_API_URL as string | undefined) || 'https://aiagent.erpsuite.store'
export function getToken(): string | null { return localStorage.getItem('aiagent_token') }
export function setToken(token: string | null) { token ? localStorage.setItem('aiagent_token', token) : localStorage.removeItem('aiagent_token') }
export class ApiError extends Error { status: number; constructor(status: number, message: string){ super(message); this.status = status } }
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string,string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string,string> || {}) }
  const token = getToken(); if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${BASE}/api${path}`, { ...init, headers })
  if (!res.ok) throw new ApiError(res.status, `API ${res.status} on ${path}`)
  return res.json() as Promise<T>
}

type DbConversation = { id: number; customer_name?: string; wa_id?: string; last_message_body?: string | null; unread_count?: number; ai_paused?: number | boolean; last_language?: string | null; last_message_at?: string; updated_at?: string }
type DbMessage = { id: number; direction?: string; sender_type?: string; body_text?: string; created_at?: string }
type DbPlan = { id: number; slug: string; name: string; price_pkr_monthly: number; trial_days?: number }

function mapConversation(c: DbConversation): import('./types').Conversation {
  const lang = c.last_language === 'ur' ? 'ur' : c.last_language === 'roman_ur' ? 'roman' : 'en'
  return {
    id: String(c.id), customerName: c.customer_name || '', waId: c.wa_id || '',
    lastMessage: c.last_message_body || '', unread: Number(c.unread_count || 0),
    aiPaused: Boolean(c.ai_paused), language: lang as 'ur' | 'roman' | 'en',
    updatedAt: c.last_message_at || c.updated_at || '',
  }
}
function mapMessage(m: DbMessage): import('./types').ChatMessage {
  return {
    id: String(m.id), direction: m.direction === 'inbound' ? 'in' : 'out',
    sender: m.sender_type === 'ai' ? 'ai' : m.sender_type === 'human' ? 'human' : 'customer',
    body: m.body_text || '', createdAt: m.created_at || '',
  }
}

export const apiClient = {
  login: async (email: string, password: string) => {
    const r = await api<{ accessToken: string; refreshToken: string }>('/auth/login', { method:'POST', body: JSON.stringify({ email, password }) })
    return { token: r.accessToken, refreshToken: r.refreshToken }
  },
  register: async (body: Record<string, unknown>) => {
    const r = await api<{ accessToken: string; refreshToken: string }>('/auth/register', { method:'POST', body: JSON.stringify(body) })
    return { token: r.accessToken, refreshToken: r.refreshToken }
  },
  me: () => api<{ user: { email: string; role: string } }>('/auth/me'),
  dashboard: () => api<import('./types').DashboardStats>('/dashboard'),
  conversations: async () => {
    const r = await api<{ data: DbConversation[] }>('/conversations')
    return r.data.map(mapConversation)
  },
  messages: async (id: string) => {
    const r = await api<{ messages: { data: DbMessage[] } }>(`/conversations/${id}`)
    return r.messages.data.map(mapMessage)
  },
  sendMessage: (id: string, body: string) => api(`/conversations/${id}/reply`, { method:'POST', body: JSON.stringify({ body }) }),
  pauseAI: (id: string) => api(`/conversations/${id}/pause-ai`, { method:'POST' }),
  resumeAI: (id: string) => api(`/conversations/${id}/resume-ai`, { method:'POST' }),
  saveOnboarding: (step: number, data: Record<string, unknown>) => api('/onboarding', { method:'POST', body: JSON.stringify({ step, data }) }),
  plans: async () => {
    const r = await api<{ data: DbPlan[] }>('/subscriptions/plans')
    return r.data.map((p): import('./types').Plan => ({
      id: p.slug, name: p.name, pricePkr: Number(p.price_pkr_monthly),
      period: p.slug === 'trial' ? '7 days' : 'per month', features: [],
    }))
  },
}
