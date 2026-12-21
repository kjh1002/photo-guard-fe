# 우리반 사진지킴이 — Frontend

> **공개용 사본입니다.** 원본은 대회 팀의 비공개 레포입니다. 서버 주소·클라우드 식별자는 예시 값으로 바꿨고, 커밋 내역은 메시지 표기를 통일했습니다(커밋 단위·날짜·작성자는 원본 그대로). 화면 예시 사진은 AI로 만든 가상 인물입니다.

구성: [Backend](https://github.com/kjh1002/photo-guard-be) · [Frontend](https://github.com/kjh1002/photo-guard-fe) · [제휴사 데모](https://github.com/kjh1002/photo-guard-demo-host)

## 맡은 일

42개 커밋 중 30개를 작성했습니다. 사진을 브라우저 안에서만 다루는 편집기(얼굴 자동 탐지, 놓친 얼굴 직접 표시, 가림)의 첫 구현과, 세션 토큰을 주소에서 바로 지우고 메모리에만 두는 세션 흐름을 만들었습니다. 화면 디자인 개편과 얼굴 탐지 2단계 재검증은 naooung이 했습니다.

---

알림장 앱(제휴사)에서 "사진 등록"을 누르면 열리는 **가림 처리 게이트웨이의 브라우저 화면**(PG 결제창 방식). 2026 제13회 SW 개발보안 경진대회 트랙 A 출품작 (퍼플팀).

- Backend · 기획 문서 · 외부 API 설계: [photo-guard-be](https://github.com/kjh1002/photo-guard-be) (`docs/개발/04_외부API_설계.md`)
- 기존 화면 프로토타입: [docs/prototype/photo-guard.html](docs/prototype/photo-guard.html) (브라우저로 열기)

## 흐름
제휴사 서버가 `POST /api/v1/sessions`로 세션을 만들면 응답의 `url`(`https://…/#/s/st_…`)로 교사 브라우저를 보낸다.
화면은 fragment의 세션 토큰을 읽어 **메모리에만** 두고 즉시 주소에서 지운다(`history.replaceState`). 새로고침하면 토큰이 없어 처음부터 다시 시작해야 한다.
세션 조회는 10초 제한 시간을 두고, 응답이 없거나 망·서버 오류면 메모리의 토큰으로 다시 시도하는 버튼을 보여준다(올리기·취소에는 제한 시간이 없다).

세션 조회 → (허용 모드가 둘이면) 단체/개별 선택 → 사진 고르기 → 가리기 확인(얼굴 자동 가림·놓친 얼굴 표시·직접 가리기) → 보여줄 아이 고르기 → 올리기 전 확인 → 결과 → 제휴사 `return_url`로 복귀. 원본 사진·얼굴 좌표는 기기 밖으로 나가지 않고, 가린 사진은 우리 서버를 거쳐 제휴사로 바로 전달된다.

## 라우트
| 주소 | 화면 |
|---|---|
| `#/s/<session_token>` | 세션 화면 (토큰 `st_…`, 로딩 직후 주소에서 제거) |
| 그 외 | "쓰시던 앱에서 '사진 등록'을 눌러 시작해 주세요" |

브라우저 API(`src/api/client.ts`): `GET /api/v1/session`, `POST /api/v1/session/complete`, `POST /api/v1/session/cancel` — 모두 `X-Session-Token` 헤더, 쿠키 없음.

## 스택
React 19 · TypeScript · Vite

## 실행
```bash
npm install
npm run dev   # http://localhost:5173, /api → localhost:8080(nginx) 프록시
npm test      # 편집기 순수 함수·토큰 파싱·이름 구분 시험
# 편집기 단독 데모: http://localhost:5173/editor-demo.html
```
**화면 작업은 가짜 세션으로**: `http://localhost:5173/#/dev` (단체+개별 선택), `#/dev/group`, `#/dev/individual` — 백엔드 없이 세션 화면 전체가 열리고
"올리기"는 결과 JPEG을 새 탭으로 연다(`src/api/mock.ts`, dev 서버에서만). 실제 백엔드로 보려면 test 제휴사 세션을 만들고(`POST /api/v1/sessions`) 응답의 `url`을 그대로 연다. 예: `http://localhost:5173/#/s/st_…`

## 배포
`main` push → GitHub Actions가 lint·test·build 후 `dist/`를 서버 `/opt/photoguard/fe/dist`로 rsync. 백엔드 레포의 Caddy가 같은 오리진에서 서빙한다.
