const STEPS = ['사진 고르기', '가리기 확인', '보여줄 아이 고르기', '알림장으로 보내기']

// 그림 1~4의 4단계 진행 표시. index: 0..3, done: 모두 완료
export function Stepper({ index, done = false }: { index: number; done?: boolean }) {
  return (
    <div className="stepper" aria-label="진행 단계">
      {STEPS.map((label, i) => {
        const state = done || i < index ? 'done' : i === index ? 'on' : ''
        return (
          <span key={label} className="st-wrap">
            {i > 0 && <span className="sep" />}
            <span className={`st ${state}`}>
              <b>{state === 'done' ? '✓' : i + 1}</b>
              {label}
            </span>
          </span>
        )
      })}
    </div>
  )
}
