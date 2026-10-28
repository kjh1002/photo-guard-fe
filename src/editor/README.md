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
| `blaze_face_full_range_sparse.tflite` (~677KB, 1차 탐지) | `public/models/` (커밋됨, `scripts/fetch-models.sh`로 재다운로드 + SHA-256 검증) | Google MediaPipe, Apache-2.0 — `public/models/LICENSE.txt` |
| `blaze_face_short_range.tflite` (~230KB, 2차 재검증) | 위와 같음 | 위와 같음 |
| MediaPipe Tasks Vision WASM (~12MB×3 변형) | `public/mediapipe/wasm/` (gitignore, `postinstall`이 `node_modules/@mediapipe/tasks-vision/wasm`에서 복사) | `@mediapipe/tasks-vision@1.1.0`, Apache-2.0 |

`FilesetResolver.forVisionTasks(BASE_URL + 'mediapipe/wasm')` → `FaceDetector`(IMAGE 모드, GPU 위임 실패 시 CPU). 런타임에 외부 CDN은 호출하지 않는다.

얼굴 탐지는 전체 이미지 + 타일 피라미드(`tileLevels`: 한 변 ≈200px 목표 격자와 그 절반·1/4… 격자, 25% 겹침, 총 40장 이하 → 1536px 이상은 5×5+3×3+2×2)에서 돌리고 IoU 0.4 / 포함 50% / 중심 근접(작은 변의 ½) 기준 NMS로 합친다. 모델은 BlazeFace **full-range sparse**(MediaPipe가 2026-03에 공개, 뒤 카메라 거리용)로, 셀피용 short-range보다 작은 얼굴을 잘 잡지만 입력 해상도가 낮은 건 같아서 단체사진 뒷줄 얼굴은 타일 없이는 놓친다. NMS로 남은 후보는 하나씩 **2차 재검증**한다: 후보 박스와 중심이 같은 긴 변 2배 정사각형을 잘라 256px 캔버스에 키우고(이미지 밖은 회색) short-range 모델로 다시 봐서, 크롭 가운데 절반 안에 중심이 있는 얼굴의 점수가 0.7 미만이면 버린다. 1차 오탐(손·포스터 속 얼굴 그림·옷무늬·배경 물건)이 여기서 전부 걸러지고 비용은 후보당 ≈13 ms다. 1차 점수가 높다고 건너뛰는 지름길은 두지 않는다(성능 절). 좌우반전 패스(`FLIP_PASS`)는 어느 측정에서도 이득이 없고 4096px에서 1초를 더 써서 꺼 두었다. 조절 상수는 `detect.ts` 상단. 현재 메인 스레드에서 실행하며 Worker 이전은 `detect.ts`의 TODO.

## 성능 (얼굴 탐지)

`node scripts/eval-faces.mjs` — dev 서버 + headless Chrome(swiftshader, CPU)에서 실제 `load()`를 돌려 `docs/prototype/samples/labels.json`(정답 박스, IoU≥0.3 매칭)과 비교한다. `@0.5`·`@0.25`는 샘플을 축소해 연 것으로 고해상도 단체사진의 뒷줄(작은 얼굴)을 흉내 내고, `@2.6667`은 1536px 샘플을 4096px로 키운 것으로 폰 원본 크기의 처리 시간을 본다. 칸은 정답 얼굴의 짧은 변 구간별 `정탐/정답`, 시간은 모델 로딩 제외 `load()` 전체. `--annotate`는 박스 그림과 탐지 덤프를 `docs/prototype/samples/local/out/`(gitignore)에 남기고(라벨링용), `--scores`는 `detectFaces`를 직접 불러 탐지별 타일 크기·점수·2차 재검증 점수를 찍는다(문턱 결정용). 레포 밖 실사진은 `docs/prototype/samples/local/`에 두고 `labels.local.json`(둘 다 gitignore)에 `{ file, scales, faces, fp }`로 적으면 함께 돈다. 실제 아이가 찍힌 사진은 커밋하지 않는다. `samples/local/`은 dev 서버 루트 안이므로 실사진을 둔 채 `vite --host`로 LAN에 열지 않는다. 하네스는 라벨 값(키·파일 경로·배율·박스)의 형식을 검사한 뒤 쓰고, headless Chrome 프로필은 매 실행 임시 폴더에 만들어 끝나면 지운다.

