import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { parseSessionToken } from './token'

// 토큰은 메모리에만 둔다: 읽자마자 주소에서 지워 방문 기록·공유 링크에 남지 않게 한다
const token = parseSessionToken(window.location.hash)
if (token) history.replaceState(null, '', window.location.pathname + window.location.search)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App token={token} />
  </StrictMode>,
)
