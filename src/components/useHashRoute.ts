import { useEffect, useState } from 'react'

// 해시 라우팅 (라우터 라이브러리 없이). '#/class/abc/upload?republish=x' → { path, query }
export interface Route {
  path: string
  query: URLSearchParams
}

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, '') || '/'
  const [path, qs = ''] = raw.split('?', 2)
  return { path, query: new URLSearchParams(qs) }
}

export function navigate(path: string) {
  window.location.hash = path
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState(parse)
  useEffect(() => {
    const onChange = () => setRoute(parse())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}
