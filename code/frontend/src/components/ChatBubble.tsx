import type { ChatMessage } from '../api/types'
export default function ChatBubble({ m }: { m: ChatMessage }) {
  const cls = m.direction === 'out' ? 'bubble out' : 'bubble in'
  return <div className={cls + (m.sender === 'human' ? ' human' : '')}><div>{m.body}</div><div className="muted" style={{fontSize:11}}>{m.sender} • {new Date(m.createdAt).toLocaleTimeString()}</div></div>
}
