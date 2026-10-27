import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { api, ApiError, type Completed, type Mode, type Session, type SessionChild } from '../api/client'
import type { ChangeDetail, Face, LoadResult, Mask, PhotoGuardEditor, Tool } from '../editor'
import { EditorView } from '../components/EditorView'
import { Stepper } from '../components/Stepper'
import { Notice } from '../components/Notice'
import { consentLabel } from '../components/consentLabel'
import { childLabels } from '../components/childLabel'

type Step = 'start' | 'loading' | 'review' | 'pick' | 'confirm' | 'done'
// 세션 전체 상태: 불러오는 중 → 진행 중 → 끝남(만료·취소·종료 코드). 끝나면 복귀 주소만 알면 된다
type Phase = { kind: 'loading' } | { kind: 'open'; session: Session } | { kind: 'ended'; returnUrl: string | null }

const MAX_BYTES = 10 * 1024 * 1024
const ACCEPT = ['image/jpeg', 'image/png']
const STEP_INDEX: Record<Step, number> = { start: 0, loading: 0, review: 1, pick: 2, confirm: 3, done: 3 }
const RESULT_TEXT = {
  delivered: '알림장으로 보냈어요.',
  delivery_unknown: '보냈지만 확인을 받지 못했어요. 알림장에서 사진이 있는지 확인해 주세요.',
  failed: '알림장이 사진을 받지 못했어요. 잠시 후 알림장에서 다시 시도해 주세요.',
} as const

