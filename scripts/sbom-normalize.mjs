// SBOM 재현성: metadata.tools 의 npm 항목은 실행 환경의 npm 버전이라(CI 11.19 vs 로컬 11.9) 잠금 파일과 무관하게 달라진다 → 제거.
// 의존성 목록·해시는 그대로다. (cyclonedx-npm --output-reproducible 이 timestamp·serialNumber는 이미 뺀다)
import { readFileSync, writeFileSync } from 'node:fs'
const path = 'sbom/frontend.cdx.json'
const sbom = JSON.parse(readFileSync(path, 'utf8'))
const comps = sbom.metadata?.tools?.components
if (Array.isArray(comps)) sbom.metadata.tools.components = comps.filter((c) => c.name !== 'npm')
writeFileSync(path, JSON.stringify(sbom, null, 2) + '\n')
