import { useEffect, useRef, type RefObject } from 'react'
import '../editor'
import type { Mask, PhotoGuardEditor } from '../editor'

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
  onFaceClick?: (id: number) => void
  onChange?: (detail: { revealed: number[]; masks: readonly Mask[] }) => void
  onError?: (message: string) => void
}

// 편집기 웹 컴포넌트를 React에서 감싼다. 메서드 호출은 ref로, 이벤트는 여기서 구독한다
export function EditorView({ editorRef, hidden, loading, onFaceClick, onChange, onError }: Props) {
  // 최신 콜백을 ref에 보관해 리스너를 한 번만 등록한다
  const handlers = useRef({ onFaceClick, onChange, onError })
  useEffect(() => {
    handlers.current = { onFaceClick, onChange, onError }
  })

  useEffect(() => {
    const el = editorRef.current
    if (!el) return
    const face = (e: Event) => handlers.current.onFaceClick?.((e as CustomEvent<{ id: number }>).detail.id)
    const change = (e: Event) =>
      handlers.current.onChange?.((e as CustomEvent<{ revealed: number[]; masks: readonly Mask[] }>).detail)
    const error = (e: Event) => handlers.current.onError?.((e as CustomEvent<{ message: string }>).detail.message)
    el.addEventListener('face-click', face)
    el.addEventListener('change', change)
    el.addEventListener('error', error)
    return () => {
      el.removeEventListener('face-click', face)
      el.removeEventListener('change', change)
      el.removeEventListener('error', error)
    }
  }, [editorRef])

  return (
    <div className="photo-wrap" hidden={hidden}>
      <photo-guard-editor ref={editorRef} />
      {loading && (
        <div className="photo-overlay" role="status">
          <div className="spinner" aria-hidden="true" />
          얼굴을 찾고 있어요
        </div>
      )}
    </div>
  )
}
