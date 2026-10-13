# 우리반 사진지킴이 — Frontend

알림장·학급 사진 속 아이 보호 필터. 2026 제13회 SW 개발보안 경진대회 트랙 A 출품작 (퍼플팀).

- Backend · 기획 문서 · 구성도: [photo-guard-be](https://github.com/2026-KISA-PURPLETEAM/photo-guard-be)
- 기존 화면 프로토타입: [docs/prototype/photo-guard.html](docs/prototype/photo-guard.html) (브라우저로 열기)

## 스택
React 19 · TypeScript · Vite

## 실행
```bash
npm install
npm run dev   # http://localhost:5173, /api → localhost:8080(nginx) 프록시
npm test      # 편집기 순수 함수 시험
# 편집기 단독 데모: http://localhost:5173/editor-demo.html
```

## 배포
`main` push → GitHub Actions가 lint·test·build 후 `dist/`를 서버 `/opt/photoguard/fe/dist`로 rsync. 백엔드 레포의 Caddy가 같은 오리진에서 서빙한다.
