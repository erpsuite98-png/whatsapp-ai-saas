import { useEffect, useRef } from 'react'
// Hostinger-compatible live updates: polling, NOT WebSockets (see architecture §2).
// Only polls while the component is mounted; interval defaults to 8s.
export function usePolling(callback: () => void, ms = 8000, enabled = true) {
  const ref = useRef(callback); ref.current = callback
  useEffect(() => { if (!enabled) return; const id = setInterval(() => ref.current(), ms); return () => clearInterval(id) }, [ms, enabled])
}
