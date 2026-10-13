import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision'
import { nms, tileGrid, tileLevels, unflipBox, type Box, type Scored } from './geometry.ts'

// ── 탐지 강도 조절 ──────────────────────────────────────────────────────────────────────
// 수치 근거는 README '성능' 절 (scripts/eval-faces.mjs 로 측정)
/** 탐지 점수 하한. 0.6→0.55 로 16–31px 얼굴 +1. 0.5 이하는 재현율은 그대로고 49–54% 오탐(옷·배경)만 는다 */
const MIN_CONFIDENCE = 0.55
/** 가장 촘촘한 타일의 한 변(px) 목표. 128px 입력 모델이라 얼굴이 타일의 ≈12% 는 돼야 잡힌다.
 *  MAX_TILES 때문에 1536px 이상에선 5×5(≈384px 타일)로 묶이고, 768px 축소본에서 4×4 가 되어 28px 얼굴을 잡는다.
 *  100 으로 내리면 <16px 얼굴도 잡지만 62–66% 오탐이 3개 늘어 보류 */
const TILE_SIDE = 200
/** 타일 피라미드 총 타일 수 상한. 타일당 ≈20ms(CPU). 60 으로 올리면 1536px 에서 6×6 이 되어 56–67% 오탐이 늘었다 */
const MAX_TILES = 40
/** 이웃 타일과 겹치는 비율. 경계에 걸친 얼굴이 적어도 한 타일엔 온전히 들어가게 */
const TILE_OVERLAP = 0.25
/** 좌우반전 패스: 전체 이미지 + 가장 성긴 타일 단계에만 적용 (비용 ≈ +15%). 한쪽으로 돌린 얼굴 보완용 —
 *  샘플 3장에서는 득실 없음(시간만 +130ms). 비용이 아까우면 false */
const FLIP_PASS = true
/** NMS IoU 문턱 (포함 50%·중심 근접 조건은 geometry.nms 안에 고정) */
const NMS_IOU = 0.4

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
      minDetectionConfidence: MIN_CONFIDENCE,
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
 * 전체 이미지 + 타일 피라미드(tileLevels: 한 변 ≈TILE_SIDE 격자와 그 절반·1/4… 격자) + 좌우반전(전체·가장 성긴 단계)에서
 * 탐지하고 NMS로 합친다. BlazeFace short-range는 128px 입력이라 단체사진 뒷줄의 작은 얼굴은 타일로 키워야 잡힌다.
 */
export async function detectFaces(img: HTMLCanvasElement): Promise<Scored[]> {
  const W = img.width, H = img.height
  const levels = tileLevels(W, H, TILE_SIDE, MAX_TILES)
  const full: Box = { x: 0, y: 0, w: W, h: H }
  const regions: { r: Box; flip: boolean }[] = [{ r: full, flip: false }]
  for (const n of levels) regions.push(...tileGrid(W, H, n, TILE_OVERLAP).map((r) => ({ r, flip: false })))
  if (FLIP_PASS) {
    regions.push({ r: full, flip: true })
    const coarsest = levels.at(-1)
    if (coarsest) regions.push(...tileGrid(W, H, coarsest, TILE_OVERLAP).map((r) => ({ r, flip: true })))
  }

  const tile = document.createElement('canvas')
  const out: Scored[] = []
  for (const { r, flip } of regions) {
    await new Promise((r) => setTimeout(r)) // 메인 스레드 탐지 중에도 화면이 멈추지 않게 양보
    let src: HTMLCanvasElement = img
    if (flip || r.w !== W || r.h !== H) {
      tile.width = r.w; tile.height = r.h
      const g = tile.getContext('2d')!
      if (flip) g.setTransform(-1, 0, 0, 1, r.w, 0)
      g.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h)
      src = tile
    }
    for (const d of (await detectWithFallback(src)).detections) {
      const bb = d.boundingBox
      if (!bb) continue
      let box: Box = { x: bb.originX, y: bb.originY, w: bb.width, h: bb.height }
      if (flip) box = unflipBox(box, r.w)
      out.push({ box: { ...box, x: box.x + r.x, y: box.y + r.y }, score: d.categories[0]?.score ?? 0 })
    }
  }
  return nms(out, NMS_IOU)
}
