import { Fragment, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { api, ApiError, type Completed, type CompleteResult, type Mode, type Session, type SessionChild } from '../api/client'
import { DEFAULT_EFFECT, type ChangeDetail, type Face, type FaceEffect, type LoadResult, type PhotoGuardEditor, type Tool } from '../editor'
import { EditorView } from '../components/EditorView'
import { BrandIcon } from '../components/BrandIcon'
import { dismissSplash } from '../splash'
import { ro } from '../josa'
import { Stepper } from '../components/Stepper'
import { Notice } from '../components/Notice'
import { consentLabel } from '../components/consentLabel'
import { childLabels } from '../components/childLabel'

type Step = 'start' | 'loading' | 'review' | 'pick' | 'confirm' | 'done'
// 세션 전체 상태: 불러오는 중 → 진행 중 → 끝남(만료·취소·종료 코드). 끝나면 복귀 주소만 알면 된다
type Phase = { kind: 'loading' } | { kind: 'open'; session: Session } | { kind: 'ended'; returnUrl: string | null; partnerName?: string }

const MAX_BYTES = 10 * 1024 * 1024
const MAX_PIXELS = 25_000_000
const ACCEPT = ['image/jpeg', 'image/png']
const EFFECTS: [FaceEffect['kind'], string][] = [['blur', '블러'], ['mosaic', '모자이크'], ['color', '색상']]
const SWATCHES: [string, 'black' | 'white' | 'grey'][] = [['#000000', 'black'], ['#ffffff', 'white'], ['#9da3ba', 'grey']]
const STEP_INDEX: Record<Step, number> = { start: 0, loading: 0, review: 1, pick: 2, confirm: 3, done: 3 }
const resultText = (partner: string): Record<CompleteResult, string> => ({
  delivered: `${partner}${ro(partner)} 보냈어요.`,
  delivery_unknown: `보냈지만 확인을 받지 못했어요. ${partner}에서 사진이 있는지 확인해 주세요.`,
  failed: `${partner}에 사진이 전달되지 않았어요. 잠시 후 ${partner}에서 다시 시도해 주세요.`,
})

// 복귀는 최상위 이동(iframe 미지원). 주소는 제휴사 등록 고정값이지만 http(s)만 따른다
function goBack(url: string) {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return
  }
  const loopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  if (u.protocol === 'https:' || (u.protocol === 'http:' && loopback)) window.location.assign(u.href)
}

export function SessionPage({ token }: { token: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [error, setError] = useState('')
  const [canRetry, setCanRetry] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (phase.kind !== 'loading' || error) dismissSplash()
  }, [phase.kind, error])

  useEffect(() => {
    api.session(token).then(
      (session) => setPhase({ kind: 'open', session }),
      (err: unknown) => {
        if (err instanceof ApiError && err.ended) return setPhase({ kind: 'ended', returnUrl: err.returnUrl })
        // 망 오류·시간 초과·서버 오류는 메모리의 같은 토큰으로 다시 조회할 수 있다 (서버는 열린 세션의 재조회를 허용). 토큰이 거부된 경우는 제외
        setCanRetry(!(err instanceof ApiError) || err.status === 0 || err.status >= 500 || err.code === 'SESSION_PROCESSING')
        setError(err instanceof ApiError ? err.message : '연결하지 못했어요. 잠시 후 다시 시도해 주세요.')
      },
    )
  }, [token, attempt])

  if (phase.kind === 'ended') return <Ended returnUrl={phase.returnUrl} partnerName={phase.partnerName} />
  if (phase.kind === 'loading') {
    if (error) {
      return (
        <div className="narrow center">
          <Notice kind="bad">{error}</Notice>
          {canRetry && (
            <button type="button" className="btn primary" onClick={() => { setError(''); setAttempt((a) => a + 1) }}>
              다시 시도
            </button>
          )}
        </div>
      )
    }
    return attempt > 0 ? (
      <div className="narrow center">
        <Notice>다시 연결하는 중…</Notice>
      </div>
    ) : null
  }
  return <Flow token={token} session={phase.session} onEnded={(returnUrl) => setPhase({ kind: 'ended', returnUrl, partnerName: phase.session.partner_name })} />
}

