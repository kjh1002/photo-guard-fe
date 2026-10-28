import { describe, expect, it } from 'vitest'
import { centerInMiddle, centersClose, clipBox, expandBox, iou, mosaicBlockSize, nextFaceId, nms, numberFaces, squareAround, tileGrid, tileLevels, unflipBox } from './geometry.ts'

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

describe('centersClose / nms 중심 근접 병합', () => {
  it('IoU·포함 기준엔 못 미쳐도 중심이 작은 변의 절반 안이면 합친다', () => {
    const a = { box: { x: 0, y: 0, w: 100, h: 100 }, score: 0.9 }
    const b = { box: { x: 35, y: 35, w: 100, h: 100 }, score: 0.8 } // IoU 0.27, 포함 0.42, 중심 거리 49.5 < 50
    const far = { box: { x: 60, y: 60, w: 100, h: 100 }, score: 0.6 } // 중심 거리 85 > 50
    expect(iou(a.box, b.box)).toBeLessThan(0.4)
    expect(centersClose(a.box, b.box)).toBe(true)
    expect(centersClose(a.box, far.box)).toBe(false)
    expect(nms([far, b, a])).toEqual([a, far])
  })
})

describe('squareAround / centerInMiddle (재검증 크롭)', () => {
  it('중심을 유지한 채 긴 변의 scale 배 정사각형, 이미지 밖으로 나가도 자르지 않는다', () => {
    expect(squareAround({ x: 10, y: 20, w: 40, h: 20 })).toEqual({ x: -10, y: -10, w: 80, h: 80 })
    expect(squareAround({ x: 0, y: 0, w: 10, h: 10 }, 3)).toEqual({ x: -10, y: -10, w: 30, h: 30 })
  })
  it('256px 크롭의 가운데 절반(64..192) 안에 중심이 있을 때만 참', () => {
    expect(centerInMiddle({ x: 96, y: 96, w: 64, h: 64 }, 256)).toBe(true)
    expect(centerInMiddle({ x: 150, y: 150, w: 80, h: 80 }, 256)).toBe(true) // 중심 190
    expect(centerInMiddle({ x: 160, y: 96, w: 80, h: 64 }, 256)).toBe(false) // 중심 x 200
    expect(centerInMiddle({ x: 0, y: 0, w: 40, h: 40 }, 256)).toBe(false)
  })
})

describe('tileLevels', () => {
  it('한 변 ≈ tileSide 격자부터 절반씩 성긴 격자까지, 총 타일 수는 상한 이하', () => {
    expect(tileLevels(1536, 1024, 200, 40)).toEqual([5, 3, 2]) // 8→7→6 은 40장 초과
    expect(tileLevels(4096, 3072, 200, 40)).toEqual([5, 3, 2])
    expect(tileLevels(768, 512, 200, 40)).toEqual([4, 2])
    expect(tileLevels(384, 256, 200, 40)).toEqual([2])
    expect(tileLevels(100, 100, 200, 40)).toEqual([2]) // 최소 2×2
    expect(tileLevels(1536, 1024, 200, 60)).toEqual([6, 3, 2])
    expect(tileLevels(1536, 1024, 200, 90)).toEqual([8, 4, 2]) // 84장, 타일 ≈246px
    expect(tileLevels(4096, 3072, 200, 90)).toEqual([8, 4, 2]) // 9 는 81+25+9+4=119 초과, 타일 ≈655px
    expect(tileLevels(768, 512, 200, 90)).toEqual([4, 2])
    for (const [W, side, cap] of [[1536, 200, 40], [4096, 100, 40], [4096, 300, 80]] as const) {
      expect(tileLevels(W, W, side, cap).reduce((s, n) => s + n * n, 0)).toBeLessThanOrEqual(cap)
    }
  })
})

describe('unflipBox', () => {
  it('좌우반전 좌표를 되돌리고, 두 번 적용하면 원래대로', () => {
    expect(unflipBox({ x: 10, y: 5, w: 30, h: 20 }, 100)).toEqual({ x: 60, y: 5, w: 30, h: 20 })
    expect(unflipBox(unflipBox({ x: 10, y: 5, w: 30, h: 20 }, 100), 100)).toEqual({ x: 10, y: 5, w: 30, h: 20 })
  })
})

describe('tileGrid', () => {
  it('타일이 이미지를 정확히 덮고 겹친다', () => {
    const t = tileGrid(1000, 800, 2)
    expect(t).toHaveLength(4)
    expect(t[0]!.x).toBe(0)
    expect(t[3]!.x + t[3]!.w).toBe(1000)
    expect(t[3]!.y + t[3]!.h).toBe(800)
    expect(t[0]!.x + t[0]!.w - t[1]!.x).toBeCloseTo(t[0]!.w * 0.25, -1) // 기본 25% 겹침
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

