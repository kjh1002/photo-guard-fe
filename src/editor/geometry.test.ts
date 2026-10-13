import { describe, expect, it } from 'vitest'
import { clipBox, expandBox, iou, mosaicBlockSize, nextFaceId, nms, numberFaces, tileGrid } from './geometry.ts'

describe('expandBox / clipBox', () => {
  it('25% 확장 후 이미지 범위로 자른다', () => {
    const e = expandBox({ x: 10, y: 10, w: 40, h: 40 })
    expect(e).toEqual({ x: 0, y: 0, w: 60, h: 60 })
    expect(clipBox(expandBox({ x: 0, y: 0, w: 40, h: 40 }), 50, 50)).toEqual({ x: 0, y: 0, w: 50, h: 50 })
    expect(clipBox({ x: -5.5, y: 2.2, w: 10, h: 10 }, 100, 100)).toEqual({ x: 0, y: 2, w: 5, h: 11 })
  })
})

describe('mosaicBlockSize', () => {
  it('최소 12px, 긴 변/6', () => {
    expect(mosaicBlockSize({ x: 0, y: 0, w: 30, h: 30 })).toBe(12)
    expect(mosaicBlockSize({ x: 0, y: 0, w: 120, h: 300 })).toBe(50)
  })
})

describe('nms', () => {
  it('IoU > 0.4 중복은 높은 점수만 남긴다', () => {
    const a = { box: { x: 0, y: 0, w: 100, h: 100 }, score: 0.9 }
    const b = { box: { x: 10, y: 10, w: 100, h: 100 }, score: 0.7 } // a와 많이 겹침
    const c = { box: { x: 300, y: 300, w: 50, h: 50 }, score: 0.6 }
    expect(iou(a.box, b.box)).toBeGreaterThan(0.4)
    expect(nms([b, c, a])).toEqual([a, c])
  })
  it('다른 타일에서 크기만 다르게 잡힌 같은 얼굴(포함 50%+)도 합친다', () => {
    const big = { box: { x: 100, y: 100, w: 100, h: 100 }, score: 0.9 }
    const small = { box: { x: 120, y: 120, w: 50, h: 50 }, score: 0.8 } // IoU 0.25지만 완전히 포함
    expect(iou(big.box, small.box)).toBeLessThan(0.4)
    expect(nms([small, big])).toEqual([big])
  })
})

describe('tileGrid', () => {
  it('타일이 이미지를 정확히 덮고 겹친다', () => {
    const t = tileGrid(1000, 800, 2)
    expect(t).toHaveLength(4)
    expect(t[0]!.x).toBe(0)
    expect(t[3]!.x + t[3]!.w).toBe(1000)
    expect(t[3]!.y + t[3]!.h).toBe(800)
    expect(t[0]!.x + t[0]!.w).toBeGreaterThan(t[1]!.x) // 가로 겹침
    expect(tileGrid(3000, 2000, 3)).toHaveLength(9)
  })
})

describe('numberFaces', () => {
  it('윗줄부터, 줄 안에서는 왼쪽부터 번호를 붙인다', () => {
    const f = (x: number, y: number, h = 50) => ({ box: { x, y, w: h, h }, score: 1 })
    const back = [f(500, 100, 40), f(200, 110, 40)]
    const front = [f(600, 400), f(100, 410), f(350, 390)]
    const ids = numberFaces([...front, ...back]).map((r) => [r.id, r.box.x])
    expect(ids).toEqual([[1, 200], [2, 500], [3, 100], [4, 350], [5, 600]])
  })
})

describe('nextFaceId', () => {
  it('최대 id + 1, 빈 목록은 1, 빈 번호는 재사용하지 않는다', () => {
    expect(nextFaceId([])).toBe(1)
    expect(nextFaceId([{ id: 1 }, { id: 2 }, { id: 3 }])).toBe(4)
    expect(nextFaceId([{ id: 1 }, { id: 4 }])).toBe(5) // 2·3을 지웠어도 5
  })
})

