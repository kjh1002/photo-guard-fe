// 동의 상태 문구 (기획서 2.1: "가족이 동의했어요 / 동의하지 않았어요 / 아직 답이 없어요")
export function consentLabel(c: { effective: boolean; answered: boolean }): { cls: string; text: string } {
  if (c.effective) return { cls: 'ok', text: '가족이 동의했어요' }
  if (c.answered) return { cls: 'bad', text: '동의하지 않았어요' }
  return { cls: 'mute', text: '아직 답이 없어요' }
}

