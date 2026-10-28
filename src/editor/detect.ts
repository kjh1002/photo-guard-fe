import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision'
import { ctx2d } from './canvas.ts'
import { centerInMiddle, nms, squareAround, tileGrid, tileLevels, unflipBox, type Box, type Scored } from './geometry.ts'

// ── 1차 탐지 강도 조절 ───────────────────────────────────────────────────────────────────
// 수치 근거는 README '성능' 절 (scripts/eval-faces.mjs 로 측정)
/** 1차 탐지 모델 (public/models). full-range sparse(뒤 카메라 거리용, 677KB)가 short-range(셀피용)보다 작은 얼굴을 잘 잡는다:
 *  생성 사진 13장×3배율 라벨 219개에서 정탐 198 → 208(90.4 → 95.0%), 32px 미만 26/45 → 38/45, 시간 ≈1.7배 */
const MODEL_FILE = 'blaze_face_full_range_sparse.tflite'
/** 1차 탐지 점수 하한. 정탐 점수(57–95%)와 오탐 점수(55–87%)가 겹쳐 문턱으로는 못 가르므로 넉넉히 받고 아래 재검증으로 거른다 */
const MIN_CONFIDENCE = 0.55
/** 가장 촘촘한 타일의 한 변(px) 목표. MAX_TILES 때문에 1536px 이상에선 5×5 로 묶여 타일이 1536px 에서 ≈384px, 4096px 에서 ≈1024px 이고,
 *  768px 축소본에서 4×4, 384px 에서 2×2 가 된다 */
const TILE_SIDE = 200
/** 타일 피라미드 총 타일 수 상한. CPU 기준 4096px 사진이 40장 3.1초, 20장(4×4) 2.7초. 90(8×8)은 1536px 에서 시간 2배·재현율 그대로(short-range 에선 오탐 +3).
 *  20 도 이 샘플에선 48/48 이지만 큰 사진의 작은 얼굴 여유를 위해 40 유지 */
const MAX_TILES = 40
/** 이웃 타일과 겹치는 비율. 경계에 걸친 얼굴이 적어도 한 타일엔 온전히 들어가게 */
const TILE_OVERLAP = 0.25
/** 좌우반전 패스: 전체 이미지 + 가장 성긴 타일 단계에 한 번 더 탐지. 한쪽으로 돌린 얼굴 보완용이지만 어느 측정에서도 득실이 없었고
 *  4096px 에서 +1.0초(1536px +0.1초)라 끈다 */
const FLIP_PASS = false
/** NMS IoU 문턱 (포함 50%·중심 근접 조건은 geometry.nms 안에 고정) */
const NMS_IOU = 0.4

// ── 2차 재검증: 1차 후보를 하나씩 주변째 잘라 키워서 다른 모델로 한 번 더 본다 ─────────────────────────
// 1차 오탐은 손(절반)·그림 속 얼굴·옷무늬·배경 물건이고 점수 55–87% 로 정탐과 겹쳐 문턱으로 자르면 작은 얼굴부터 잃는다.
// 후보를 2배 정사각형으로 잘라 256px 로 키우면 셀피용 short-range 가 오탐에는 68% 이하를 주고 정탐 대부분에 70% 이상을 줘 갈라진다
// (219개 세트: 오탐 18 → 0, 정탐 208 → 193 — 잃는 건 돌아선 옆얼굴 일부와 0.25배의 20px 안팎 얼굴, 원본 배율은 72 → 71).
// 1차 점수가 높으면 건너뛰는 지름길은 두지 않는다: 그림 속 얼굴 18px 가 실행에 따라 75~86% 를 받아 0.8 지름길로 새어 나왔다.
/** 재검증 모델: short-range(230KB). 크롭당 ≈13ms(CPU, 1536px 사진) */
const VERIFY_MODEL_FILE = 'blaze_face_short_range.tflite'
/** 재검증 통과 점수. 오탐의 최고 재검증 점수가 68%(포스터 속 얼굴 그림)라 여유가 2%p 뿐이다.
 *  0.65 면 정탐 +5(모두 32px 미만)에 그 그림이 오탐으로 남고, 0.6 이면 204/오탐 3, 0.5 면 208/오탐 8 */
const VERIFY_MIN = 0.7
/** 크롭 한 변 = 후보 긴 변 × 이 배율 (얼굴 주변 맥락 포함) */
const VERIFY_CROP_SCALE = 2
/** 크롭을 키울 캔버스 한 변(px). short-range 입력 128px 의 2배 */
const VERIFY_CROP_PX = 256
/** 크롭 가운데 이 비율 영역에 중심이 있는 탐지만 그 후보의 얼굴로 인정 (옆 사람 얼굴로 통과하지 않게) */
const VERIFY_CENTER = 0.5

