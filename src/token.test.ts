import { expect, test } from 'vitest'
import { parseSessionToken } from './token'

test('#/s/st_… 만 토큰으로 본다', () => {
  expect(parseSessionToken('#/s/st_abcDEF0123456789_-xyz')).toBe('st_abcDEF0123456789_-xyz')
  expect(parseSessionToken('#/s/st_short')).toBeNull()
  expect(parseSessionToken('#/s/pk_live_cp_abcdef01_0123456789abcdef')).toBeNull()
  expect(parseSessionToken('#/classes')).toBeNull()
  expect(parseSessionToken('')).toBeNull()
})
