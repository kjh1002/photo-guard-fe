// 로컬 개발용 가짜 세션 (npm run dev 에서 #/dev, #/dev/group, #/dev/individual 로 열 때만 main.tsx 가 끼워 넣는다).
// 백엔드·제휴사 없이 세션 화면 전체(모드 선택 → 사진 → 가리기 → 보여줄 아이 → 확인 → 결과)를 돌려 볼 수 있다.
// 올리기는 서버로 가지 않고 결과 JPEG 을 새 탭으로 연다. 운영 번들에는 들어가지 않는다 (import.meta.env.DEV 조건의 동적 import).
import { api, type Mode, type Session } from './client'

const CHILDREN: Session['children'] = [
  { id: '1', name: '하늘', consent: 'granted' },
  { id: '2', name: '서준', consent: 'unknown' },
  { id: '3', name: '다은', consent: 'denied' },
  { id: '4', name: '민준', consent: 'granted' },
  { id: '5', name: '지우', consent: 'granted' },
  { id: '6', name: '서준', consent: 'denied' }, // 동명이인 표시 확인용
]

export function installMock(modes: Mode[]) {
  const session: Session = {
    session_id: 's_dev', partner_name: '가상 알림장(로컬)', class_name: '해님반', children: CHILDREN, modes,
    expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), state: 'dev',
  }
  api.session = async () => session
  api.complete = async (_token, image, mode, exposed) => {
    window.open(URL.createObjectURL(image), '_blank')
    console.info('[dev] complete', { mode, exposed, bytes: image.size })
    return { session_id: 's_dev', result: 'delivered', return_url: '' } // return_url 이 http(s)가 아니라 복귀 이동은 생략된다
  }
  api.cancel = async () => ({ return_url: '' })
}
