import type { ReactNode } from 'react'

// 서버 문구·안내는 항상 텍스트로만 렌더링한다 (XSS 방지)
export function Notice({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'ok' | 'bad'; children: ReactNode }) {
  return (
    <p className={`note ${kind}`} role={kind === 'bad' ? 'alert' : undefined}>
      {children}
    </p>
  )
}
