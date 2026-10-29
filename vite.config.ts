import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'"
const cspMeta = () => ({
  name: 'csp-meta',
  apply: 'build' as const,
  transformIndexHtml: (html: string) => {
    const out = html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`)
    if (out === html) throw new Error('csp-meta: charset meta not found, CSP not injected')
    return out
  },
})

export default defineConfig({
  plugins: [react(), cspMeta()],
  build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined) },
  server: {
    // 백엔드 nginx(:8080)로 /api 프록시 — 같은 출처로 보여 Origin 검사가 그대로 통한다
    proxy: { '/api': 'http://localhost:8080' },
  },
})
