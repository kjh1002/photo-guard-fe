# 우리반 사진지킴이 — Frontend

2026 SW 개발보안 경진대회(소개딩) 트랙 A 출품작. 공식 참고 문서·기획서·구성도는 백엔드 레포에 있다:
[photo-guard-be/docs](https://github.com/2026-KISA-PURPLETEAM/photo-guard-be/tree/main/docs) (로컬: `../photo-guard-be/docs/`)

## 서비스 모델 (2026-10-13 전환)
PG 결제창 방식의 가림 처리 게이트웨이. 제휴사(알림장) 서버가 세션을 만들어 교사를 `#/s/<session_token>`으로 보내고, 교사가 브라우저에서 가림·검수를 마치면 결과(가린 사진 + 보여주는 아이 목록 + 확인 기록)가 우리 서버를 거쳐 제휴사로 바로 전달된다. 우리 서버는 사진을 저장하지 않으며, 로그인·반·앨범·동의 관리 화면은 없다(제휴사 소관). 설계: `../photo-guard-be/docs/개발/04_외부API_설계.md` §5·§7·§8.

## 작업 규칙
- 기능·화면의 기준은 기획서 제출본 `../photo-guard-be/docs/기획/퍼플팀_개발기획서.PDF` (검색은 `개발기획서_템플릿형식.md`). 기획서의 브라우저 구성(JavaScript·웹 컴포넌트·Canvas·Web Worker, MediaPipe 얼굴 탐지)을 React로 구현한다.
- 백엔드 API: nginx `localhost:8080`, Vite `/api` 프록시. 브라우저 호출은 `src/api/client.ts`의 세 가지(`/api/v1/session`, `…/complete`, `…/cancel`)뿐이며 `X-Session-Token` 헤더·쿠키 없음(`credentials: 'omit'`). 백엔드 레포에서 `docker compose up -d`로 실행.
- 대회 평가기준: `../photo-guard-be/docs/평가기준.md` 필독. 보안 1순위 기준은 빌드라인 당 보안약점 수.
- 대회 개발 언어가 Java·Python으로 안내됨 — React 프론트 허용·진단 포함 여부는 사무국에 문의 중(2026-10-12).
- 편집기(`src/editor/`)는 프레임워크 비의존 웹 컴포넌트로 유지한다(제휴사 앱에 그대로 끼우기 위함). 원본 사진·얼굴 좌표는 브라우저 밖으로 내보내지 않는다.
- 보안 기준은 `../photo-guard-be/docs/참고/` (특히 소프트웨어_개발보안_가이드, 보안약점_진단가이드)를 따른다. 텍스트 추출본 `text/*.txt`를 grep 해서 확인.
- XSS(`dangerouslySetInnerHTML` 금지), 민감정보 브라우저 저장 금지(세션 토큰은 메모리에만, fragment는 로딩 즉시 제거), 아이 이름은 텍스트로만 렌더, 클라이언트 검증은 보조일 뿐 서버 검증 필수.
- 새 패키지 추가 시 `package.json`에 정확한 버전(`^`·`~` 없이) 고정, 라이선스 확인 (SW 공급망 보안 가이드라인). 의존성이 바뀌면 `npm run sbom`으로 `sbom/frontend.cdx.json`(CycloneDX, 런타임 의존성만)을 재생성해 함께 커밋한다 — CI가 불일치를 거부한다.
- CI: lint → test → `npm audit --audit-level=high` → gitleaks(커밋 이력) → SBOM 일치 → build. 로컬에서도 같은 순서로 확인한다.
- 기존 화면 프로토타입: `docs/prototype/photo-guard.html`
