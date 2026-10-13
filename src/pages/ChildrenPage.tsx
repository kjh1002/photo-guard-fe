import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, type ChildConsent, type GuardianLink, type TeacherClass } from '../api/client'
import { Notice } from '../components/Notice'
import { consentLabel } from '../components/consentLabel'

export function ChildrenPage({ cls }: { cls: TeacherClass }) {
  const [children, setChildren] = useState<ChildConsent[]>([])
  const [links, setLinks] = useState<GuardianLink[]>([])
  const [alias, setAlias] = useState('')
  const [invite, setInvite] = useState<{ alias: string; code: string; expires: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    () =>
      Promise.all([api.classConsents(cls.class_id), api.pendingLinks(cls.class_id)]).then(
        ([c, l]) => {
          setChildren(c)
          setLinks(l)
        },
        (err: unknown) => setError(err instanceof ApiError ? err.message : '불러오지 못했어요.'),
      ),
    [cls.class_id],
  )
  useEffect(() => {
    void load()
  }, [load])

  const run = async (job: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await job()
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '처리하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  const addChild = (e: FormEvent) => {
    e.preventDefault()
    const name = alias.trim()
    if (!name) return
    void run(async () => {
      await api.addChild(cls.class_id, name)
      setAlias('')
    })
  }

  const makeInvite = (c: ChildConsent) =>
    run(async () => {
      const r = await api.createInvite(cls.class_id, c.child_id)
      setInvite({ alias: c.alias, code: r.code, expires: new Date(r.expires_at).toLocaleString('ko-KR') })
    })

  return (
    <section>
      <h2>{cls.name} 아이·동의 현황</h2>
      {error && <Notice kind="bad">{error}</Notice>}

      <div className="card">
        <table>
          <thead>
            <tr>
              <th>아이</th>
              <th>가족 동의</th>
              <th>가족 초대</th>
            </tr>
          </thead>
          <tbody>
            {children.map((c) => (
              <tr key={c.child_id}>
                <td>{c.alias}</td>
                <td>
                  <span className={`chip ${consentLabel(c).cls}`}>{consentLabel(c).text}</span>
                </td>
                <td>
                  <button type="button" className="btn sm" disabled={busy} onClick={() => makeInvite(c)}>
                    초대 코드 만들기
                  </button>
                </td>
              </tr>
            ))}
            {children.length === 0 && (
              <tr>
                <td colSpan={3} className="hint">
                  아직 등록한 아이가 없어요.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {invite && (
          <Notice kind="ok">
            {invite.alias} 가족에게 알려줄 초대 코드: <b className="code">{invite.code}</b> ({invite.expires}까지)
          </Notice>
        )}
      </div>

      <form className="card row" onSubmit={addChild}>
        <label>
          아이 이름(별칭)
          <input value={alias} onChange={(e) => setAlias(e.target.value)} maxLength={32} required />
        </label>
        <button type="submit" className="btn primary" disabled={busy}>
          아이 추가
        </button>
      </form>

      <div className="card">
        <h3>확인을 기다리는 가족</h3>
        {links.length === 0 && <p className="hint">기다리는 가족이 없어요.</p>}
        {links.map((l) => (
          <div key={l.link_id} className="link-row">
            <span>
              <b>{l.guardian_name}</b> → {l.child_alias} 가족
            </span>
            <span className="acts">
              <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => api.decideLink(l.link_id, 'verify'))}>
                맞아요
              </button>
              <button type="button" className="btn sm danger" disabled={busy} onClick={() => run(() => api.decideLink(l.link_id, 'reject'))}>
                아니에요
              </button>
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}
