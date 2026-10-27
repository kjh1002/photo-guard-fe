import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { parseSessionToken } from './token'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'

// 토큰은 메모리에만 둔다: 읽자마자 주소에서 지워 방문 기록·공유 링크에 남지 않게 한다
let token = parseSessionToken(window.location.hash)
if (token) history.replaceState(null, '', window.location.pathname + window.location.search)

// 로컬 개발: #/dev(단체+개별), #/dev/group, #/dev/individual → 백엔드 없이 가짜 세션으로 화면 전체를 연다 (src/api/mock.ts)
const dev = import.meta.env.DEV ? /^#\/dev(?:\/(group|individual))?$/.exec(window.location.hash) : null
if (dev) {
  const { installMock } = await import('./api/mock')
  installMock(dev[1] ? [dev[1] as 'group' | 'individual'] : ['group', 'individual'])
  token = 'dev'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App token={token} />
  </StrictMode>,
)
