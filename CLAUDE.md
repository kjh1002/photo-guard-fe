# 우리반 사진지킴이 — Frontend

2026 SW 개발보안 경진대회(소개딩) 트랙 A 출품작. 공식 참고 문서·기획서·구성도는 백엔드 레포에 있다:
[photo-guard-be/docs](https://github.com/2026-KISA-PURPLETEAM/photo-guard-be/tree/main/docs) (로컬: `../photo-guard-be/docs/`)

## 작업 규칙
- 기능·화면의 기준은 기획서 제출본 `../photo-guard-be/docs/기획/퍼플팀_개발기획서.PDF` (검색은 `개발기획서_템플릿형식.md`). 기획서의 브라우저 구성(JavaScript·웹 컴포넌트·Canvas·Web Worker, MediaPipe 얼굴 탐지)을 React로 구현한다.
- 백엔드 API: nginx `localhost:8080`(서비스 6개 라우팅), Vite `/api` 프록시. 백엔드 레포에서 `docker compose up -d`로 실행.
- 대회 평가기준: `../photo-guard-be/docs/평가기준.md` 필독. 보안 1순위 기준은 빌드라인 당 보안약점 수.
- 대회 개발 언어가 Java·Python으로 안내됨 — React 프론트 허용·진단 포함 여부는 사무국에 문의 중(2026-10-12).
- 편집기(`src/editor/`)는 프레임워크 비의존 웹 컴포넌트로 유지한다(제휴사 앱에 그대로 끼우기 위함). 원본 사진·얼굴 좌표는 브라우저 밖으로 내보내지 않는다.
- 보안 기준은 `../photo-guard-be/docs/참고/` (특히 소프트웨어_개발보안_가이드, 보안약점_진단가이드)를 따른다. 텍스트 추출본 `text/*.txt`를 grep 해서 확인.
- XSS(`dangerouslySetInnerHTML` 금지), 민감정보 브라우저 저장 금지, 클라이언트 검증은 보조일 뿐 서버 검증 필수.
- 새 패키지 추가 시 버전 고정, 라이선스 확인 (SW 공급망 보안 가이드라인).
- 기존 화면 프로토타입: `docs/prototype/photo-guard.html`
