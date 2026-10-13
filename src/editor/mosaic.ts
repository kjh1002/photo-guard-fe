import type { Box } from './geometry.ts'

const tiny = document.createElement('canvas')

/**
 * src(원본 픽셀)의 box 영역을 block 크기 모자이크로 dst에 그린다.
 * 축소 → 보간 없이 확대하므로 블록당 색 하나만 남는다(되돌릴 수 없음).
 */
export function mosaic(
  dst: CanvasRenderingContext2D, src: CanvasImageSource, box: Box, block: number, rounded: boolean,
): void {
  if (box.w < 1 || box.h < 1) return
  const cols = Math.max(1, Math.ceil(box.w / block)), rows = Math.max(1, Math.ceil(box.h / block))
  tiny.width = cols; tiny.height = rows
  const t = tiny.getContext('2d')!
  t.imageSmoothingEnabled = true; t.imageSmoothingQuality = 'high'
  t.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, cols, rows)

  dst.save()
  dst.beginPath()
  if (rounded) dst.roundRect(box.x, box.y, box.w, box.h, Math.min(box.w, box.h) * 0.4)
  else dst.rect(box.x, box.y, box.w, box.h)
  dst.clip()
  dst.imageSmoothingEnabled = false
  dst.drawImage(tiny, 0, 0, cols, rows, box.x, box.y, cols * block, rows * block)
  dst.restore()
}
