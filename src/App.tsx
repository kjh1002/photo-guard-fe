import { useEffect } from 'react'
import { SessionPage } from './pages/SessionPage'
import { dismissSplash } from './splash'
import './styles/app.css'

// 라우트는 '#/s/<session_token>' 하나뿐. 토큰이 없으면(다른 주소·새로고침) 안내만 보여 준다
export default function App({ token }: { token: string | null }) {
  useEffect(() => {
    if (!token) dismissSplash()
  }, [token])
  if (!token) {
    return (
      <div className="login">
        <div className="card login-card">
          <p>쓰시던 앱에서 '사진 등록'을 눌러 시작해 주세요.</p>
          <p className="hint">이 창은 그 앱에서 열었을 때만 쓸 수 있어요.</p>
        </div>
      </div>
    )
  }
  return <SessionPage token={token} />
}
