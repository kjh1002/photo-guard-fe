import type { Box } from './geometry.ts'

/**
 * 문자 영역(명찰·현수막) 자동 제안 — 현재 'manual-only'.
 *
 * 시도한 것: `@paddlejs-models/ocrdet@1.1.1` (문자 영역 탐지 전용).
 *  - `load()`가 모델 URL을 Baidu CDN(paddlejs.bj.bcebos.com)으로 하드코딩하고 override 옵션이 없다
 *    → "런타임 외부 URL 금지"(자체 오리진만 허용) 원칙에 어긋난다.
 *  - 2.4MB webpack4 번들에 Node polyfill(elliptic, crypto-browserify 등)이 묶여 있어 공급망 점검 부담이 크다.
 *  - 예비 후보 paddleocr.js 도 같은 계열. 자체 호스팅용 모델 변환·ONNX 경로는 이번 범위 밖.
 * 그래서 수동 가림만 제공한다. 이름을 읽는 OCR은 어떤 경우에도 하지 않는다.
 */
export const TEXT_DETECTION: 'auto' | 'manual-only' = 'manual-only'

export async function detectTextRegions(_img: HTMLCanvasElement): Promise<Box[]> {
  return []
}
