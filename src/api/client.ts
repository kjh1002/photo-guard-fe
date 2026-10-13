// 서버 호출 한 곳: 쿠키 세션 + CSRF 헤더 + {code, message} 오류 해석.
// CSRF 토큰은 메모리에만 둔다 (브라우저 저장소 금지 — 소프트웨어개발보안가이드 중요정보 평문저장).

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

let csrfToken = ''
let onUnauthorized: () => void = () => {}

export function setCsrfToken(token: string) {
  csrfToken = token
}
export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

async function request<T>(method: string, path: string, body?: BodyInit, json = true): Promise<T> {
  const headers: Record<string, string> = {}
  if (!SAFE.has(method)) headers['X-CSRF-Token'] = csrfToken
  if (json && body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(path, { method, headers, body, credentials: 'same-origin' })
  if (res.status === 401) onUnauthorized()
  if (!res.ok) {
    let code = 'ERROR'
    let message = '요청을 처리할 수 없어요.'
    try {
      const err = (await res.json()) as { code?: unknown; message?: unknown }
      if (typeof err.code === 'string') code = err.code
      if (typeof err.message === 'string') message = err.message
    } catch {
      /* 본문이 JSON이 아니면 기본 문구 */
    }
    throw new ApiError(res.status, code, message)
  }
  return (await res.json()) as T
}

const get = <T>(path: string) => request<T>('GET', path)
const post = <T>(path: string, body: unknown) => request<T>('POST', path, JSON.stringify(body))
const del = <T>(path: string) => request<T>('DELETE', path)
const postForm = <T>(path: string, form: FormData) => request<T>('POST', path, form, false)

// ---------------------------------------------------------------- 타입

export interface TeacherClass {
  class_id: string
  name: string
  can_lookup_provenance: boolean
}
export interface Me {
  user_id: string
  role: string
  display_name: string
  csrf_token: string
  teacher_classes: TeacherClass[]
}
export interface ChildConsent {
  child_id: string
  alias: string
  effective: boolean
  version: number
  answered: boolean // 확인된 가족 중 한 명이라도 답했는지 (false = "아직 답이 없어요")
}
export interface PhotoItem {
  photo_id: string
  status: 'active' | 'blocked'
  blocked_reason: string | null
  revision: number
  version_no: number | null
  exposed: { child_id: string; alias: string }[]
  share_ends_at: string
  created_at: string
  scope?: 'group' | 'individual'
}
export interface PublishResult {
  photo_id: string
  version_no: number
  revision: number
}
export interface GuardianLink {
  link_id: string
  child_id: string
  child_alias: string
  guardian_name: string
  status: string
}
export interface ReviewMeta {
  scope: 'group' | 'individual'
  exposedChildIds: string[]
  expectedRevision?: number
}

const enc = encodeURIComponent

// ---------------------------------------------------------------- 엔드포인트

export const api = {
  login: (login_id: string, password: string) => post<{ ok: boolean }>('/api/identity/login', { login_id, password }),
  logout: () => post<{ ok: boolean }>('/api/identity/logout', {}),
  me: () => get<Me>('/api/identity/me'),

  classConsents: (classId: string) => get<ChildConsent[]>(`/api/consent/classes/${enc(classId)}`),
  addChild: (classId: string, alias: string) =>
    post<{ child_id: string }>(`/api/identity/classes/${enc(classId)}/children`, { alias }),
  createInvite: (classId: string, childId: string) =>
    post<{ invite_id: string; code: string; expires_at: string }>(`/api/identity/classes/${enc(classId)}/invites`, {
      child_id: childId,
    }),
  pendingLinks: (classId: string) =>
    get<GuardianLink[]>(`/api/identity/classes/${enc(classId)}/guardian-links?status=pending`),
  decideLink: (linkId: string, decision: 'verify' | 'reject' | 'revoke') =>
    post<{ status: string }>(`/api/identity/guardian-links/${enc(linkId)}/decision`, { decision }),

  listPhotos: (classId: string) => get<PhotoItem[]>(`/api/photo/classes/${enc(classId)}/photos`),
  deletePhoto: (photoId: string) => del<{ ok: boolean }>(`/api/photo/photos/${enc(photoId)}`),
  thumbUrl: (photoId: string) => `/api/distribution/photos/${enc(photoId)}/image?size=thumb`,
  fullUrl: (photoId: string) => `/api/distribution/photos/${enc(photoId)}/image?size=full`,

  // 게시(새 사진) 또는 재게시(내려간 사진의 새 버전). 검수 확인 필드는 서버가 다시 검증한다
  publish: (classId: string, image: Blob, meta: ReviewMeta, republishPhotoId?: string) => {
    const form = new FormData()
    form.append('file', image, 'photo.jpg')
    form.append('exposed_child_ids', JSON.stringify(meta.exposedChildIds))
    form.append('full_review_confirmed', 'true')
    form.append('no_exposed_confirmed', meta.exposedChildIds.length === 0 ? 'true' : 'false')
    if (republishPhotoId !== undefined) {
      // 재게시는 사진에 정해진 구분(단체·개별)을 그대로 따르므로 scope를 보내지 않는다
      form.append('expected_revision', String(meta.expectedRevision ?? 1))
      return postForm<PublishResult>(`/api/photo/photos/${enc(republishPhotoId)}/versions`, form)
    }
    form.append('scope', meta.scope)
    return postForm<PublishResult>(`/api/photo/classes/${enc(classId)}/photos`, form)
  },
}
