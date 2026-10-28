// 이름 끝 글자의 받침으로 '로/으로'를 고른다. 끝에 붙은 괄호 묶음은 보충 설명이라 통째로 건너뛰고(국립국어원 표기 원칙: "국립국어원(원장 ○○○)은"),
// 남은 기호도 건너뛴 뒤 마지막 글자를 본다. 한글이 아니거나 받침이 없거나 ㄹ 받침이면 '로'
export function ro(name = '') {
  const core = name.replace(/(\s*[([（［][^)\]）］]*[)\]）］])+\s*$/, '').replace(/[^가-힣]+$/, '')
  const code = core.slice(-1).charCodeAt(0) - 0xac00
  const jong = code >= 0 && code < 11172 ? code % 28 : 0
  return jong === 0 || jong === 8 ? '로' : '으로'
}
