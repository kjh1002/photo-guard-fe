// 브라우저 쪽 서버 호출 세 가지 (외부API 설계 §5). 세션 토큰은 X-Session-Token 헤더로만 보내고
// 쿠키는 쓰지 않는다 (credentials: 'omit'). 토큰은 호출자가 메모리에 들고 있다.

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  // 끝난 세션(409/410) 응답에 복귀 주소가 있으면 돌아가기 버튼에 쓴다
  readonly returnUrl: string | null
  constructor(status: number, code: string, message: string, returnUrl: string | null = null) {
    super(message)
    this.status = status
    this.code = code
    this.returnUrl = returnUrl
  }
  get ended() {
    return this.status === 409 || this.status === 410
  }
}

export type Mode = 'group' | 'individual'
export type Consent = 'granted' | 'denied' | 'unknown'
export interface SessionChild {
  id: string
  name: string
  consent: Consent
}
export interface Session {
  session_id: string
  partner_name: string
  class_name: string
  children: SessionChild[]
  modes: Mode[]
  expires_at: string
  state: string
}
export type CompleteResult = 'delivered' | 'delivery_unknown' | 'failed'
export interface Completed {
  session_id: string
  result: CompleteResult
  return_url: string
}

async function request<T>(token: string, method: 'GET' | 'POST', path: string, body?: FormData): Promise<T> {
  const res = await fetch(path, { method, headers: { 'X-Session-Token': token }, body, credentials: 'omit' })
  if (!res.ok) {
    let code = 'ERROR'
    let message = '요청을 처리할 수 없어요.'
    let returnUrl: string | null = null
    try {
      const err = (await res.json()) as { code?: unknown; message?: unknown; return_url?: unknown }
      if (typeof err.code === 'string') code = err.code
      if (typeof err.message === 'string') message = err.message
      if (typeof err.return_url === 'string') returnUrl = err.return_url
    } catch {
      /* 본문이 JSON이 아니면 기본 문구 */
    }
    throw new ApiError(res.status, code, message, returnUrl)
  }
  return (await res.json()) as T
}

export const api = {
  session: (token: string) => request<Session>(token, 'GET', '/api/v1/session'),
  // 검수 확인 필드는 서버가 다시 검증한다 (노출 규칙 서버 강제)
  complete: (token: string, image: Blob, mode: Mode, exposedChildIds: string[]) => {
    const form = new FormData()
    form.append('file', image, 'photo.jpg')
    form.append('mode', mode)
    form.append('exposed_child_ids', JSON.stringify(exposedChildIds))
    form.append('full_review_confirmed', 'true')
    form.append('no_exposed_confirmed', exposedChildIds.length === 0 ? 'true' : 'false')
    return request<Completed>(token, 'POST', '/api/v1/session/complete', form)
  },
  cancel: (token: string) => request<{ return_url: string }>(token, 'POST', '/api/v1/session/cancel'),
}
