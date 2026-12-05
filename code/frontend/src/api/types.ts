export interface Tenant { id: string; businessName: string; industry?: string }
export interface Conversation { id: string; customerName: string; waId: string; lastMessage: string; unread: number; aiPaused: boolean; language: 'ur'|'roman'|'en'; updatedAt: string }
export interface ChatMessage { id: string; direction: 'in'|'out'; sender: 'ai'|'human'|'customer'; body: string; createdAt: string }
export interface DashboardStats { totalConversations: number; todayConversations: number; aiReplies: number; humanReplies: number; unanswered: number; totalCustomers: number; aiUsage: number; whatsappUsage: number; trialDaysLeft: number; subscriptionStatus: string }
export interface Plan { id: string; name: string; pricePkr: number; period: string; features: string[] }
export const PLANS: Plan[] = [
  { id:'trial', name:'Free Trial', pricePkr:0, period:'7 days', features:['1 business','1 WhatsApp connection','1 AI agent','Limited AI usage','Basic analytics'] },
  { id:'starter', name:'Starter', pricePkr:999, period:'per month', features:['1 business','1 WhatsApp connection','FAQ + Gemini AI','Inbox + human handover'] },
  { id:'growth', name:'Growth', pricePkr:1999, period:'per month', features:['Everything in Starter','More AI usage','More conversations','Priority support'] },
  { id:'business', name:'Business', pricePkr:3999, period:'per month', features:['Everything in Growth','Highest AI usage','Advanced analytics','Dedicated support'] },
]
