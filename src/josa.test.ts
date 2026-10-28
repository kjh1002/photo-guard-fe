import { describe, expect, it } from 'vitest'
import { ro } from './josa'

describe('ro', () => {
  it('받침이 있으면 으로', () => {
    expect(ro('도담도담')).toBe('으로')
    expect(ro('알림장')).toBe('으로')
  })
  it('받침이 없거나 ㄹ 받침이면 로', () => {
    expect(ro('키즈노트')).toBe('로')
    expect(ro('서울')).toBe('로')
  })
  it('끝의 괄호 묶음은 통째로 건너뛰고 괄호 앞 글자를 본다', () => {
    expect(ro('가상 알림장(데모)')).toBe('으로')
    expect(ro('도담도담 (운영)')).toBe('으로')
    expect(ro('키즈노트(테스트)')).toBe('로')
    expect(ro('서울(본점)')).toBe('로')
    expect(ro('학급앱(데모)(v2)')).toBe('으로')
    expect(ro('알림장!')).toBe('으로')
  })
  it('한글이 아니면 로', () => {
    expect(ro('Kidsnote')).toBe('로')
    expect(ro('')).toBe('로')
    expect(ro(undefined)).toBe('로')
  })
})
