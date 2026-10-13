import { expect, test } from 'vitest'
import { childLabels } from './childLabel'

test('동명이인만 순서로 구분하고 id는 쓰지 않는다', () => {
  const m = childLabels([
    { id: 'k-1', name: '하늘' },
    { id: 'k-2', name: '서준' },
    { id: 'k-3', name: '하늘' },
  ])
  expect(m.get('k-1')).toBe('하늘 · 첫 번째')
  expect(m.get('k-2')).toBe('서준')
  expect(m.get('k-3')).toBe('하늘 · 두 번째')
  expect([...m.values()].join()).not.toContain('k-')
})
