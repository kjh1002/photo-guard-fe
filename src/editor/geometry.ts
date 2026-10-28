// 순수 기하 함수 — DOM 의존 없음 (Vitest로 검증)

export interface Box { x: number; y: number; w: number; h: number }
/** tile: 탐지한 영역의 긴 변(px), 전체 이미지는 0. verify: 2차 재검증 점수 — 둘 다 측정 하네스용 */
export interface Scored { box: Box; score: number; tile?: number; verify?: number }

/** 박스를 이미지 범위(W×H)로 잘라 정수 좌표로 만든다 */
export function clipBox(b: Box, W: number, H: number): Box {
  const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y))
  const x2 = Math.min(W, Math.ceil(b.x + b.w)), y2 = Math.min(H, Math.ceil(b.y + b.h))
  return { x, y, w: Math.max(0, x2 - x), h: Math.max(0, y2 - y) }
}

/** 얼굴 박스를 각 변 ratio 만큼 넓힌다 (머리카락·귀·턱 포함) */
export function expandBox(b: Box, ratio = 0.25): Box {
  const dx = b.w * ratio, dy = b.h * ratio
  return { x: b.x - dx, y: b.y - dy, w: b.w + 2 * dx, h: b.h + 2 * dy }
}

/** 모자이크 블록 크기(px): max(12, 긴 변/6) → 얼굴 하나가 6×6 블록 이하로 뭉개진다 */
export function mosaicBlockSize(b: Box): number {
  return Math.max(12, Math.round(Math.max(b.w, b.h) / 6))
}

export function iou(a: Box, b: Box): number {
  const iw = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const ih = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (iw <= 0 || ih <= 0) return 0
  const inter = iw * ih
  return inter / (a.w * a.h + b.w * b.h - inter)
}

/** 작은 박스 면적 대비 겹침 비율 — 타일 간 크기가 다른 같은 얼굴을 잡아낸다 */
export function containment(a: Box, b: Box): number {
  const iw = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const ih = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return iw <= 0 || ih <= 0 ? 0 : (iw * ih) / Math.min(a.w * a.h, b.w * b.h)
}

/** 두 박스 중심 거리가 작은 쪽 짧은 변의 ratio 배 안이면 같은 얼굴로 본다 (타일·좌우반전에서 살짝 어긋나게 잡힌 중복) */
export function centersClose(a: Box, b: Box, ratio = 0.5): boolean {
  const dx = a.x + a.w / 2 - (b.x + b.w / 2), dy = a.y + a.h / 2 - (b.y + b.h / 2)
  const side = Math.min(a.w, a.h, b.w, b.h)
  return Math.hypot(dx, dy) < side * ratio
}

/** 박스와 중심이 같고 한 변이 긴 변의 scale 배인 정사각형 (재검증 크롭 영역). 이미지 밖으로 나가도 자르지 않는다 */
export function squareAround(b: Box, scale = 2): Box {
  const side = Math.max(b.w, b.h) * scale
  return { x: b.x + (b.w - side) / 2, y: b.y + (b.h - side) / 2, w: side, h: side }
}

/** 박스 중심이 한 변 side 인 정사각형의 가운데 영역(같은 중심, 한 변 side×ratio) 안에 있는가 */
export function centerInMiddle(b: Box, side: number, ratio = 0.5): boolean {
  const half = (side * ratio) / 2
  return Math.abs(b.x + b.w / 2 - side / 2) < half && Math.abs(b.y + b.h / 2 - side / 2) < half
}

/** 점수 내림차순으로 훑으며 IoU > thr, 한쪽이 다른 쪽에 절반 이상 포함, 또는 중심이 가까운 중복 박스를 버린다 */
export function nms<T extends Scored>(dets: readonly T[], thr = 0.4): T[] {
  const kept: T[] = []
  for (const d of [...dets].sort((a, b) => b.score - a.score)) {
    if (!kept.some((k) => iou(k.box, d.box) > thr || containment(k.box, d.box) > 0.5 || centersClose(k.box, d.box))) kept.push(d)
  }
  return kept
}

/**
 * 타일 피라미드의 격자 수(n×n) 목록, 촘촘한 것부터. 가장 촘촘한 격자는 타일 한 변 ≈ tileSide 가 되게 잡고
 * 그 절반·1/4… 격자를 더해 타일 경계에 걸친 얼굴을 보완한다. 타일 총수가 maxTiles 를 넘으면 가장 촘촘한 격자를 줄인다.
 * 예) tileSide 200·maxTiles 40: 1536px → [5, 3, 2] (38장, 타일 ≈384px) / 4096px → [5, 3, 2] / 768px → [4, 2] / 384px → [2]
 */
export function tileLevels(W: number, H: number, tileSide = 200, maxTiles = 40): number[] {
  let n = Math.max(2, Math.round(Math.max(W, H) / tileSide))
  for (;; n--) {
    const levels: number[] = []
    for (let k = n; k >= 2; k = Math.round(k / 2)) if (levels.at(-1) !== k) levels.push(k)
    if (n === 2 || levels.reduce((s, k) => s + k * k, 0) <= maxTiles) return levels
  }
}

/** 좌우반전된 이미지(너비 W)에서 잡은 박스를 원래 좌표로 되돌린다 */
export function unflipBox(b: Box, W: number): Box {
  return { x: W - b.x - b.w, y: b.y, w: b.w, h: b.h }
}

/** n×n 타일 분할. 이웃 타일과 overlap 비율만큼 겹친다 */
export function tileGrid(W: number, H: number, n: number, overlap = 0.25): Box[] {
  const tw = W / (n - (n - 1) * overlap), th = H / (n - (n - 1) * overlap)
  const sx = tw * (1 - overlap), sy = th * (1 - overlap)
  const tiles: Box[] = []
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    tiles.push(clipBox({ x: c * sx, y: r * sy, w: tw, h: th }, W, H))
  }
  return tiles
}

/** 줄(y 띠) → 왼쪽에서 오른쪽(x) 순으로 1..n 번호를 붙인다 */
export function numberFaces<T extends Scored>(faces: readonly T[]): (T & { id: number })[] {
  const cy = (f: Scored) => f.box.y + f.box.h / 2
  const rows: T[][] = []
  for (const f of [...faces].sort((a, b) => cy(a) - cy(b))) {
    const row = rows[rows.length - 1]
    const ref = row?.[0]
    // ponytail: 띠의 기준은 첫 얼굴. 같은 줄 판정은 세로 중심 차이 < 큰 쪽 높이의 60%
    if (row && ref && cy(f) - cy(ref) < Math.max(f.box.h, ref.box.h) * 0.6) row.push(f)
    else rows.push([f])
  }
  return rows
    .flatMap((r) => r.sort((a, b) => a.box.x - b.box.x))
    .map((f, i) => ({ ...f, id: i + 1 }))
}

/** 직접 표시한 얼굴 박스의 최소 한 변(px) — 이보다 작으면 실수로 찍은 것으로 본다 */
export const MIN_FACE_PX = 12

/** 다음 얼굴 id: 기존 최대 id + 1. 지운 번호는 다시 쓰지 않아 교사가 외운 번호가 바뀌지 않는다 */
export function nextFaceId(faces: readonly { id: number }[]): number {
  return faces.reduce((m, f) => Math.max(m, f.id), 0) + 1
}
