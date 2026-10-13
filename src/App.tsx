import { useCallback, useEffect, useState } from 'react'
import { api, setCsrfToken, setUnauthorizedHandler, type Me } from './api/client'
import { navigate, useHashRoute } from './components/useHashRoute'
import { Layout } from './components/Layout'
import { LoginPage } from './pages/LoginPage'
import { ClassPickerPage } from './pages/ClassPickerPage'
import { UploadPage } from './pages/UploadPage'
import { PhotosPage } from './pages/PhotosPage'
import { ChildrenPage } from './pages/ChildrenPage'
import './styles/app.css'

type Auth = { state: 'checking' } | { state: 'out' } | { state: 'in'; me: Me }

export default function App() {
  const [auth, setAuth] = useState<Auth>({ state: 'checking' })
  const route = useHashRoute()

  // 세션 확인: /me 성공 시 CSRF 토큰을 메모리에만 둔다
  const refreshMe = useCallback(
    () =>
      api.me().then(
        (me) => {
          setCsrfToken(me.csrf_token)
          setAuth({ state: 'in', me })
        },
        () => setAuth({ state: 'out' }),
      ),
    [],
  )
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setCsrfToken('')
      setAuth({ state: 'out' })
    })
    void refreshMe()
  }, [refreshMe])

  const logout = async () => {
    try {
      await api.logout()
    } finally {
      setCsrfToken('')
      setAuth({ state: 'out' })
      navigate('/')
    }
  }

  if (auth.state === 'checking') return <div className="narrow center">잠시만요…</div>
  if (auth.state === 'out') return <LoginPage onLoggedIn={refreshMe} />

  const { me } = auth
  if (me.role !== 'teacher') {
    return (
      <div className="login">
        <div className="card login-card">
          <p>교사 계정으로 로그인해 주세요.</p>
          <p className="hint">가족용 화면은 준비 중이에요.</p>
          <button type="button" className="btn" onClick={logout}>
            다른 계정으로 들어가기
          </button>
        </div>
      </div>
    )
  }

  // 경로: /class/:id/(upload|photos|children), /classes
  const m = /^\/class\/([^/]+)\/(upload|photos|children)$/.exec(route.path)
  const cls = m ? (me.teacher_classes.find((c) => c.class_id === m[1]) ?? null) : null
  const page = (m?.[2] ?? null) as 'upload' | 'photos' | 'children' | null

  if (!cls) {
    if (me.teacher_classes.length === 1 && route.path !== '/classes') {
      navigate(`/class/${me.teacher_classes[0].class_id}/upload`)
      return null
    }
    return (
      <Layout me={me} cls={null} current={null} onLogout={logout}>
        {me.teacher_classes.length === 0 ? (
          <p className="narrow">아직 맡은 반이 없어요. 관리자에게 문의해 주세요.</p>
        ) : (
          <ClassPickerPage classes={me.teacher_classes} />
        )}
      </Layout>
    )
  }

  const republishId = route.query.get('republish')
  const republish = republishId
    ? {
        photoId: republishId,
        revision: Number(route.query.get('rev')) || 1,
        scope: route.query.get('scope') === 'individual' ? ('individual' as const) : ('group' as const),
      }
    : undefined

  return (
    <Layout me={me} cls={cls} current={page} onLogout={logout}>
      {page === 'upload' && <UploadPage key={`${cls.class_id}:${republishId ?? ''}`} cls={cls} republish={republish} />}
      {page === 'photos' && <PhotosPage cls={cls} />}
      {page === 'children' && <ChildrenPage cls={cls} />}
    </Layout>
  )
}
