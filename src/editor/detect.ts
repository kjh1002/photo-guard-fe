import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision'
import { nms, tileGrid, type Box, type Scored } from './geometry.ts'

// 모든 자산은 자체 오리진에서 로드한다 (public/models, public/mediapipe — postinstall이 복사)
const BASE = import.meta.env.BASE_URL
const MODEL = `${BASE}models/blaze_face_short_range.tflite`
const WASM = `${BASE}mediapipe/wasm`

type Delegate = 'GPU' | 'CPU'
let detectorP: Promise<FaceDetector> | undefined
let delegate: Delegate = 'GPU'

// TODO: 무거운 탐지는 Web Worker로 옮긴다(기획서 2.3). 지금은 메인 스레드에서 실행.
function getDetector(): Promise<FaceDetector> {
  detectorP ??= (async () => {
    const fileset = await FilesetResolver.forVisionTasks(WASM)
    return FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.6, // 0.5면 손·옷 오탐이 늘어 0.6
    })
  })()
  detectorP.catch(() => { detectorP = undefined }) // 실패 시 다음 호출에서 재시도
  return detectorP
}

// GPU 실패는 생성 때가 아니라 첫 detect()의 그래프 시작에서 나는 경우가 많다(WebGL2 없음 등).
// 그때 CPU로 다시 만들어 한 번 더 시도한다.
async function detectWithFallback(src: HTMLCanvasElement) {
  try {
    return (await getDetector()).detect(src)
  } catch (e) {
    if (delegate === 'CPU') throw e
    delegate = 'CPU'
    detectorP = undefined
    return (await getDetector()).detect(src)
  }
}

/**
 * 전체 이미지 + 겹치는 타일(2×2 … n×n, 타일 한 변이 ≈400px 이 되도록, 최대 4×4)에서 탐지하고 NMS로 합친다.
 * BlazeFace short-range는 128px 입력이라 단체사진 뒷줄의 작은 얼굴은 타일로 키워야 잡힌다
 * (샘플 단체사진 1536px: 2×2만 → 5/7, 2×2+3×3 → 6/7, 2×2+3×3+4×4 → 7/7).
 */
export async function detectFaces(img: HTMLCanvasElement): Promise<Scored[]> {
  const W = img.width, H = img.height
  const nMax = Math.min(4, Math.max(2, Math.round(Math.max(W, H) / 400)))
  const regions: Box[] = [{ x: 0, y: 0, w: W, h: H }]
  for (let n = 2; n <= nMax; n++) regions.push(...tileGrid(W, H, n))

  const tile = document.createElement('canvas')
  const out: Scored[] = []
  for (const r of regions) {
    await new Promise((r) => setTimeout(r)) // 메인 스레드 탐지 중에도 화면이 멈추지 않게 양보
    let src: HTMLCanvasElement = img
    if (r.w !== W || r.h !== H) {
      tile.width = r.w; tile.height = r.h
      tile.getContext('2d')!.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h)
      src = tile
    }
    for (const d of (await detectWithFallback(src)).detections) {
      const bb = d.boundingBox
      if (!bb) continue
      out.push({ box: { x: bb.originX + r.x, y: bb.originY + r.y, w: bb.width, h: bb.height }, score: d.categories[0]?.score ?? 0 })
    }
  }
  return nms(out, 0.4)
}
