import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { api, ApiError, type ChildConsent, type PublishResult, type TeacherClass } from '../api/client'
import type { ChangeDetail, Face, LoadResult, Mask, PhotoGuardEditor, Tool } from '../editor'
import { EditorView } from '../components/EditorView'
import { Stepper } from '../components/Stepper'
import { Notice } from '../components/Notice'
import { navigate } from '../components/useHashRoute'
import { consentLabel } from '../components/consentLabel'

type Scope = 'group' | 'individual'
type Step = 'start' | 'loading' | 'review' | 'pick' | 'confirm' | 'done'

const MAX_BYTES = 10 * 1024 * 1024
const ACCEPT = ['image/jpeg', 'image/png']
const STEP_INDEX: Record<Step, number> = { start: 0, loading: 0, review: 1, pick: 2, confirm: 3, done: 3 }

interface Props {
  cls: TeacherClass
  // 재게시: 사진의 구분(단체·개별)은 서버에 정해져 있어 다시 고르지 않는다
  republish?: { photoId: string; revision: number; scope: Scope }
}

export function UploadPage({ cls, republish }: Props) {
  const editorRef = useRef<PhotoGuardEditor | null>(null)
  const [scope, setScope] = useState<Scope | null>(republish?.scope ?? null)
  const [step, setStep] = useState<Step>('start')
  const [loaded, setLoaded] = useState<LoadResult | null>(null)
  // 얼굴·가림 목록은 편집기의 change 이벤트를 따르는 사본 (직접 표시·지우기로 바뀐다)
  const [faces, setFaces] = useState<readonly Face[]>([])
  const [masks, setMasks] = useState<readonly Mask[]>([])
  const [tool, setTool] = useState<Tool>('select')
  const [children, setChildren] = useState<ChildConsent[]>([])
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
  const [result, setResult] = useState<PublishResult | null>(null)

  const loadChildren = useCallback(
    () =>
      api.classConsents(cls.class_id).then(setChildren, (err: unknown) => {
        setError(err instanceof ApiError ? err.message : '아이 목록을 불러오지 못했어요.')
      }),
    [cls.class_id],
  )
  useEffect(() => {
    void loadChildren()
  }, [loadChildren])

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
  const onFaceClick = (id: number) => {
    if (step !== 'pick') return
    if (scope === 'individual') {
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
      if (step === 'pick' && scope === 'individual') setRevealed(ids)
    }
  }

  const goPick = () => {
    setTool('select')
    if (editorRef.current) editorRef.current.zoom = 1
    if (scope === 'individual') setRevealed(selectedFace === null ? allFaceIds() : new Set([selectedFace]))
    setStep('pick')
  }
  // 가리기 확인 단계로 돌아가면 기본 상태(모두 가림)로 본다
  const backToReview = () => {
    if (scope === 'individual') setRevealed(new Set())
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

  const childById = (id: string) => children.find((c) => c.child_id === id)
  const exposedIds: string[] =
    scope === 'individual'
      ? selectedChild
        ? [selectedChild]
        : []
      : [...revealed].map((f) => assign[f]).filter((id): id is string => Boolean(id))
  const exposedNames = exposedIds.map((id) => childById(id)?.alias ?? '').filter(Boolean)

  const submit = async () => {
    if (!editorRef.current) return
    setBusy(true)
    setError('')
    try {
      const blob = await editorRef.current.exportJpeg()
      const res = await api.publish(
        cls.class_id,
        blob,
        { scope: scope ?? 'group', exposedChildIds: exposedIds, expectedRevision: republish?.revision },
        republish?.photoId,
      )
      setResult(res)
      setStep('done')
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONSENT_REQUIRED') {
        setError('가족의 동의 상태가 바뀌었어요. 다시 확인해 주세요.')
        await loadChildren()
        setRevealed(new Set())
        setStep('pick')
      } else {
        setError(err instanceof ApiError ? err.message : '올리지 못했어요. 잠시 후 다시 시도해 주세요.')
      }
    } finally {
      setBusy(false)
    }
  }

  const restart = () => {
    editorRef.current?.reset()
    setLoaded(null)
    setResult(null)
    setError('')
    setStep('start')
    if (republish) navigate(`/class/${cls.class_id}/photos`)
  }

  // 사진은 찾는 중에도 보이게 두고, 그 위에 안내만 띄운다
  const editorVisible = step === 'loading' || step === 'review' || step === 'pick'

  return (
    <section className="upload">
      <Stepper index={STEP_INDEX[step]} done={step === 'done'} />
      {republish && step !== 'done' && (
        <Notice kind="warn">내려간 사진을 다시 가려서 올려요. 처음부터 다시 확인해 주세요.</Notice>
      )}
      {error && <Notice kind="bad">{error}</Notice>}

      {step === 'start' && (
        <div className="narrow">
          {!republish && <h2>어떤 사진인가요?</h2>}
          {!republish && (
          <div className="mode-cards">
            <button
              type="button"
              className={`mode-card ${scope === 'group' ? 'on' : ''}`}
              onClick={() => setScope('group')}
            >
              <b>단체 사진</b>
              <span>반 가족들에게 보내요. 동의한 아이만 보여요</span>
            </button>
            <button
              type="button"
              className={`mode-card ${scope === 'individual' ? 'on' : ''}`}
              onClick={() => setScope('individual')}
            >
              <b>개별 사진</b>
              <span>한 가족에게만 보내요. 그 아이만 보이고 나머지는 모두 가려요</span>
            </button>
          </div>
          )}
          {scope && (
            <label className="drop">
              <b>사진 고르기</b>
              <span className="hint">사진은 선생님 기기 안에서 먼저 가려지고, 확인을 마친 뒤에만 올라가요.</span>
              <input type="file" accept="image/jpeg,image/png" onChange={pickFile} />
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
                    : scope === 'individual'
                      ? '사진을 보낼 아이의 얼굴 번호를 눌러 주세요.'
                      : '얼굴 번호마다 아이 이름을 고르면, 그 아이 가족이 동의했는지 바로 보여요.'}
                </p>
              </div>
              <span className="badge">
                {step === 'review' ? '이 사진은 선생님 기기 밖으로 나가지 않아요' : '고르지 않은 얼굴은 가린 채로 올라가요'}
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
                <p>올라갈 사진 그대로예요. 가려야 할 곳이 보이면 이전 단계로 돌아가 주세요.</p>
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
                    사진에 숨은 위치 정보와 촬영 정보는 올릴 때 지워져요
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
                  {faces.map((f) => (
                    <div key={f.id} className="frow">
                      <span className="n">{f.id}</span>
                      <span className="hint">
                        {f.id}번 · {f.source === 'manual' ? '선생님이 표시함' : '자동으로 찾음'}
                      </span>
                      <button
                        type="button"
                        className="btn sm ghost"
                        aria-label={`${f.id}번은 얼굴이 아님 · 지우기`}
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

          {step === 'pick' && scope === 'group' && (
            <>
              <div className="card">
                <h3>얼굴마다 아이 고르기</h3>
                {faces.length === 0 && <p className="hint">찾은 얼굴이 없어요. 모두 가린 채로 올라가요.</p>}
                <div className="frows">
                  {faces.map((f) => {
                    const childId = assign[f.id] ?? ''
                    const child = childId ? childById(childId) : undefined
                    const on = revealed.has(f.id)
                    return (
                      <div key={f.id} id={`face-row-${f.id}`} className={`frow ${highlight === f.id ? 'hl' : ''}`}>
                        <span className={`n ${on ? 'open' : ''}`}>{f.id}</span>
                        <div>
                          <select
                            aria-label={`${f.id}번 얼굴의 아이`}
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
                                key={c.child_id}
                                value={c.child_id}
                                disabled={Object.entries(assign).some(([fid, cid]) => cid === c.child_id && Number(fid) !== f.id)}
                              >
                                {c.alias}
                              </option>
                            ))}
                          </select>
                          <span className="st">
                            {child ? (
                              <ConsentChip child={child} />
                            ) : (
                              <span className="hint">고르지 않으면 가린 채로 올라가요</span>
                            )}
                            {child && !child.effective && <span className="hint"> · 가린 채로 둬요</span>}
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label="보여주기"
                          className={`toggle ${on ? 'on' : ''}`}
                          disabled={!child?.effective}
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

          {step === 'pick' && scope === 'individual' && (
            <>
              <div className="card">
                <h3>사진을 보낼 아이</h3>
                <p className="hint">
                  얼굴 번호를 누르면 그 아이만 보이고 나머지는 가려요. 같은 번호를 다시 누르면 전체가 다시 보여요. 이 사진은
                  선택한 아이의 가족에게만 보내요.
                </p>
                <div className="face-buttons">
                  {faces.map((f) => (
                    <button
                      type="button"
                      key={f.id}
                      className={`n-btn ${selectedFace === f.id ? 'on' : ''}`}
                      onClick={() => onFaceClick(f.id)}
                    >
                      {f.id}
                    </button>
                  ))}
                </div>
                {selectedFace !== null && (
                  <label>
                    {selectedFace}번 얼굴은 누구인가요?
                    <select value={selectedChild} onChange={(e) => setSelectedChild(e.target.value)}>
                      <option value="">아이 고르기</option>
                      {children.map((c) => (
                        <option key={c.child_id} value={c.child_id}>
                          {c.alias}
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
                {scope === 'individual' && <p className="hint">이 사진은 선택한 아이의 가족에게만 보내요.</p>}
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
                    <li>가린 사진</li>
                    <li>보여주기로 한 아이 이름</li>
                    <li>올린 선생님과 시간</li>
                  </ul>
                </div>
                <div className="card">
                  <h3>남지 않는 것</h3>
                  <ul>
                    <li>원본 사진</li>
                    <li>얼굴 위치</li>
                    <li>얼굴 생김새 정보</li>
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
                  {busy
                    ? '올리는 중…'
                    : scope === 'individual'
                      ? `${exposedNames[0] ?? ''} 가족에게 보내기`
                      : `${cls.name} 앨범에 올리기`}
                </button>
              </div>
            </>
          )}
        </aside>
      </div>

      {step === 'done' && result && (
        <div className="narrow">
          <Notice kind="ok">
            <b>
              {scope === 'individual' ? `${exposedNames[0] ?? ''} 가족에게 보냈어요.` : `${cls.name} 앨범에 올렸어요.`}
            </b>
            <br />
            {exposedNames.length > 0
              ? `보여주는 아이: ${exposedNames.join(', ')} · 나머지 얼굴은 가린 채로 올라갔어요.`
              : '보여주는 아이가 없어요 · 모든 얼굴을 가린 채로 올라갔어요.'}
            <br />
            가족들은 각자 자기 몫의 사진을 받아요.
          </Notice>
          <div className="actions">
            <a className="btn" href={`#/class/${cls.class_id}/photos`}>
              사진 목록 보기
            </a>
            <button type="button" className="btn primary" onClick={restart}>
              사진 하나 더 올리기
            </button>
          </div>
        </div>
      )}
    </section>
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

function ConsentChip({ child }: { child: { effective: boolean; answered: boolean } }) {
  const { cls, text } = consentLabel(child)
  return <span className={`chip ${cls}`}>{text}</span>
}
