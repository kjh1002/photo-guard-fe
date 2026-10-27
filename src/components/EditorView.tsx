import { useEffect, useRef, type RefObject } from 'react'
import '../editor'
import type { ChangeDetail, PhotoGuardEditor } from '../editor'

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'photo-guard-editor': DetailedHTMLProps<HTMLAttributes<PhotoGuardEditor>, PhotoGuardEditor>
    }
  }
}

interface Props {
  editorRef: RefObject<PhotoGuardEditor | null>
  hidden?: boolean
  loading?: boolean
  readOnly?: boolean
  onFaceClick?: (id: number) => void
  onChange?: (detail: ChangeDetail) => void
  onError?: (message: string) => void
  onToolExit?: () => void
  onZoom?: (zoom: number) => void
}

// 편집기 웹 컴포넌트를 React에서 감싼다. 메서드 호출은 ref로, 이벤트는 여기서 구독한다
export function EditorView({ editorRef, hidden, loading, readOnly, onFaceClick, onChange, onError, onToolExit, onZoom }: Props) {
  // 최신 콜백을 ref에 보관해 리스너를 한 번만 등록한다
  const handlers = useRef({ onFaceClick, onChange, onError, onToolExit, onZoom })
  useEffect(() => {
    handlers.current = { onFaceClick, onChange, onError, onToolExit, onZoom }
  })

  useEffect(() => {
    editorRef.current?.toggleAttribute('readonly', !!readOnly)
  }, [editorRef, readOnly])

  useEffect(() => {
    const el = editorRef.current
    if (!el) return
    const face = (e: Event) => handlers.current.onFaceClick?.((e as CustomEvent<{ id: number }>).detail.id)
    const change = (e: Event) =>
      handlers.current.onChange?.((e as CustomEvent<ChangeDetail>).detail)
    const error = (e: Event) => handlers.current.onError?.((e as CustomEvent<{ message: string }>).detail.message)
    const toolExit = () => handlers.current.onToolExit?.()
    const zoom = (e: Event) => handlers.current.onZoom?.((e as CustomEvent<{ zoom: number }>).detail.zoom)
    el.addEventListener('face-click', face)
    el.addEventListener('change', change)
    el.addEventListener('error', error)
    el.addEventListener('tool-exit', toolExit)
    el.addEventListener('zoom', zoom)
    return () => {
      el.removeEventListener('face-click', face)
      el.removeEventListener('change', change)
      el.removeEventListener('error', error)
      el.removeEventListener('tool-exit', toolExit)
      el.removeEventListener('zoom', zoom)
    }
  }, [editorRef])

  return (
    <div className="photo-wrap" hidden={hidden}>
      <photo-guard-editor ref={editorRef} />
      {loading && (
        <div className="photo-overlay" role="status">
          <div className="spinner" aria-hidden="true" />
          잠시만 기다려 주세요
        </div>
      )}
    </div>
  )
}