2026-10-27 측정 세트: `docs/prototype/samples/` 생성 사진 3장 + `~/Downloads/소개딩/photo-guard-test-photos` 생성 사진 10장(1536×1024, 정면·옆얼굴·역광·블록 가림·작은 얼굴·안경·숙임·실내; 라벨 57개는 `labels.local.json`). 얼굴 73개 × 배율 3 = 라벨 219개. 라벨은 두 모델의 문턱 0.25 후보 박스를 눈으로 판정해 만들었고 뒷모습은 뺐다. short-range(0.55, 5×5+3×3+2×2 25% 겹침, 반전 전체+2×2) → **full-range sparse**(같은 문턱·타일, 반전 없음):

| 정답 얼굴 짧은 변 | short-range | full-range sparse |
|---|---|---|
| <16px | 0/6 | **4/6** |
| 16–31px | 26/39 | **34/39** |
| 32–63px | 71/72 | 70/72 |
| ≥64px | 101/102 | 100/102 |
| **합계 (재현율)** | 198/219 (90.4%) | **208/219 (95.0%)** |
| 오탐 (정밀도) | 24 (89.2%) | **18 (92.0%)** |
| 원본 배율만 (얼굴 73개) | 72/73, 오탐 11 | 72/73, 오탐 9 |
| 시간 평균 1536px / 768px / 384px | 0.93 / 0.43 / 0.14 s | 1.61 / 0.78 / 0.17 s |
| 4096px (sample1 확대, 얼굴 7개) | 7/7, 2.8 s | 7/7, 3.1 s |

쌍으로 보면 192개는 둘 다 잡고, sparse만 16개, short만 6개, 둘 다 놓침 5개다. sparse만 잡은 16개 중 14개는 0.25배의 16–31px 얼굴이고, short만 잡은 6개는 블록에 가린 얼굴(0.5·0.25배)·옆얼굴 65px(s09 원본)·0.25배 2개다. 즉 32px 이상에선 두 모델이 같고(sparse가 옆얼굴·가림에서 1~2개 약함), 이득은 32px 미만에 몰려 있다. 정탐 점수는 sparse 57–95%, short 61–99%로 sparse가 전반적으로 낮으며 오탐 점수(55–87%)와 겹쳐 문턱으로는 못 가른다 — 0.6이면 sparse 오탐 7개가 빠지지만 정탐 2개도 빠진다. 오탐은 기본 가림 상태로 남아 교사가 ✕로 지우면 되므로 누락 쪽 여유를 택했다. 시간은 swiftshader(CPU) 최악 조건이고 GPU 위임이 되는 PC에선 훨씬 짧다. 모든 사진이 생성 이미지라 실제 폰 사진의 흔들림·마스크는 재지 않았다.

**2026-10-28 2차 재검증 (오탐 0 우선).** 가림이 기본값인 서비스에서 뒷줄을 놓치는 것보다 얼굴 아닌 곳(손·포스터 속 얼굴 그림·옷무늬·배경 물건)을 가린 채 내보내는 쪽이 더 큰 문제라고 보고 우선순위를 오탐으로 바꿨다. sparse 오탐 18개는 1차 점수 55–86%로 정탐과 겹쳐 문턱으로는 못 가른다(0.65 → 198/오탐 5, 0.7 → 187/4). 대신 NMS로 남은 후보마다 긴 변 2배 정사각형을 256px로 키워 short-range로 다시 보면, 크롭 가운데서 본 얼굴 점수가 오탐은 최대 68%, 정탐은 대부분 70% 이상이라 갈라진다. 같은 219개 세트, `load()` 경로:

