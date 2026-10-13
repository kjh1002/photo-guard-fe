import type { ReactNode } from 'react'
import type { Me, TeacherClass } from '../api/client'

interface Props {
  me: Me
  cls: TeacherClass | null
  current: 'upload' | 'photos' | 'children' | null
  onLogout: () => void
  children: ReactNode
}

// 상단 바 + 탭. 반이 정해지면 탭을 보여 준다
export function Layout({ me, cls, current, onLogout, children }: Props) {
  const tabs = cls
    ? [
        { key: 'upload', label: '사진 올리기', href: `#/class/${cls.class_id}/upload` },
        { key: 'photos', label: '사진 목록', href: `#/class/${cls.class_id}/photos` },
        { key: 'children', label: '아이·동의 현황', href: `#/class/${cls.class_id}/children` },
      ]
    : []
  return (
    <div className="app">
      <header className="appbar">
        <div className="brand">
          <ShieldIcon />
          우리반 사진 지킴이
        </div>
        <div className="user">
          <span className="role">선생님</span>
          {cls && (
            <a className="cls-link" href="#/classes">
              {cls.name}
            </a>
          )}
          <span>{me.display_name}</span>
          <button type="button" className="btn sm ghost" onClick={onLogout}>
            나가기
          </button>
        </div>
      </header>
      {tabs.length > 0 && (
        <nav className="tabs">
          {tabs.map((t) => (
            <a key={t.key} href={t.href} className={t.key === current ? 'on' : ''}>
              {t.label}
            </a>
          ))}
        </nav>
      )}
      <main className="main">{children}</main>
    </div>
  )
}

export function ShieldIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  )
}
