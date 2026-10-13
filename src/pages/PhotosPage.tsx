import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, type PhotoItem, type TeacherClass } from '../api/client'
import { Notice } from '../components/Notice'

export function PhotosPage({ cls }: { cls: TeacherClass }) {
  const [photos, setPhotos] = useState<PhotoItem[] | null>(null)
  const [error, setError] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    () =>
      api.listPhotos(cls.class_id).then(setPhotos, (err: unknown) => {
        setError(err instanceof ApiError ? err.message : '사진 목록을 불러오지 못했어요.')
      }),
    [cls.class_id],
  )
  useEffect(() => {
    void load()
  }, [load])

  const remove = async (photoId: string) => {
    setBusy(true)
    setError('')
    try {
      await api.deletePhoto(photoId)
      setConfirmId(null)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '삭제하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <h2>{cls.name} 앨범</h2>
      {error && <Notice kind="bad">{error}</Notice>}
      {photos && photos.length === 0 && <p className="hint">아직 올린 사진이 없어요.</p>}
      <div className="album">
        {photos?.map((p) => (
          <div key={p.photo_id} className={`ph ${p.status === 'blocked' ? 'blocked' : ''}`}>
            <div className="im">
              {p.status === 'active' ? (
                // 큰 사진은 새 탭에서 연다. 같은 오리진이라 로그인 쿠키가 붙고, 응답은 저장 금지(no-store)·내 배포번호가 새겨진 사본이다
                <a href={api.fullUrl(p.photo_id)} target="_blank" rel="noopener noreferrer" title="크게 보기">
                  <img src={api.thumbUrl(p.photo_id)} alt="올린 사진 (누르면 크게 보기)" loading="lazy" />
                </a>
              ) : (
                <div className="ov">잠시 내려감</div>
              )}
            </div>
            <div className="cap">
              <b>{p.status === 'active' ? '올라가 있어요' : '잠시 내려감 · 선생님이 다시 확인 중'}</b>
              <span>
                {p.exposed.length > 0 ? `보여주는 아이: ${p.exposed.map((c) => c.alias).join(', ')}` : '보여주는 아이가 없어요'}
              </span>
              <small>
                {p.scope === 'individual' ? '개별 사진' : p.scope === 'group' ? '단체 사진' : ''}
                {p.scope ? ' · ' : ''}
                {new Date(p.created_at).toLocaleDateString('ko-KR')} 올림
              </small>
            </div>
            <div className="acts">
              {p.status === 'blocked' && (
                <a className="btn sm" href={`#/class/${cls.class_id}/upload?republish=${encodeURIComponent(p.photo_id)}&rev=${p.revision}&scope=${p.scope ?? 'group'}`}>
                  다시 가려서 올리기
                </a>
              )}
              {confirmId === p.photo_id ? (
                <>
                  <span className="hint">정말 삭제할까요? 가족들에게 더는 보이지 않아요.</span>
                  <button type="button" className="btn sm danger" disabled={busy} onClick={() => remove(p.photo_id)}>
                    삭제
                  </button>
                  <button type="button" className="btn sm" disabled={busy} onClick={() => setConfirmId(null)}>
                    취소
                  </button>
                </>
              ) : (
                <button type="button" className="btn sm ghost" onClick={() => setConfirmId(p.photo_id)}>
                  삭제
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