| | short-range 단독 | sparse 단독 | **sparse + 재검증 ≥0.7** |
|---|---|---|---|
| 재현율 | 198/219 (90.4%) | 208/219 (95.0%) | 193/219 (88.1%) |
| 오탐 (정밀도) | 24 (89.2%) | 18 (92.0%) | **0 (100%)** |
| 원본 배율 (얼굴 73개) | 72/73, 오탐 11 | 72/73, 오탐 9 | 71/73, 오탐 0 |
| <16px / 16–31px | 0/6 / 26/39 | 4/6 / 34/39 | 2/6 / 27/39 |
| 32–63px / ≥64px | 71/72 / 101/102 | 70/72 / 100/102 | 66/72 / 98/102 |
| 측면·가림·숙임 라벨 42개 | – | 35 | 29 |
| 추가 시간 (같은 날 짝 비교, `detectFaces`만) | – | 기준 | 1536px +0.14 s, 768px +0.19 s, 4096px +0.33 s |

재검증 문턱 스윕(같은 날, 후보 226개 전부의 재검증 점수로 계산): 0.5 → 208/오탐 8, 0.6 → 204/3, 0.65 → 198/1, **0.7 → 193/0**, 0.75 → 187/0. 0.65와 0.7 사이에 정탐 5개(모두 32px 미만)와 오탐 1개(s04 포스터 속 얼굴 그림 38px, 재검증 68%)가 있어 여유가 2%p뿐이므로 실사진 세트가 생기면 다시 재야 한다. 재검증으로 잃는 정탐 15개는 돌아선 옆얼굴(s05 ×3), 0.25배의 15–23px 얼굴 9개, 0.5배의 옆얼굴·블록 가림 3개로, 작거나 측면인 얼굴에 short-range가 53–69%를 준 경우다. 원본 배율에서 잃은 건 s05 뒤돌아선 옆얼굴 하나(재검증 53%)이고 나머지 하나는 1차가 놓친 s09 옆얼굴(박스 어긋남)이다.

1차 점수가 높은 후보를 재검증 없이 통과시키는 지름길(≥0.8이면 생략)은 전날 실험 데이터에선 198/0이었지만 다음 날 실행에선 195/오탐 2였다. 포스터 속 얼굴 그림 18px(s04@0.5)과 창문 15px(s06@0.5)의 1차 점수가 실행마다 75~86%로 흔들려 지름길로 새어 나왔기 때문이다. 전부 재검증해도 정탐 차이는 2개, 시간 차이는 1536px에서 0.1 s 미만이라 지름길을 뺐다. 재검증 비용은 크롭당 그리기 0.1 ms + 탐지 13 ms(1536px 사진; 4096px에선 45 ms) + 양보 4.5 ms이고, 재검증기는 CPU 위임 고정이라 GPU 위임 실패와 무관하게 같은 점수를 낸다. 이날은 같은 기계에 다른 작업이 겹쳐 재검증 없이도 1536px 3.1 s(10-27엔 1.6 s)였으므로 절대 시간 대신 짝 비교로 적었다. 참고로 `load()` 전체는 3.6 / 1.9 / 0.5 s, 4096px 7.2 s(`detectFaces` 5.2 s + 편집기 가림·썸네일)였다.

