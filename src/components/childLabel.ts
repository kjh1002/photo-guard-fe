const ORDINAL = ['첫', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열']

// 화면에 보일 아이 이름. 같은 이름이 둘 이상이면 순서로 구분한다 ("하늘 · 두 번째"). id는 절대 보이지 않는다
export function childLabels(children: readonly { id: string; name: string }[]): Map<string, string> {
  const count = new Map<string, number>()
  for (const c of children) count.set(c.name, (count.get(c.name) ?? 0) + 1)
  const seen = new Map<string, number>()
  const out = new Map<string, string>()
  for (const c of children) {
    const n = (seen.get(c.name) ?? 0) + 1
    seen.set(c.name, n)
    out.set(c.id, (count.get(c.name) ?? 1) > 1 ? `${c.name} · ${ORDINAL[n - 1] ?? n} 번째` : c.name)
  }
  return out
}
