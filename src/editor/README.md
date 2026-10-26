# `<photo-guard-editor>` — 브라우저 사진 가림 편집기

프레임워크 의존이 없는 웹 컴포넌트. 사진을 열고(EXIF 회전 반영, 긴 변 ≤ 4096px로 축소), 얼굴을 찾아 **기본으로 모두 가리고**, 교사가 보여줄 얼굴만 고르고, 명찰·현수막은 드래그로 직접 가린 뒤 JPEG로 내보낸다. 기획서 2.1·2.3·2.5의 브라우저 라이브러리에 해당한다.

```ts
import '@/editor'            // customElements.define('photo-guard-editor', PhotoGuardEditor)
import type { Face, Mask, Box, LoadResult } from '@/editor'

const ed = document.querySelector('photo-guard-editor')!
const info = await ed.load(file)   // { width, height, faces, masks, textDetection }
ed.setRevealed([1, 4])             // 1·4번 얼굴만 보여줌, 나머지는 가림 (기본값: 전부 가림)
ed.tool = 'mask'                   // 캔버스 드래그 → 수동 가림 사각형
ed.tool = 'face'                   // 캔버스 드래그 → 놓친 얼굴 표시 (번호가 붙고 가려짐)
const id = ed.addFace({ x, y, w, h }) // 직접 표시, 다음 번호(최대 id+1). 한 변 < 12px면 -1
ed.removeFace(3)                   // 잘못 잡힌 3번 삭제 (더 이상 가리지도 번호도 없음)
ed.zoom = 2                        // 1(맞춤)..4, 휠·핀치·드래그 이동 지원
const jpeg = await ed.exportJpeg() // 가림이 픽셀에 반영된 Blob (배지 없음, 메타데이터 없음)
ed.reset()                         // 사진·좌표·가림 상태를 모두 비우고 메모리 해제
```

## 공개 API

| 멤버 | 설명 |
|---|---|
| `load(file): Promise<LoadResult>` | JPEG·PNG만 허용. 디코드·축소·얼굴 탐지 후 `ready` 발생. 실패 시 `error` 발생 + reject |
| `faces: readonly Face[]` | `{ id, box, score, source: 'auto' \| 'manual' }` — 자동 탐지 id는 1..n(윗줄부터·줄 안에서는 왼쪽부터), 직접 표시는 `score: 1`. **id는 내부 키(지워도 안 바뀜)**, 화면 번호는 목록 순서(1..n)라 지우면 당겨진다 |
| `masks: readonly Mask[]` | `{ id, box, source: 'text-auto' \| 'manual' }` |
| `revealed: ReadonlySet<number>` | 가리지 **않는** 얼굴 id. 기본 비어 있음 |
| `setRevealed(ids)` / `addMask(box): string` / `removeMask(id)` | 상태 변경 → `change` 발생 |
| `addFace(box): number` | 놓친 얼굴 직접 표시. id는 **기존 최대 id + 1**(지운 번호는 재사용하지 않아 교사가 외운 번호가 안 바뀜). 이미지 범위로 자른 뒤 한 변이 12px 미만이면 추가하지 않고 `-1` 반환 |
| `removeFace(id)` | 얼굴 아님 → 번호·가림 제거, `revealed`에서도 빠짐 |
| `tool: 'select' \| 'mask' \| 'face'` | `select`: 배지·얼굴 클릭 → `face-click`, 확대 시 드래그 이동. `mask`: 드래그로 가림 추가. `face`: 드래그로 얼굴 추가(`addFace`). 속성(`tool="mask"`)으로도 설정 가능. `mask`가 아닐 때 배지 옆 ✕ → `removeFace` |
| `zoom: number` | 1 = 컨테이너 맞춤, 1..4 |
| `exportJpeg(): Promise<Blob>` | 작업 이미지 전체 크기, 품질 0.92 |
| `reset()` | 전부 비움 |

이벤트(`CustomEvent.detail`): `ready` → `LoadResult`, `face-click` → `{ id }`, `change` → `{ revealed: number[], masks: Mask[], faces: Face[] }`, `error` → `{ message }` (한국어 안내 문구).

크기는 컨테이너를 따른다 (`display:block`, `height`를 지정해 사용). 스타일은 Shadow DOM 안에 있다.

## 가림 규칙

- 얼굴(자동·직접 표시 동일): 박스를 각 변 25% 넓힌 뒤(머리카락·귀·턱) 이미지 범위로 자르고, **원본 픽셀**에서 블록 `max(12, 긴 변/6)`px 모자이크(둥근 사각형). 화면 미리보기가 아닌 작업 이미지에서 계산하므로 되돌릴 수 없다.
- 수동 가림·문자 영역: 그린 사각형 그대로 모자이크.
- 화면에 보이는 것과 내보내는 것은 같은 캔버스(`#view`)다. 배지·테두리는 DOM 오버레이라 내보내기에 포함되지 않는다.

## 모델·WASM 로딩 (모두 자체 오리진)

| 자산 | 위치 | 출처·라이선스 |
|---|---|---|
| `blaze_face_short_range.tflite` (~230KB) | `public/models/` (커밋됨, `scripts/fetch-models.sh`로 재다운로드) | Google MediaPipe, Apache-2.0 — `public/models/LICENSE.txt` |
| MediaPipe Tasks Vision WASM (~12MB×3 변형) | `public/mediapipe/wasm/` (gitignore, `postinstall`이 `node_modules/@mediapipe/tasks-vision/wasm`에서 복사) | `@mediapipe/tasks-vision@1.1.0`, Apache-2.0 |