재검증과 함께 검토했다가 접은 것:
- 두 모델 합의(sparse와 short-range를 둘 다 전체+타일로 돌려 일치하거나 0.7 이상만 채택): 207/오탐 7이지만 1536px 2.5 s, 4096px 5.9 s(10-27 기계 기준)로 시간 2배.
- 재검증 모델로 `face_landmarker.task`(3.7MB, 크롭당 19 ms): 존재 확률 0.5 기준 정탐 19개 중 10개만 통과, 오탐 15개 중 4개 통과로 더 나쁘다. sparse 자신으로 크롭 재검증: 정탐에 0–26%를 줘 쓸 수 없다.
- 피부색·위치·크기 휴리스틱: 오탐 절반이 손이라 피부색은 무력하고, 크기는 작은 정탐과 겹친다.
- YuNet(OpenCV Zoo `face_detection_yunet_2026may.onnx`, MIT, 230KB) + onnxruntime-web 1.31.1(MIT, wasm 14.8MB): 타일 없이 전체 해상도 한 번에 문턱 0.7 → 210/오탐 3(원본 배율 73/73·오탐 0, 32px 미만 36/45, 측면·가림·숙임 39/42), 0.8 → 195/0. 브라우저 wasm 단일 스레드 0.16 s@1536·1.2 s@4096으로 재현율·오탐·시간 세 축 모두 가장 좋다. 다만 런타임 교체와 학습 데이터 WIDER FACE(CC BY-NC-ND 4.0) 고지 문제가 있어 2라운드 동결 전엔 넣지 않았다. BlazeFace 모델 카드가 측면 얼굴·5 m 밖 인물·10명 이상을 범위 밖으로 두는 점까지 포함해 3라운드 후보.

10-27에 시도했다가 접은 것 (샘플 3장 기준, short = short-range, full = full-range 1.08MB, sparse = full-range sparse):
- short + 타일 상한 90(1536px에서 8×8, 타일 ≈246px): 재현율 그대로, 60–76% 오탐 +3, 시간 1.7배. 작은 타일(<350px)에만 문턱 0.7을 걸면 오탐은 원래 수준이지만 얻는 게 없어 뺐다.
- full + 40: 47/48(<16px 1/2), 오탐 3, 시간은 sparse와 비슷. sparse가 더 작고 더 잘 잡아 sparse 채택.
- full + 90: 재현율 그대로에 1536px 3.7초. 여기에 작은 타일 문턱 0.7을 더하면 <350px 타일에서 67–69%로 잡히던 <16px 얼굴을 도로 놓친다.
- sparse + 타일 20(4×4): 이 샘플에선 48/48·오탐 2·4096px 2.7초로 가장 빠르지만 큰 사진의 작은 얼굴 여유(타일 1260px)를 위해 40 유지.
- 좌우반전 패스: 모든 조합에서 결과 동일, 4096px에서 +1.0초 → 끔.
- 2026-10-13 short-range 튜닝(0.6→0.55, 타일 재구성: 44/48 → 46/48)과 그때 접은 것(문턱 0.45·0.5, 타일 상한 60, 타일 한 변 100px)은 이 절의 git 이력 참고.

## 문자 영역 자동 제안

`textDetection: 'manual-only'`. `@paddlejs-models/ocrdet`를 검토했으나 모델 URL이 외부 CDN으로 고정되어 있고 번들이 무거워 제외했다(`text.ts` 주석). 수동 가림이 필수 기능이며, 이름을 읽는 OCR은 어떤 경우에도 하지 않는다.

## 개인정보

- 원본 파일·얼굴 좌표·보여줌 선택·가림 영역은 이 요소의 메모리에만 있고 어디로도 전송하지 않는다. `localStorage`·IndexedDB 등 저장도 하지 않는다.
- `exportJpeg()`는 `canvas.toBlob()` 결과라 EXIF/GPS·XMP·IPTC·썸네일이 포함되지 않는다 (서버에서 다시 검사한다 — 기획서 2.3).
- `reset()` 또는 새 `load()`로 이전 픽셀을 버린다. 브라우저 자체 캐시까지 보장하지는 않는다 (기획서 2.5).

## 개발

- `npm test` — 순수 로직(`geometry.ts`) Vitest: 번호 순서, 다음 얼굴 id, 타일 분할, NMS, 블록 크기, 박스 확장·클리핑, 재검증 크롭(정사각형·중앙 판정).
- `npm run dev` 후 `http://localhost:5173/editor-demo.html` — 파일 열기·샘플 3장·얼굴 목록(✕로 삭제)·수동 가림·놓친 얼굴 표시·확대·내보내기 데모.