function Ended({ returnUrl, partnerName }: { returnUrl: string | null; partnerName?: string }) {
  return (
    <div className="login">
      <div className="card login-card">
        <p>이 창은 끝났어요. {partnerName ? `${partnerName}${ro(partnerName)}` : '원래 앱으로'} 돌아가 주세요.</p>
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
function imageDims(file: File): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve({ w: img.naturalWidth, h: img.naturalHeight }) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('open')) }
    img.src = url
  })
}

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
  const [tool, setTool] = useState<Tool>('select')
  const [thumbs, setThumbs] = useState<Map<number, string | null>>(new Map())
  const snapThumbs = (fs: readonly Face[]) => setThumbs(new Map(fs.map((f) => [f.id, editorRef.current?.faceImage(f.id) ?? null])))
  const [error, setError] = useState('')

  // 단체: 얼굴 번호 → 아이, 보여주기 스위치 / 개별: 얼굴 하나 + 아이 하나
  const [assign, setAssign] = useState<Record<number, string>>({})
  const [revealed, setRevealed] = useState<Set<number>>(new Set())
  const [highlight, setHighlight] = useState<number | null>(null)
  const [hoverFace, setHoverFace] = useState<number | null>(null)
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    editorRef.current?.setHover(hoverFace)
  }, [hoverFace])
  useEffect(() => {
    if (step !== 'review' || highlight === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Backspace' && e.key !== 'Delete') return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      e.preventDefault()
      editorRef.current?.removeFace(highlight)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step, highlight])
  const detailFace = step === 'review' && highlight !== null ? (faces.find((f) => f.id === highlight) ?? null) : null
  const detailEffect = detailFace?.effect ?? DEFAULT_EFFECT
  const detailColor = detailEffect.color ?? '#9da3ba'
  const setEffect = (id: number, effect: FaceEffect) => editorRef.current?.setFaceEffect(id, effect)
  const [selectedFace, setSelectedFace] = useState<number | null>(null)
  useEffect(() => {
    editorRef.current?.setHighlight(step === 'pick' && mode === 'individual' ? selectedFace : highlight)
    editorRef.current?.setPeek(step === 'pick' ? (mode === 'individual' ? selectedFace : highlight) : null)
  }, [highlight, selectedFace, step, mode])
  const [selectedChild, setSelectedChild] = useState('')

  const [previewUrl, setPreviewUrl] = useState('')
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null)
  const [fullChecked, setFullChecked] = useState(false)
  const [noneChecked, setNoneChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Completed | null>(null)

  const busyRef = useRef(false)
  const expiredRef = useRef(false)
  const endedRef = useRef(false)
  const endOnce = (url: string | null) => { if (!endedRef.current) { endedRef.current = true; onEnded(url) } }
  const left = useCountdown(session.expires_at, () => {
    if (busyRef.current) {
      expiredRef.current = true
      return
    }
    endOnce(result?.return_url ?? null)
  })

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
  // 전송 성공이면 3·2·1을 세고 제휴사 앱으로 돌아간다
  const [backIn, setBackIn] = useState(3)
  useEffect(() => {
    if (result?.result !== 'delivered') return
    const id = setTimeout(() => (backIn > 1 ? setBackIn(backIn - 1) : goBack(result.return_url)), 1000)
    return () => clearTimeout(id)
  }, [result, backIn])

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
    const dims = await imageDims(file).catch(() => null)
    if (!dims || dims.w * dims.h > MAX_PIXELS) {
      setError('사진 해상도가 너무 커요. 2500만 화소 이하 사진으로 골라 주세요.')
      return
    }
    setStep('loading')
    setTool('select')
    try {
      const res = await editorRef.current.load(file)
      setLoaded(res)
      setFaces(res.faces)
      snapThumbs(res.faces)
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
  const onFaceClick = (id: number) => {
    if (step === 'review') {
      const next = highlight === id ? null : id
      setHighlight(next)
      if (next !== null) document.getElementById(`face-row-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      return
    }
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
    setFaces(d.faces)
    snapThumbs(d.faces)
    const ids = new Set(d.faces.map((f) => f.id))
    setAssign((a) => (Object.keys(a).every((k) => ids.has(Number(k))) ? a : Object.fromEntries(Object.entries(a).filter(([k]) => ids.has(Number(k))))))
    setRevealed((r) => ([...r].every((id) => ids.has(id)) ? r : new Set([...r].filter((id) => ids.has(id)))))
    if (highlight !== null && !ids.has(highlight)) setHighlight(null)
    if (selectedFace !== null && !ids.has(selectedFace)) {
      setSelectedFace(null)
      setSelectedChild('')
      if (step === 'pick' && mode === 'individual') setRevealed(ids)
    }
  }

  const goPick = () => {
    setTool('select')
    setHighlight(null)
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
      setPreviewBlob(blob)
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
  const exposed: { face: number | null; child: string }[] =
    mode === 'individual'
      ? selectedChild
        ? [{ face: selectedFace, child: selectedChild }]
        : []
      : [...revealed].flatMap((f) => (assign[f] ? [{ face: f, child: assign[f] }] : []))
  const exposedIds = exposed.map((e) => e.child)
  const exposedNames = exposedIds.map((id) => labels.get(id) ?? '').filter(Boolean)

  // 세션이 끝난 응답(409/410)은 어느 호출이든 끝 화면으로
  const fail = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.ended) endOnce(err.returnUrl)
    else setError(err instanceof ApiError ? err.message : fallback)
  }

  const submit = async () => {
    if (!previewBlob || !mode) return
    setBusy(true)
    busyRef.current = true
    let sent = false
    setError('')
    try {
      const res = await api.complete(token, previewBlob, mode, exposedIds)
      sent = true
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
      busyRef.current = false
      if (expiredRef.current && !sent) endOnce(null)
    }
  }

  const cancel = async () => {
    if (!window.confirm(`그만두면 사진은 ${session.partner_name}에 올라가지 않아요. 그만둘까요?`)) return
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
              나가기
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
                      <b><PeopleIcon />단체 사진</b>
                      <span className="row"><em>공유</em>우리 반</span>
                      <span className="row"><em>공개</em>동의한 아이</span>
                    </button>
                    <button
                      type="button"
                      className={`mode-card ${mode === 'individual' ? 'on' : ''}`}
                      onClick={() => setMode('individual')}
                    >
                      <b><PersonIcon />개별 사진</b>
                      <span className="row"><em>공유</em>해당 아이의 가족</span>
                      <span className="row"><em>공개</em>선택한 아이</span>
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
                  <span className="hint">JPG · PNG</span>
                  <span className="pick" aria-hidden="true">사진 고르기</span>
                  <input type="file" accept="image/jpeg,image/png" aria-label="사진 고르기" onChange={pickFile} />
                </label>
              )}
            </div>
          )}

          <div className="work" hidden={!editorVisible && step !== 'confirm'}>
            <div className="stage">
              {editorVisible && (
                <div className="stage-head">
                  <GuardLine />
                </div>
              )}
              <EditorView
                editorRef={editorRef}
                hidden={!editorVisible}
                loading={step === 'loading'}
                readOnly={step !== 'review'}
                onFaceClick={onFaceClick}
                onChange={onEditorChange}
                onError={(m) => setError(m)}
                onToolExit={() => setTool('select')}
                onZoom={setZoom}
              />
              {step === 'review' && (
                <div className="tools">
                  <button type="button" className={`btn ${tool === 'mask' ? 'on' : ''}`} onClick={() => toggleTool('mask')}>
                    <MaskIcon />
                    명찰·배경 직접 가리기
                  </button>
                  <button type="button" className={`btn ${tool === 'face' ? 'on' : ''}`} onClick={() => toggleTool('face')}>
                    <FaceIcon />
                    놓친 얼굴 표시하기
                  </button>
                  <div className="zoom" role="group" aria-label="확대·축소">
                    <button type="button" aria-label="작게 보기" onClick={() => zoomBy(-0.5)}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="M5 12h14" />
                      </svg>
                    </button>
                    <button type="button" className="pct" aria-label="원래 크기로" onClick={() => zoomBy(-10)}>
                      {Math.round(zoom * 100)}%
                    </button>
                    <button type="button" aria-label="크게 보기" onClick={() => zoomBy(0.5)}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="M12 5v14M5 12h14" />
                      </svg>
                    </button>
                  </div>
                  {tool !== 'select' && (
                    <span className="hint">
                      {tool === 'mask' ? '명찰이나 가리고 싶은 배경을 드래그해 주세요.' : '놓친 얼굴을 드래그해 표시해 주세요.'}
                    </span>
                  )}
                </div>
              )}
              {step === 'confirm' && (
                <div className="stage-head">
                  <div>
                    <h2>올리기 전 확인</h2>
                  </div>
                </div>
              )}
              {step === 'confirm' && previewUrl && <img className="preview" src={previewUrl} alt="올라갈 사진 미리보기" />}
            </div>

            <aside className="side">
              {step === 'review' && loaded && (
                <>
                  <div className="check-grid">
                    <div className="check-box auto">
                      <b><BotIcon />자동</b>
                      <ul>
                        <li>얼굴 {faces.length}개 가림</li>
                        <li>위치·촬영 정보 삭제</li>
                      </ul>
                    </div>
                    <div className="check-box teacher">
                      <b><PersonIcon />선생님</b>
                      <ul>
                        <li>자동으로 못 찾은 얼굴</li>
                        <li>명찰·배경</li>
                      </ul>
                    </div>
                  </div>
                  <div className="card">
                    <h3>얼굴 목록</h3>
                    {faces.length === 0 && <p className="hint">찾은 얼굴이 없어요. 놓친 얼굴은 사진 위에 직접 표시해 주세요.</p>}
                    <div className="frows">
                      {faces.map((f, i) => (
                        <Fragment key={f.id}>
                        <div
                          id={`face-row-${f.id}`}
                          className={`frow face ${highlight === f.id ? 'hl' : ''}`}
                          onMouseEnter={() => setHoverFace(f.id)}
                          onMouseLeave={() => setHoverFace(null)}
                        >
                          <button type="button" className="face-pick" aria-pressed={highlight === f.id} onClick={() => onFaceClick(f.id)}>
                            {thumbs.get(f.id) ? <img src={thumbs.get(f.id)!} alt="" /> : <span />}
                            <span className="face-name">
                              얼굴 {i + 1}
                              <span className={`chip ${f.source === 'manual' ? 'warn' : 'ok'}`}>{f.source === 'manual' ? '선생님' : '자동'}</span>
                            </span>
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`${i + 1}번은 얼굴이 아님 · 지우기`}
                            onClick={() => editorRef.current?.removeFace(f.id)}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                        {highlight === f.id && (
                          <div className="face-detail">
                            <div className="fd-row">
                              <span>효과</span>
                              <button type="button" className="btn sm ghost" onClick={() => setEffect(f.id, DEFAULT_EFFECT)}>
                                기본값
                              </button>
                            </div>
                            <div className="seg" role="radiogroup" aria-label="가리는 방식">
                              {EFFECTS.map(([kind, label]) => (
                                <button
                                  key={kind}
                                  type="button"
                                  role="radio"
                                  aria-checked={detailEffect.kind === kind}
                                  className={detailEffect.kind === kind ? 'on' : ''}
                                  onClick={() => setEffect(f.id, { ...detailEffect, kind })}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                            {detailEffect.kind === 'color' ? (
                              <div className="fd-color">
                                <span className="fd-hex">{detailColor}</span>
                                <div className="swatches">
                                  {SWATCHES.map(([c, name]) => (
                                    <button
                                      key={c}
                                      type="button"
                                      className={`sw ${name} ${detailColor === c ? 'on' : ''}`}
                                      aria-label={name === 'black' ? '검정' : name === 'white' ? '흰색' : '회색'}
                                      aria-pressed={detailColor === c}
                                      onClick={() => setEffect(f.id, { ...detailEffect, color: c })}
                                    />
                                  ))}
                                  <label className={`sw custom ${SWATCHES.every(([c]) => c !== detailColor) ? 'on' : ''}`}>
                                    <input
                                      type="color"
                                      value={detailColor}
                                      aria-label="다른 색 고르기"
                                      onChange={(e) => setEffect(f.id, { ...detailEffect, color: e.target.value })}
                                    />
                                  </label>
                                </div>
                              </div>
                            ) : (
                              <details className="fd-adj" open>
                                <summary>세부 조정</summary>
                                <label className="fd-range">
                                  <span>
                                    강도 <b>{detailEffect.level}</b>
                                  </span>
                                  <input
                                    type="range"
                                    className={`lv-${detailEffect.level}`}
                                    min={0}
                                    max={10}
                                    value={detailEffect.level}
                                    onChange={(e) => setEffect(f.id, { ...detailEffect, level: Number(e.target.value) })}
                                  />
                                </label>
                              </details>
                            )}
                          </div>
                        )}
                        </Fragment>
                      ))}
                    </div>
                  </div>
                  <div className="actions">
                    <button type="button" className="btn ghost" onClick={restart}>
                      다른 사진 고르기
                    </button>
                    <button type="button" className="btn primary" onClick={goPick}>
                      보여줄 아이 고르기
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
                          <div
                            key={f.id}
                            id={`face-row-${f.id}`}
                            className={`frow ${highlight === f.id ? 'hl' : ''}`}
                            onFocusCapture={() => setHighlight(f.id)}
                            onPointerDownCapture={() => setHighlight(f.id)}
                          >
                            {thumbs.get(f.id) ? <img className="face-thumb" src={thumbs.get(f.id)!} alt="" /> : <span className="face-thumb" />}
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
                                {child && child.consent !== 'granted' && <span className="hint">가린 채로 둬요</span>}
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
                      올리기 전 확인
                    </button>
                  </div>
                </>
              )}

              {step === 'pick' && mode === 'individual' && (
                <>
                  <div className="card">
                    <h3>사진을 보낼 아이</h3>
                    <p className="hint">
                      얼굴을 누르면 그 아이만 보이고 나머지는 가려요. 같은 얼굴을 다시 누르면 전체가 다시 보여요. 이 사진은 선택한
                      아이의 가족에게만 보내요.
                    </p>
                    <div className="face-buttons">
                      {faces.map((f, i) => (
                        <button
                          type="button"
                          key={f.id}
                          className={`n-btn ${selectedFace === f.id ? 'on' : ''}`}
                          aria-label={`${i + 1}번 얼굴`}
                          aria-pressed={selectedFace === f.id}
                          onClick={() => onFaceClick(f.id)}
                        >
                          {thumbs.get(f.id) && <img src={thumbs.get(f.id)!} alt="" />}
                        </button>
                      ))}
                    </div>
                    {selectedFace !== null && (
                      <label>
                        이 얼굴은 누구인가요?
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
                      올리기 전 확인
                    </button>
                  </div>
                </>
              )}

              {step === 'confirm' && (
                <>
                  <div className="card">
                    <h3>보여주는 아이</h3>
                    {exposed.length === 0 ? (
                      <p>모든 얼굴을 가린 채로 보내요.</p>
                    ) : (
                      <ul className="exposed">
                        {exposed.map((e) => (
                          <li key={e.child}>
                            {e.face !== null && thumbs.get(e.face) ? <img src={thumbs.get(e.face)!} alt="" /> : <span className="ph" />}
                            {labels.get(e.child)}
                          </li>
                        ))}
                      </ul>
                    )}
                    <label className="check">
                      <input type="checkbox" checked={fullChecked} onChange={(e) => setFullChecked(e.target.checked)} />
                      사진 전체를 확인했어요
                    </label>
                    {exposedNames.length === 0 && (
                      <label className="check">
                        <input type="checkbox" checked={noneChecked} onChange={(e) => setNoneChecked(e.target.checked)} />
                        아무도 보여 주지 않고 보내는 걸 확인했어요
                      </label>
                    )}
                  </div>
                  <div className="two">
                    <div className="card">
                      <h3><SendIcon />공유되는 정보</h3>
                      <ul>
                        <li>가림 처리가 완료된 사진</li>
                        <li>공유할 아이 목록과 선생님의 확인 기록</li>
                      </ul>
                    </div>
                    <div className="card">
                      <h3><LockIcon />안전하게 지켜지는 정보</h3>
                      <ul>
                        <li>원본 사진과 얼굴 위치 정보</li>
                        <li>원본 사진은 사진 지킴이 서버에 저장되지 않아요.</li>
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
                      {busy ? '보내는 중…' : `${session.partner_name}${ro(session.partner_name)} 보내기`}
                    </button>
                  </div>
                </>
              )}
            </aside>
          </div>

          {step === 'done' && result && (
            <div className="narrow">
              <Notice kind={result.result === 'delivered' ? 'ok' : 'warn'}>
                <b>{resultText(session.partner_name)[result.result]}</b>
                {result.result === 'delivered' && (
                  <>
                    <br />
                    {exposedNames.length > 0 ? `보여주는 아이: ${exposedNames.join(', ')}` : '모든 얼굴을 가린 채로 보냈어요.'}
                    <br />
                    {backIn}초 뒤 {session.partner_name}{ro(session.partner_name)} 돌아가요.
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

function ConsentChip({ child }: { child: SessionChild }) {
  const { cls, text } = consentLabel(child.consent)
  return <span className={`chip ${cls}`}>{text}</span>
}

function PersonIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="7" r="4.5" />
      <path d="M3 21a9 9 0 0 1 18 0z" />
    </svg>
  )
}

function PeopleIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="8.5" cy="7.5" r="4" />
      <circle cx="16.5" cy="7.5" r="4" />
      <path d="M0.5 21a8 8 0 0 1 16 0z" />
      <path d="M7.5 21a8 8 0 0 1 16 0z" />
    </svg>
  )
}

function MaskIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" strokeDasharray="3.6 2.6" />
      <path d="M8 8h8v8H8z" fill="currentColor" stroke="none" opacity=".35" />
    </svg>
  )
}

function FaceIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8V5.5A2.5 2.5 0 0 1 5.5 3H8M16 3h2.5A2.5 2.5 0 0 1 21 5.5V8M21 16v2.5a2.5 2.5 0 0 1-2.5 2.5H16M8 21H5.5A2.5 2.5 0 0 1 3 18.5V16" />
      <path d="M8.5 14.5s1.3 1.5 3.5 1.5 3.5-1.5 3.5-1.5" />
      <path d="M9 9.5h.01M15 9.5h.01" strokeWidth="2.6" />
    </svg>
  )
}

function GuardLine() {
  return (
    <p className="guard">
      <span className="on">사진 지킴이 작동중</span>
      원본 사진은 서버로 전송되지 않아요
    </p>
  )
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 14.5v3A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5v-3" />
      <path d="M12 4v10.5M7.5 8.5 12 4l4.5 4.5" />
    </svg>
  )
}
function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  )
}
function BotIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden="true">
      <path d="M11 3a1 1 0 1 1 2 0v2h3a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4h3V3zM7.5 12a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0zm6 0a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0zM9 16.5a.8.8 0 0 0 0 1.6h6a.8.8 0 0 0 0-1.6z" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M10 11v6M14 11v6" />
    </svg>
  )
}
