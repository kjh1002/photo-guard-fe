import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import { Notice } from '../components/Notice'
import { ShieldIcon } from '../components/Layout'

export function LoginPage({ onLoggedIn }: { onLoggedIn: () => Promise<void> }) {
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.login(loginId, password)
      await onLoggedIn()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '로그인할 수 없어요. 잠시 후 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <form className="card login-card" onSubmit={submit}>
        <div className="brand">
          <ShieldIcon />
          우리반 사진 지킴이
        </div>
        <p className="hint">선생님 계정으로 들어가 주세요.</p>
        <label>
          아이디
          <input value={loginId} onChange={(e) => setLoginId(e.target.value)} autoComplete="username" required maxLength={64} />
        </label>
        <label>
          비밀번호
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            maxLength={128}
          />
        </label>
        {error && <Notice kind="bad">{error}</Notice>}
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? '확인하는 중…' : '들어가기'}
        </button>
      </form>
    </div>
  )
}
