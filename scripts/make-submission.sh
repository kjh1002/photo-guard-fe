#!/usr/bin/env bash
# 제출용 브랜치 생성: 화면 코드·빌드 설정·SBOM만 남기고 주석을 지워 `submission` 브랜치로 커밋한다 (개발용 가짜 세션 #/dev 제거).
# 사용: git worktree add --detach /tmp/sub origin/main && (cd /tmp/sub && /path/to/main/scripts/make-submission.sh) && git push -f origin submission
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
git switch -C submission origin/main >/dev/null
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
git rm -rq --ignore-unmatch .github CLAUDE.md docs editor-demo.html scripts/eval-faces.mjs scripts/fetch-models.sh scripts/sbom-normalize.mjs \
  scripts/make-submission.sh scripts/strip-comments.py scripts/strip-comments.mjs src/editor/README.md src/api/mock.ts
git ls-files | grep -E '\.test\.ts$' | xargs -r git rm -q
python3 - <<'PY'
import pathlib, re
p = pathlib.Path("src/main.tsx"); s = p.read_text()
s = re.sub(r"// 로컬 개발: #/dev.*?\n(const dev = .*?\n)if \(dev\) \{.*?\n\}\n\n", "", s, flags=re.S)
s = s.replace("let token = parseSessionToken(window.location.hash)", "const token = parseSessionToken(window.location.hash)")
assert "mock" not in s
p.write_text(s)
p = pathlib.Path("package.json"); s = p.read_text()
s = s.replace(' && node scripts/sbom-normalize.mjs"', '"').replace('    "test": "vitest run",\n', '')
p.write_text(s)
p = pathlib.Path("README.md"); s = p.read_text()
note = "\n> **제출용 브랜치(`submission`)**: 심사 대상인 화면 코드와 빌드 설정, SBOM만 담았다. CI 워크플로·시험 코드·프로토타입·개발용 가짜 세션(`#/dev`)은 `main` 브랜치에 있다.\n"
if "제출용 브랜치" not in s:
    s = s.replace("\n", "\n" + note, 1)
s = s.split("\n## 배포")[0].rstrip() + "\n"
s = re.sub(r"\n# 편집기 단독 데모[^\n]*", "", s)
p.write_text(s)
PY
npm ci --silent >/dev/null
node "$here/strip-comments.mjs" src
node "$here/strip-comments.mjs" scripts
python3 "$here/strip-comments.py" .
git add -A
git commit -q -m "제출용 브랜치: 화면 코드·빌드 설정·SBOM만, 주석 제거 (CI·시험·프로토타입·개발용 가짜 세션 제외) — main $(git rev-parse --short origin/main) 기준"
echo "submission: $(git ls-files | wc -l | tr -d ' ') files, $(git rev-parse --short HEAD)"