// 모든 자산은 자체 오리진에서 로드한다 (public/models, public/mediapipe — postinstall이 복사)
const BASE = import.meta.env.BASE_URL
const WASM = `${BASE}mediapipe/wasm`

type Delegate = 'GPU' | 'CPU'
let detectorP: Promise<FaceDetector> | undefined
let verifierP: Promise<FaceDetector> | undefined
let delegate: Delegate = 'GPU'

async function createDetector(file: string, dlg: Delegate, minScore: number): Promise<FaceDetector> {
  const fileset = await FilesetResolver.forVisionTasks(WASM)
  return FaceDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: `${BASE}models/${file}`, delegate: dlg },
    runningMode: 'IMAGE',
    minDetectionConfidence: minScore,
  })
}

// TODO: 무거운 탐지는 Web Worker로 옮긴다(기획서 2.3). 지금은 메인 스레드에서 실행.
function getDetector(): Promise<FaceDetector> {
  detectorP ??= createDetector(MODEL_FILE, delegate, MIN_CONFIDENCE)
  detectorP.catch(() => { detectorP = undefined }) // 실패 시 다음 호출에서 재시도
  return detectorP
}

/** 재검증기는 256px 크롭만 보므로 CPU 로 충분하고, GPU 위임이 안 되는 PC 에서도 같은 점수를 낸다 */
function getVerifier(): Promise<FaceDetector> {
  verifierP ??= createDetector(VERIFY_MODEL_FILE, 'CPU', VERIFY_MIN)
  verifierP.catch(() => { verifierP = undefined })
  return verifierP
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

/** 후보 주변을 VERIFY_CROP_SCALE 배 정사각형으로 잘라 crop 캔버스에 키운 뒤, 재검증 모델이 크롭 가운데서 본 얼굴의 최고 점수 (없으면 0).
 *  이미지 밖으로 나간 부분은 회색으로 남는다 */
async function verifyScore(img: HTMLCanvasElement, box: Box, crop: HTMLCanvasElement): Promise<number> {
  const sq = squareAround(box, VERIFY_CROP_SCALE)
  const g = ctx2d(crop)
  g.fillStyle = '#808080'
  g.fillRect(0, 0, VERIFY_CROP_PX, VERIFY_CROP_PX)
  g.drawImage(img, sq.x, sq.y, sq.w, sq.h, 0, 0, VERIFY_CROP_PX, VERIFY_CROP_PX)
  let best = 0
  for (const d of (await getVerifier()).detect(crop).detections) {
    const bb = d.boundingBox
    if (!bb) continue
    const b: Box = { x: bb.originX, y: bb.originY, w: bb.width, h: bb.height }
    if (centerInMiddle(b, VERIFY_CROP_PX, VERIFY_CENTER)) best = Math.max(best, d.categories[0]?.score ?? 0)
  }
  return best
}

/**
 * 1차: 전체 이미지 + 타일 피라미드(tileLevels: 한 변 ≈TILE_SIDE 격자와 그 절반·1/4… 격자) (+ FLIP_PASS 면 좌우반전 전체·가장 성긴 단계)에서
 * 탐지하고 NMS로 합친다. BlazeFace 는 입력 해상도가 낮아 단체사진 뒷줄의 작은 얼굴은 타일로 키워야 잡힌다.
 * 2차: 남은 후보를 모두 verifyScore 로 재검증해 VERIFY_MIN 미만이면 버린다.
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
    const isFull = r.w === W && r.h === H
    let src: HTMLCanvasElement = img
    if (flip || !isFull) {
      tile.width = r.w; tile.height = r.h
      const g = ctx2d(tile)
      if (flip) g.setTransform(-1, 0, 0, 1, r.w, 0)
      g.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h)
      src = tile
    }
    for (const d of (await detectWithFallback(src)).detections) {
      const bb = d.boundingBox
      if (!bb) continue
      let box: Box = { x: bb.originX, y: bb.originY, w: bb.width, h: bb.height }
      if (flip) box = unflipBox(box, r.w)
      out.push({ box: { ...box, x: box.x + r.x, y: box.y + r.y }, score: d.categories[0]?.score ?? 0, tile: isFull ? 0 : Math.max(r.w, r.h) })
    }
  }

  const crop = document.createElement('canvas')
  crop.width = crop.height = VERIFY_CROP_PX
  const kept: Scored[] = []
  for (const d of nms(out, NMS_IOU)) {
    await new Promise((r) => setTimeout(r))
    const verify = await verifyScore(img, d.box, crop)
    if (verify >= VERIFY_MIN) kept.push({ ...d, verify })
  }
  return kept
}
