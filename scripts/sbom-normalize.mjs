// SBOM 재현성(CI/로컬 동일 출력). cyclonedx-npm 출력 중 실행 환경에 따라 달라지는 부분만 뺀다:
//  - metadata.tools 의 npm 항목(실행한 npm 버전: CI 11.19 vs 로컬 11.9)
//  - externalReferences(distribution)의 hashes·comment — `npm ls` 가 integrity 를 npm 버전에 따라 다르게 보고한다.
//    무결성 검증은 package-lock.json 의 integrity 로 이미 보장되므로 SBOM 에선 구성요소 목록·버전·purl 만 유지한다.
// (--output-reproducible 이 timestamp·serialNumber 는 이미 뺀다)
import { readFileSync, writeFileSync } from 'node:fs'
const path = 'sbom/frontend.cdx.json'
const sbom = JSON.parse(readFileSync(path, 'utf8'))
const tools = sbom.metadata?.tools?.components
if (Array.isArray(tools)) sbom.metadata.tools.components = tools.filter((c) => c.name !== 'npm')
const strip = (c) => {
  for (const ref of c.externalReferences ?? []) if (ref.type === 'distribution') { delete ref.hashes; delete ref.comment }
  for (const sub of c.components ?? []) strip(sub)
}
for (const c of sbom.components ?? []) strip(c)
writeFileSync(path, JSON.stringify(sbom, null, 2) + '\n')
