export interface Tenant { id: string; businessName: string; industry?: string }
export interface Conversation { id: string; customerName: string; waId: string; lastMessage: string; unread: number; aiPaused: boolean; language: 'ur'|'roman'|'en'; updatedAt: string }
export interface ChatMessage { id: string; direction: 'in'|'out'; sender: 'ai'|'human'|'customer'; body: string; createdAt: string }
export interface DashboardStats { totalConversations: number; todayConversations: number; aiReplies: number; humanReplies: number; unanswered: number; totalCustomers: number; aiUsage: number; whatsappUsage: number; trialDaysLeft: number; subscriptionStatus: string }
export interface Plan { id: string; name: string; pricePkr: number; period: string; features: string[] }
export const PLANS: Plan[] = [
  { id:'trial', name:'Free Trial', pricePkr:0, period:'7 days', features:['1 business','1 WhatsApp connection','1 AI agent','100 AI messages / 7 days','50 conversations / 7 days','Basic analytics'] },
  { id:'starter', name:'Starter', pricePkr:999, period:'per month', features:['1 business','1 WhatsApp connection','FAQ + Gemini AI','500 AI messages / month','300 conversations / month','Inbox + human handover'] },
  { id:'growth', name:'Growth', pricePkr:1999, period:'per month', features:['Everything in Starter','2,000 AI messages / month','1,000 conversations / month','Priority support'] },
  { id:'business', name:'Business', pricePkr:3999, period:'per month', features:['Everything in Growth','5,000 AI messages / month','3,000 conversations / month','Advanced analytics','Dedicated support'] },
]
