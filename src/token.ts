// 세션 토큰은 '#/s/st_…' 조각(fragment)으로만 들어온다. 호출자는 읽은 뒤 즉시 주소에서 지운다 (외부API 설계 §7)
export function parseSessionToken(hash: string): string | null {
  return /^#\/s\/(st_[A-Za-z0-9_-]{16,})$/.exec(hash)?.[1] ?? null
}