`FilesetResolver.forVisionTasks(BASE_URL + 'mediapipe/wasm')` → `FaceDetector`(IMAGE 모드, GPU 위임 실패 시 CPU). 런타임에 외부 CDN은 호출하지 않는다.

얼굴 탐지는 전체 이미지 + 타일 피라미드(`tileLevels`: 한 변 ≈200px 목표 격자와 그 절반·1/4… 격자, 25% 겹침, 총 40장 이하 → 1536px 이상은 5×5+3×3+2×2) + 좌우반전(전체·2×2)에서 돌리고 IoU 0.4 / 포함 50% / 중심 근접(작은 변의 ½) 기준 NMS로 합친다. 128px 입력 모델이라 단체사진 뒷줄 얼굴은 타일 없이는 놓친다. 조절 상수는 `detect.ts` 상단. 현재 메인 스레드에서 실행하며 Worker 이전은 `detect.ts`의 TODO.

## 성능 (얼굴 탐지)

`node scripts/eval-faces.mjs` — dev 서버 + headless Chrome(swiftshader, CPU)에서 실제 `load()`를 돌려 `docs/prototype/samples/labels.json`(정답 박스, IoU≥0.3 매칭)과 비교한다. `@0.5`·`@0.25`는 샘플을 축소해 연 것으로, 고해상도 단체사진의 뒷줄(작은 얼굴)을 흉내 낸다. 칸은 정답 얼굴의 짧은 변 구간별 `잡음/정답`, 시간은 모델 로딩 제외 `load()` 전체.

전(0.6, 2×2+3×3+4×4 15% 겹침, 반전 없음) → 후(0.55, 5×5+3×3+2×2 25% 겹침, 반전 전체+2×2, 중심 근접 병합):

| 샘플 | 탐지/정답 | <16 | 16–31 | 32–63 | ≥64 | 오탐 | 시간 |
|---|---|---|---|---|---|---|---|
| sample1 | 7/7 → 7/7 | – | – | 2/2 → 2/2 | 5/5 → 5/5 | 0 → 0 | 701 → 991ms |
| sample1@0.5 | 5/7 → **7/7** | – | 0/2 → **2/2** | – | 5/5 → 5/5 | 0 → 0 | 88 → 418ms |
| sample1@0.25 | 5/7 → 5/7 | 0/2 → 0/2 | – | 5/5 → 5/5 | – | 0 → 0 | 77 → 155ms |
| sample2 | 4/4 → 4/4 | – | – | – | 4/4 → 4/4 | 0 → 0 | 597 → 877ms |
| sample2@0.5 | 4/4 → 4/4 | – | – | – | 4/4 → 4/4 | 0 → 0 | 88 → 415ms |
| sample2@0.25 | 4/4 → 4/4 | – | – | 4/4 → 4/4 | – | 0 → 0 | 77 → 148ms |
| sample3 | 6/5 → 6/5 | – | – | – | 5/5 → 5/5 | 1 → 1 (손) | 583 → 911ms |
| sample3@0.5 | 4/5 → **6/5** | – | – | 2/3 → **3/3** | 2/2 → 2/2 | 0 → 1 (같은 손) | 89 → 409ms |
| sample3@0.25 | 5/5 → 5/5 | – | 3/3 → 3/3 | 2/2 → 2/2 | – | 0 → 0 | 77 → 150ms |
| **합계** | 44/48 → **48/48** | 0/2 → 0/2 | 3/5 → **5/5** | 15/16 → **16/16** | 25/25 → 25/25 | 1 → 2 | 2.4 → 4.5s |

시도했다가 접은 것: 점수 하한 0.45·0.5는 재현율 변화 없이 49–54% 오탐만 +3~5. 타일 상한 60(1536px에서 6×6)은 56–67% 오탐 +3. 타일 한 변 100px은 <16px 얼굴 2/2를 잡지만 62–66% 오탐 +3 (교사가 지우면 되므로 뒷줄이 아주 작은 사진이 많으면 `TILE_SIDE`를 내려볼 것). 좌우반전 패스는 이 샘플들에선 득실 없음(+130ms).

## 문자 영역 자동 제안

`textDetection: 'manual-only'`. `@paddlejs-models/ocrdet`를 검토했으나 모델 URL이 외부 CDN으로 고정되어 있고 번들이 무거워 제외했다(`text.ts` 주석). 수동 가림이 필수 기능이며, 이름을 읽는 OCR은 어떤 경우에도 하지 않는다.

## 개인정보

- 원본 파일·얼굴 좌표·보여줌 선택·가림 영역은 이 요소의 메모리에만 있고 어디로도 전송하지 않는다. `localStorage`·IndexedDB 등 저장도 하지 않는다.
- `exportJpeg()`는 `canvas.toBlob()` 결과라 EXIF/GPS·XMP·IPTC·썸네일이 포함되지 않는다 (서버에서 다시 검사한다 — 기획서 2.3).
- `reset()` 또는 새 `load()`로 이전 픽셀을 버린다. 브라우저 자체 캐시까지 보장하지는 않는다 (기획서 2.5).

## 개발

- `npm test` — 순수 로직(`geometry.ts`) Vitest: 번호 순서, 다음 얼굴 id, 타일 분할, NMS, 블록 크기, 박스 확장·클리핑.
- `npm run dev` 후 `http://localhost:5173/editor-demo.html` — 파일 열기·샘플 3장·얼굴 목록(✕로 삭제)·수동 가림·놓친 얼굴 표시·확대·내보내기 데모.
