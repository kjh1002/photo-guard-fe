import type { Consent } from '../api/client'

// 동의 상태 문구 (기획서 2.1). 값은 세션 응답 그대로 — 제휴사가 관리하는 동의를 우리가 바꾸지 않는다
export function consentLabel(consent: Consent): { cls: string; text: string } {
  if (consent === 'granted') return { cls: 'ok', text: '가족이 동의했어요' }
  if (consent === 'denied') return { cls: 'bad', text: '동의하지 않았어요' }
  return { cls: 'mute', text: '아직 답이 없어요' }
}
