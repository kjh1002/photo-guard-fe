import { ctx2d } from './canvas.ts'
import type { Box } from './geometry.ts'

const tiny = document.createElement('canvas')

/**
 * src(원본 픽셀)의 box 영역을 block 크기 모자이크로 dst에 그린다.
 * 축소 → 보간 없이 확대하므로 블록당 색 하나만 남는다(되돌릴 수 없음).
 */
export function mosaic(
  dst: CanvasRenderingContext2D, src: CanvasImageSource, box: Box, block: number, oval: boolean,
): void {
  if (box.w < 1 || box.h < 1) return
  const cols = Math.max(1, Math.ceil(box.w / block)), rows = Math.max(1, Math.ceil(box.h / block))
  tiny.width = cols; tiny.height = rows
  const t = ctx2d(tiny)
  t.imageSmoothingEnabled = true; t.imageSmoothingQuality = 'high'
  t.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, cols, rows)

  dst.save()
  clipShape(dst, box, oval)
  dst.imageSmoothingEnabled = false
  dst.drawImage(tiny, 0, 0, cols, rows, box.x, box.y, cols * block, rows * block)
  dst.restore()
}

function clipShape(dst: CanvasRenderingContext2D, box: Box, oval: boolean): void {
  dst.beginPath()
  if (oval) dst.ellipse(box.x + box.w / 2, box.y + box.h / 2, box.w / 2, box.h / 2, 0, 0, Math.PI * 2)
  else dst.rect(box.x, box.y, box.w, box.h)
  dst.clip()
}

/** 캔버스 filter 지원 여부 (Safari 구버전은 없음). 없으면 호출 쪽이 모자이크로 대신한다 */
export function canBlur(dst: CanvasRenderingContext2D): boolean {
  return 'filter' in dst
}

/** box 영역을 타원으로 잘라 가우시안 흐림. 흐림이 가장자리에서 샘플할 여유만큼 주변을 더 그린다 */
export function blur(dst: CanvasRenderingContext2D, src: HTMLCanvasElement, box: Box, radius: number): void {
  if (box.w < 1 || box.h < 1) return
  const m = Math.ceil(radius * 3)
  const sx = Math.max(0, box.x - m), sy = Math.max(0, box.y - m)
  const sw = Math.min(src.width, box.x + box.w + m) - sx, sh = Math.min(src.height, box.y + box.h + m) - sy
  dst.save()
  clipShape(dst, box, true)
  dst.filter = `blur(${radius}px)`
  dst.drawImage(src, sx, sy, sw, sh, sx, sy, sw, sh)
  dst.restore()
}

/** box 영역을 타원으로 잘라 한 색으로 채운다 */
export function fill(dst: CanvasRenderingContext2D, box: Box, color: string): void {
  if (box.w < 1 || box.h < 1) return
  dst.save()
  clipShape(dst, box, true)
  dst.fillStyle = color
  dst.fillRect(box.x, box.y, box.w, box.h)
  dst.restore()
}
