// 이름 끝 글자의 받침으로 '로/으로'를 고른다. 괄호 같은 뒤 기호는 건너뛰고, 한글이 아니거나 받침이 없거나 ㄹ 받침이면 '로'
export function ro(name: string) {
  const code = name.replace(/[^가-힣]+$/, '').slice(-1).charCodeAt(0) - 0xac00
  const jong = code >= 0 && code < 11172 ? code % 28 : 0
  return jong === 0 || jong === 8 ? '로' : '으로'
}
