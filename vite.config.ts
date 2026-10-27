import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined) },
  server: {
    // 백엔드 nginx(:8080)로 /api 프록시 — 같은 출처로 보여 Origin 검사가 그대로 통한다
    proxy: { '/api': 'http://localhost:8080' },
  },
})