// 복귀는 최상위 이동(iframe 미지원). 주소는 제휴사 등록 고정값이지만 http(s)만 따른다
function goBack(url: string) {
  if (/^https?:\/\//.test(url)) window.location.assign(url)
}

export function SessionPage({ token }: { token: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [error, setError] = useState('')

  useEffect(() => {
    api.session(token).then(
      (session) => setPhase({ kind: 'open', session }),
      (err: unknown) => {
        if (err instanceof ApiError && err.ended) setPhase({ kind: 'ended', returnUrl: err.returnUrl })
        else setError(err instanceof ApiError ? err.message : '알림장과 연결하지 못했어요. 알림장에서 다시 시작해 주세요.')
      },
    )
  }, [token])

  if (phase.kind === 'ended') return <Ended returnUrl={phase.returnUrl} />
  if (phase.kind === 'loading') {
    return (
      <div className="narrow center">
        {error ? <Notice kind="bad">{error}</Notice> : '잠시만요…'}
      </div>
    )
  }
  return <Flow token={token} session={phase.session} onEnded={(returnUrl) => setPhase({ kind: 'ended', returnUrl })} />
}

function Ended({ returnUrl }: { returnUrl: string | null }) {
  return (
    <div className="login">
      <div className="card login-card">
        <p>이 창은 끝났어요. 알림장으로 돌아가 주세요.</p>
        {returnUrl && (
          <button type="button" className="btn primary" onClick={() => goBack(returnUrl)}>
            돌아가기
          </button>
        )}
      </div>
    </div>
  )
}

// 만료까지 남은 시간(초). 0이 되면 onExpire 한 번
const secondsLeft = (end: number) => Math.max(0, Math.floor((end - Date.now()) / 1000)) || 0
function useCountdown(expiresAt: string, onExpire: () => void) {
  const end = Date.parse(expiresAt)
  const [left, setLeft] = useState(() => secondsLeft(end))
  const expire = useRef(onExpire)
  useEffect(() => {
    expire.current = onExpire
  })
  useEffect(() => {
    const id = setInterval(() => setLeft(secondsLeft(end)), 1000)
    return () => clearInterval(id)
  }, [end])
  useEffect(() => {
    if (left === 0) expire.current()
  }, [left])
  return left
}

interface FlowProps {
  token: string
  session: Session
  onEnded: (returnUrl: string | null) => void
}

function Flow({ token, session, onEnded }: FlowProps) {
  const editorRef = useRef<PhotoGuardEditor | null>(null)
  const children = session.children
  const labels = childLabels(children)
  const [mode, setMode] = useState<Mode | null>(session.modes.length === 1 ? session.modes[0] : null)
  const [step, setStep] = useState<Step>('start')
  const [loaded, setLoaded] = useState<LoadResult | null>(null)
  // 얼굴·가림 목록은 편집기의 change 이벤트를 따르는 사본 (직접 표시·지우기로 바뀐다)
  const [faces, setFaces] = useState<readonly Face[]>([])
  const [masks, setMasks] = useState<readonly Mask[]>([])
  const [tool, setTool] = useState<Tool>('select')
  const [error, setError] = useState('')

  // 단체: 얼굴 번호 → 아이, 보여주기 스위치 / 개별: 얼굴 하나 + 아이 하나
  const [assign, setAssign] = useState<Record<number, string>>({})
  const [revealed, setRevealed] = useState<Set<number>>(new Set())
  const [highlight, setHighlight] = useState<number | null>(null)
  const [selectedFace, setSelectedFace] = useState<number | null>(null)
  const [selectedChild, setSelectedChild] = useState('')

  const [previewUrl, setPreviewUrl] = useState('')
  const [fullChecked, setFullChecked] = useState(false)
  const [noneChecked, setNoneChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Completed | null>(null)

  const left = useCountdown(session.expires_at, () => onEnded(result?.return_url ?? null))

  // 편집기의 보여줄 얼굴 집합은 항상 React 상태를 따른다
  useEffect(() => {
    editorRef.current?.setRevealed(revealed)
  }, [revealed])
  useEffect(() => {
    if (editorRef.current) editorRef.current.tool = tool
  }, [tool])
  const toggleTool = (t: Tool) => setTool((cur) => (cur === t ? 'select' : t))
  const zoomBy = (delta: number) => {
    const el = editorRef.current
    if (el) el.zoom = Math.min(4, Math.max(1, el.zoom + delta))
  }
  // 미리보기 주소는 바뀌거나 화면을 떠날 때 해제한다
  useEffect(() => () => URL.revokeObjectURL(previewUrl), [previewUrl])
  // 전송 성공이면 3초 뒤 알림장으로 돌아간다
  useEffect(() => {
    if (result?.result !== 'delivered') return
    const id = setTimeout(() => goBack(result.return_url), 3000)
    return () => clearTimeout(id)
  }, [result])

  const pickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !editorRef.current) return
    setError('')
    if (!ACCEPT.includes(file.type)) {
      setError('사진 파일만 올릴 수 있어요. 스마트폰으로 찍은 사진을 골라 주세요.')
      return
    }
    if (file.size > MAX_BYTES) {
      setError('사진이 너무 커요. 조금 작은 사진으로 골라 주세요.')
      return
    }
    setStep('loading')
    setTool('select')
    try {
      const res = await editorRef.current.load(file)
      setLoaded(res)
      setFaces(res.faces)
      setMasks(res.masks)
      setAssign({})
      setRevealed(new Set())
      setSelectedFace(null)
      setSelectedChild('')
      setStep('review')
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : '사진을 열 수 없어요. 다른 사진으로 다시 시도해 주세요.')
      setStep('start')
    }
  }

  // 개별 사진: 고르기 전에는 모든 얼굴을 보여 줘 누가 누구인지 확인하고, 번호를 누르면 그 아이만 남기고 가린다.
  // 같은 번호를 다시 누르면 선택이 풀리며 전체가 다시 보인다.
  const allFaceIds = () => new Set(faces.map((f) => f.id))
  // 화면 번호 = 목록 순서(1..n). 얼굴을 지우면 당겨진다. id는 배정·보여줌을 잇는 내부 키(편집기와 동일 규칙)
  const labelOf = (id: number) => faces.findIndex((f) => f.id === id) + 1
  const onFaceClick = (id: number) => {
    if (step !== 'pick') return
    if (mode === 'individual') {
      const next = selectedFace === id ? null : id
      setSelectedFace(next)
      setSelectedChild('')
      setRevealed(next === null ? allFaceIds() : new Set([next]))
    } else {
      setHighlight(id)
      document.getElementById(`face-row-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
  }

  // 편집기에서 얼굴이 추가·삭제되면 목록을 따라가고, 지워진 번호의 배정·보여줌·선택을 버린다
  const onEditorChange = (d: ChangeDetail) => {
    setMasks(d.masks)
    setFaces(d.faces)
    const ids = new Set(d.faces.map((f) => f.id))
    setAssign((a) => (Object.keys(a).every((k) => ids.has(Number(k))) ? a : Object.fromEntries(Object.entries(a).filter(([k]) => ids.has(Number(k))))))
    setRevealed((r) => ([...r].every((id) => ids.has(id)) ? r : new Set([...r].filter((id) => ids.has(id)))))
    if (selectedFace !== null && !ids.has(selectedFace)) {
      setSelectedFace(null)
      setSelectedChild('')
      if (step === 'pick' && mode === 'individual') setRevealed(ids)
    }
  }

  const goPick = () => {
    setTool('select')
    if (editorRef.current) editorRef.current.zoom = 1
    if (mode === 'individual') setRevealed(selectedFace === null ? allFaceIds() : new Set([selectedFace]))
    setStep('pick')
  }
  // 가리기 확인 단계로 돌아가면 기본 상태(모두 가림)로 본다
  const backToReview = () => {
    if (mode === 'individual') setRevealed(new Set())
    setStep('review')
  }

  const goConfirm = async () => {
    if (!editorRef.current) return
    setBusy(true)
    try {
      const blob = await editorRef.current.exportJpeg()
      setPreviewUrl(URL.createObjectURL(blob))
      setFullChecked(false)
      setNoneChecked(false)
      setStep('confirm')
    } catch {
      setError('사진을 준비하지 못했어요. 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  const childById = (id: string) => children.find((c) => c.id === id)
  const exposedIds: string[] =
    mode === 'individual'
      ? selectedChild
        ? [selectedChild]
        : []
      : [...revealed].map((f) => assign[f]).filter((id): id is string => Boolean(id))
  const exposedNames = exposedIds.map((id) => labels.get(id) ?? '').filter(Boolean)

  // 세션이 끝난 응답(409/410)은 어느 호출이든 끝 화면으로
  const fail = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.ended) onEnded(err.returnUrl)
    else setError(err instanceof ApiError ? err.message : fallback)
  }

  const submit = async () => {
    if (!editorRef.current || !mode) return
    setBusy(true)
    setError('')
    try {
      const blob = await editorRef.current.exportJpeg()
      const res = await api.complete(token, blob, mode, exposedIds)
      setResult(res)
      setStep('done')
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        // 노출 규칙 위반 — 보여줄 아이를 다시 고른다
        setError(err.message)
        setRevealed(new Set())
        setStep('pick')
      } else {
        fail(err, '보내지 못했어요. 잠시 후 다시 시도해 주세요.')
      }
    } finally {
      setBusy(false)
    }
  }

  const cancel = async () => {
    if (!window.confirm('그만두면 사진은 알림장에 올라가지 않아요. 그만둘까요?')) return
    setBusy(true)
    try {
      const { return_url } = await api.cancel(token)
      editorRef.current?.reset()
      goBack(return_url)
    } catch (err) {
      fail(err, '지금은 그만둘 수 없어요. 잠시 후 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  const restart = () => {
    editorRef.current?.reset()
    setLoaded(null)
    setError('')
    setStep('start')
  }

  // 사진은 찾는 중에도 보이게 두고, 그 위에 안내만 띄운다
  const editorVisible = step === 'loading' || step === 'review' || step === 'pick'

  return (
    <div className="app">
      <header className="appbar">
        <div className="brand">
          <BrandIcon />
          <img src="/wordmark.svg" alt="우리반 사진 지킴이" />
        </div>
        <div className="user">
          <span className="cls-link">
            {session.partner_name} · {session.class_name}
          </span>
          <span className="role">
            남은 시간 {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </span>
          {step !== 'done' && (
            <button type="button" className="btn sm ghost" onClick={cancel} disabled={busy}>
              그만두기
            </button>
          )}
        </div>
      </header>
      <main className="main">
        <section className="upload">
          <Stepper index={STEP_INDEX[step]} done={step === 'done'} />
          {error && <Notice kind="bad">{error}</Notice>}

          {step === 'start' && (
            <div className="narrow">
              {session.modes.length > 1 && (
                <>
                  <h2>어떤 사진인가요?</h2>
                  <div className="mode-cards">
                    <button type="button" className={`mode-card ${mode === 'group' ? 'on' : ''}`} onClick={() => setMode('group')}>
                      <b>단체 사진</b>
                      <span>반 가족들에게 보내요. 동의한 아이만 보여요</span>
                    </button>
                    <button
                      type="button"
                      className={`mode-card ${mode === 'individual' ? 'on' : ''}`}
                      onClick={() => setMode('individual')}
                    >
                      <b>개별 사진</b>
                      <span>한 가족에게만 보내요. 그 아이만 보이고 나머지는 모두 가려요</span>
                    </button>
                  </div>
                </>
              )}
              {mode && (
                <label className="drop">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 16V4" />
                    <path d="m6 10 6-6 6 6" />
                    <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                  </svg>
                  <b>사진을 골라 주세요</b>
                  <span className="hint">사진은 선생님 기기 안에서 먼저 가려지고, 확인을 마친 뒤에만 알림장으로 가요.</span>
                  <span className="pick" aria-hidden="true">사진 고르기</span>
                  <input type="file" accept="image/jpeg,image/png" aria-label="사진 고르기" onChange={pickFile} />
                </label>
              )}
            </div>
          )}

          <div className="work" hidden={!editorVisible && step !== 'confirm'}>
            <div className="stage">
              {step === 'loading' && (
                <div className="stage-head">
                  <div>
                    <h2>얼굴을 찾고 있어요</h2>
                    <p>잠시만 기다려 주세요.</p>
                  </div>
                  <span className="badge">이 사진은 선생님 기기 밖으로 나가지 않아요</span>
                </div>
              )}
              {editorVisible && step !== 'loading' && (
                <div className="stage-head">
                  <div>
                    <h2>{step === 'review' ? '가리기 확인' : '누구 얼굴을 보여줄까요?'}</h2>
                    <p>
                      {step === 'review'
                        ? '자동으로 찾은 얼굴은 모두 가려 두었어요. 빠진 곳이 있으면 직접 가려 주세요.'
                        : mode === 'individual'
                          ? '사진을 보낼 아이의 얼굴 번호를 눌러 주세요.'
                          : '얼굴 번호마다 아이 이름을 고르면, 그 아이 가족이 동의했는지 바로 보여요.'}
                    </p>
                  </div>
                  <span className="badge">
                    {step === 'review' ? '이 사진은 선생님 기기 밖으로 나가지 않아요' : '고르지 않은 얼굴은 가린 채로 보내요'}
                  </span>
                </div>
              )}
              <EditorView
                editorRef={editorRef}
                hidden={!editorVisible}
                loading={step === 'loading'}
                onFaceClick={onFaceClick}
                onChange={onEditorChange}
                onError={(m) => setError(m)}
              />
              {step === 'review' && (
                <div className="tools">
                  <button type="button" className={`btn ${tool === 'mask' ? 'on' : ''}`} onClick={() => toggleTool('mask')}>
                    명찰·배경 직접 가리기
                  </button>
                  <button type="button" className={`btn ${tool === 'face' ? 'on' : ''}`} onClick={() => toggleTool('face')}>
                    놓친 얼굴 표시하기
                  </button>
                  <button type="button" className="btn" onClick={() => zoomBy(0.5)}>
                    크게 보기 +
                  </button>
                  <button type="button" className="btn" onClick={() => zoomBy(-0.5)}>
                    작게 보기 −
                  </button>
                  {masks.length > 0 && (
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => editorRef.current?.removeMask(masks[masks.length - 1].id)}
                    >
                      마지막 가림 지우기
                    </button>
                  )}
                  <span className="hint">
                    {tool === 'mask'
                      ? '사진 위를 드래그하면 그 부분이 가려져요.'
                      : tool === 'face'
                        ? '사진 위를 드래그해서 얼굴을 감싸 주세요. 번호가 붙고 가려져요.'
                        : '직접 가리기를 켜고 사진 위를 드래그하면 그 부분이 가려져요. 놓친 얼굴은 얼굴 표시하기로 감싸 주세요.'}
                  </span>
                </div>
              )}
              {step === 'confirm' && (
                <div className="stage-head">
                  <div>
                    <h2>올리기 전 확인</h2>
                    <p>알림장으로 갈 사진 그대로예요. 가려야 할 곳이 보이면 이전 단계로 돌아가 주세요.</p>
                  </div>
                </div>
              )}
              {step === 'confirm' && previewUrl && <img className="preview" src={previewUrl} alt="올라갈 사진 미리보기" />}
            </div>

            <aside className="side">
              {step === 'review' && loaded && (
                <>
                  <div className="card">
                    <h3>자동으로 해 둔 것</h3>
                    <div className="done-list">
                      <Item ok>
                        얼굴 {faces.length}개를 찾아 모두 가렸어요
                        <small>흐림은 사진에 새겨져서 되돌릴 수 없어요</small>
                      </Item>
                      <Item ok>
                        사진에 숨은 위치 정보와 촬영 정보는 보낼 때 지워져요
                        <small>어디서 찍었는지 알 수 없게 돼요</small>
                      </Item>
                      {loaded.textDetection === 'auto' && (
                        <Item ok>
                          글자가 있는 곳을 자동으로 가렸어요
                          <small>명찰·현수막은 한 번 더 확인해 주세요</small>
                        </Item>
                      )}
                    </div>
                  </div>
                  <div className="card">
                    <h3>선생님이 확인할 것</h3>
                    <div className="done-list">
                      <Item warn>
                        자동으로 못 찾은 얼굴이 있을 수 있어요
                        <small>보이면 직접 가려 주세요</small>
                      </Item>
                      <Item>
                        명찰·이름표
                        <small>이름이 보이는 곳은 직접 가려 주세요</small>
                      </Item>
                      <Item>
                        배경 글자·현수막
                        <small>유치원 이름이나 반 이름도 가려 주세요</small>
                      </Item>
                    </div>
                    {masks.length > 0 && <span className="chip mute">직접 가림 {masks.length}곳</span>}
                  </div>
                  <div className="card">
                    <h3>얼굴 목록</h3>
                    {faces.length === 0 && <p className="hint">찾은 얼굴이 없어요. 놓친 얼굴은 사진 위에 직접 표시해 주세요.</p>}
                    <div className="frows">
                      {faces.map((f, i) => (
                        <div key={f.id} className="frow">
                          <span className="n">{i + 1}</span>
                          <span className="hint">
                            {i + 1}번 · {f.source === 'manual' ? '선생님이 표시함' : '자동으로 찾음'}
                          </span>
                          <button
                            type="button"
                            className="btn sm ghost"
                            aria-label={`${i + 1}번은 얼굴이 아님 · 지우기`}
                            onClick={() => editorRef.current?.removeFace(f.id)}
                          >
                            얼굴 아님 · 지우기
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="actions">
                    <button type="button" className="btn ghost" onClick={restart}>
                      다른 사진 고르기
                    </button>
                    <button type="button" className="btn primary" onClick={goPick}>
                      다음 · 보여줄 아이 고르기
                    </button>
                  </div>
                </>
              )}

              {step === 'pick' && mode === 'group' && (
                <>
                  <div className="card">
                    <h3>얼굴마다 아이 고르기</h3>
                    {faces.length === 0 && <p className="hint">찾은 얼굴이 없어요. 모두 가린 채로 보내요.</p>}
                    <div className="frows">
                      {faces.map((f, i) => {
                        const childId = assign[f.id] ?? ''
                        const child = childId ? childById(childId) : undefined
                        const on = revealed.has(f.id)
                        return (
                          <div key={f.id} id={`face-row-${f.id}`} className={`frow ${highlight === f.id ? 'hl' : ''}`}>
                            <span className={`n ${on ? 'open' : ''}`}>{i + 1}</span>
                            <div>
                              <select
                                aria-label={`${i + 1}번 얼굴의 아이`}
                                value={childId}
                                onChange={(e) => {
                                  const next = e.target.value
                                  setAssign((a) => ({ ...a, [f.id]: next }))
                                  setRevealed((r) => {
                                    const s = new Set(r)
                                    s.delete(f.id)
                                    return s
                                  })
                                }}
                              >
                                <option value="">아이 고르기</option>
                                {children.map((c) => (
                                  <option
                                    key={c.id}
                                    value={c.id}
                                    // 한 아이는 한 얼굴에만
                                    disabled={Object.entries(assign).some(([fid, cid]) => cid === c.id && Number(fid) !== f.id)}
                                  >
                                    {labels.get(c.id)}
                                  </option>
                                ))}
                              </select>
                              <span className="st">
                                {child ? <ConsentChip child={child} /> : <span className="hint">고르지 않으면 가린 채로 보내요</span>}
                                {child && child.consent !== 'granted' && <span className="hint"> · 가린 채로 둬요</span>}
                              </span>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={on}
                              aria-label="보여주기"
                              className={`toggle ${on ? 'on' : ''}`}
                              disabled={child?.consent !== 'granted'}
                              onClick={() =>
                                setRevealed((r) => {
                                  const s = new Set(r)
                                  if (s.has(f.id)) s.delete(f.id)
                                  else s.add(f.id)
                                  return s
                                })
                              }
                            />
                          </div>
                        )
                      })}
                    </div>
                  </div>
                  <div className="actions">
                    <button type="button" className="btn ghost" onClick={() => setStep('review')}>
                      이전
                    </button>
                    <button type="button" className="btn primary" onClick={goConfirm} disabled={busy}>
                      다음 · 올리기 전 확인
                    </button>
                  </div>
                </>
              )}

              {step === 'pick' && mode === 'individual' && (
                <>
                  <div className="card">
                    <h3>사진을 보낼 아이</h3>
                    <p className="hint">
                      얼굴 번호를 누르면 그 아이만 보이고 나머지는 가려요. 같은 번호를 다시 누르면 전체가 다시 보여요. 이 사진은
                      선택한 아이의 가족에게만 보내요.
                    </p>
                    <div className="face-buttons">
                      {faces.map((f, i) => (
                        <button
                          type="button"
                          key={f.id}
                          className={`n-btn ${selectedFace === f.id ? 'on' : ''}`}
                          onClick={() => onFaceClick(f.id)}
                        >
                          {i + 1}
                        </button>
                      ))}
                    </div>
                    {selectedFace !== null && (
                      <label>
                        {labelOf(selectedFace)}번 얼굴은 누구인가요?
                        <select value={selectedChild} onChange={(e) => setSelectedChild(e.target.value)}>
                          <option value="">아이 고르기</option>
                          {children.map((c) => (
                            <option key={c.id} value={c.id}>
                              {labels.get(c.id)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                  <div className="actions">
                    <button type="button" className="btn ghost" onClick={backToReview}>
                      이전
                    </button>
                    <button
                      type="button"
                      className="btn primary"
                      onClick={goConfirm}
                      disabled={busy || selectedFace === null || !selectedChild}
                    >
                      다음 · 올리기 전 확인
                    </button>
                  </div>
                </>
              )}

              {step === 'confirm' && (
                <>
                  <div className="card">
                    <h3>보여주는 아이</h3>
                    <p>
                      {exposedNames.length > 0
                        ? `보여주는 아이: ${exposedNames.join(', ')} · 나머지 얼굴은 가린 채로`
                        : '보여주는 아이가 없어요'}
                    </p>
                    {mode === 'individual' && <p className="hint">이 사진은 선택한 아이의 가족에게만 보내요.</p>}
                    <label className="check">
                      <input type="checkbox" checked={fullChecked} onChange={(e) => setFullChecked(e.target.checked)} />
                      사진 전체를 확인했어요
                    </label>
                    {exposedNames.length === 0 && (
                      <label className="check">
                        <input type="checkbox" checked={noneChecked} onChange={(e) => setNoneChecked(e.target.checked)} />
                        보여주는 아이가 없어요 — 확인했어요
                      </label>
                    )}
                  </div>
                  <div className="two">
                    <div className="card">
                      <h3>올리면 남는 것</h3>
                      <ul>
                        <li>알림장 서비스에는 가린 사진과 보여주는 아이 목록·확인 기록이 전달돼요</li>
                      </ul>
                    </div>
                    <div className="card">
                      <h3>남지 않는 것</h3>
                      <ul>
                        <li>원본 사진과 얼굴 위치는 이 기기 밖으로 나가지 않아요</li>
                        <li>우리반 사진지킴이 서버에는 사진이 남지 않아요</li>
                      </ul>
                    </div>
                  </div>
                  <div className="actions">
                    <button type="button" className="btn ghost" onClick={() => setStep('pick')} disabled={busy}>
                      이전
                    </button>
                    <button
                      type="button"
                      className="btn primary"
                      onClick={submit}
                      disabled={busy || !fullChecked || (exposedNames.length === 0 && !noneChecked)}
                    >
                      {busy ? '보내는 중…' : '알림장으로 보내기'}
                    </button>
                  </div>
                </>
              )}
            </aside>
          </div>

          {step === 'done' && result && (
            <div className="narrow">
              <Notice kind={result.result === 'delivered' ? 'ok' : 'warn'}>
                <b>{RESULT_TEXT[result.result]}</b>
                {result.result === 'delivered' && (
                  <>
                    <br />
                    {exposedNames.length > 0
                      ? `보여주는 아이: ${exposedNames.join(', ')} · 나머지 얼굴은 가린 채로 보냈어요.`
                      : '보여주는 아이가 없어요 · 모든 얼굴을 가린 채로 보냈어요.'}
                    <br />
                    3초 뒤 알림장으로 돌아가요.
                  </>
                )}
              </Notice>
              <div className="actions">
                <button type="button" className="btn primary" onClick={() => goBack(result.return_url)}>
                  {result.result === 'delivered' ? '지금 돌아가기' : '돌아가기'}
                </button>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

function Item({ ok, warn, children }: { ok?: boolean; warn?: boolean; children: ReactNode }) {
  return (
    <div>
      <span className={`ic ${ok ? 'ok' : warn ? 'warn' : 'todo'}`}>{ok ? '✓' : warn ? '!' : ''}</span>
      <span>{children}</span>
    </div>
  )
}

function ConsentChip({ child }: { child: SessionChild }) {
  const { cls, text } = consentLabel(child.consent)
  return <span className={`chip ${cls}`}>{text}</span>
}

function BrandIcon() {
  return (
    <svg viewBox="97 125 456 456" aria-hidden="true">
      <mask id="brand-cut">
        <rect x="97" y="125" width="456" height="456" fill="#fff" />
        <path d="M315 290C315 287.3 316.1 284.8 317.9 282.9C319.8 281.1 322.3 280 325 280C327.7 280 330.2 281.1 332.1 282.9C333.9 284.8 335 287.3 335 290C339.7 330.3 337.7 370.7 329 411C329 412.1 328.6 413.1 327.8 413.8C327.1 414.6 326.1 415 325 415C323.9 415 322.9 414.6 322.2 413.8C321.4 413.1 321 412.1 321 411C325.7 370.7 323.7 330.3 315 290Z" />
      </mask>
      <g fill="currentColor" mask="url(#brand-cut)">
        <path d="M325 269C336.3 269 354.3 283.1 377 291.2C394 297.3 411 299.3 418.6 305.3C426.1 311.4 428 319.5 428 331.6C428 402.2 397.8 452.7 337.3 483C329.7 487 320.3 487 312.7 483C252.2 452.7 222 402.2 222 331.6C222 319.5 223.9 311.4 231.5 305.3C239 299.3 256 297.3 273 291.2C295.7 283.1 313.7 269 325 269Z" />
        <path d="M201 268.5C201 295.8 183.1 318 161 318C138.9 318 121 295.8 121 268.5C121 241.2 138.9 219 161 219C183.1 219 201 241.2 201 268.5Z" />
        <path d="M529 268.5C529 295.8 511.1 318 489 318C466.9 318 449 295.8 449 268.5C449 241.2 466.9 219 489 219C511.1 219 529 241.2 529 268.5Z" />
      </g>
    </svg>
  )
}
