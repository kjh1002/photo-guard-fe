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
  it('괄호 등 뒤 기호는 건너뛴다', () => {
    expect(ro('가상 알림장(데모)')).toBe('로')
    expect(ro('도담도담 (운영)')).toBe('으로')
  })
  it('한글이 아니면 로', () => {
    expect(ro('Kidsnote')).toBe('로')
    expect(ro('')).toBe('로')
  })
})
