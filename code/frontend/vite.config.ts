import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  // GitHub Pages serves the built site under /whatsapp-ai-saas/; the
  // Hostinger build (aiagent.erpsuite.store) stays at root. Build for Pages
  // with GITHUB_PAGES=1, otherwise the default root base is used.
  // (No @types/node in this project, so env is read via globalThis.)
  base: (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.GITHUB_PAGES ? '/whatsapp-ai-saas/' : '/',
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': { target: 'https://aiagent.erpsuite.store', changeOrigin: true } } }
})
