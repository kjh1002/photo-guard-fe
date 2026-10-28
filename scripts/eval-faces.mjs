// 얼굴 탐지 평가 하네스: dev 서버 + headless Chrome(CDP)으로 실제 편집기 load()를 돌려 샘플별
// 탐지 수·크기 분포·시간·라벨 대비 재현율/정밀도를 마크다운 표로 찍는다.
//   node scripts/eval-faces.mjs            # 표 출력
//   node scripts/eval-faces.mjs --annotate # docs/prototype/samples/local/out/<샘플>.png 에 박스 그린 그림 + out/dets.json (라벨링용, gitignore)
//   node scripts/eval-faces.mjs --scores   # detectFaces 를 직접 불러 타일 크기 구간별 정탐/오탐 점수 분포와 재검증 점수 (문턱 결정용)
//   --only=<문자열>                        # 샘플 키에 이 문자열이 든 것만 (라벨링 중 반복 실행용)
// 라벨: docs/prototype/samples/labels.json + 있으면 labels.local.json (레포 밖 실사진용, gitignore).
//   항목 { file?: 'local/x.jpg' (기본 <키>.jpg), scales?: [1, 0.5] (기본 [1, 0.5, 0.25]), faces: [{name,x,y,w,h}], fp?: [...] }
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DEV_PORT = 5199, CDP_PORT = 9444
const SAMPLES_DIR = 'docs/prototype/samples'
const SAMPLES_ROOT = resolve(ROOT, SAMPLES_DIR)
const OUT_DIR = resolve(SAMPLES_ROOT, 'local/out') // samples/local/ 은 gitignore
const KEY_RE = /^[\w-]+$/, FILE_RE = /^[\w.-]+(\/[\w.-]+)*$/
const DEFAULT_SCALES = [1, 0.5, 0.25]
const BUCKETS = [[0, 16, '<16'], [16, 32, '16–31'], [32, 64, '32–63'], [64, Infinity, '≥64']]
const TILE_BUCKETS = [[0, 1, '전체'], [1, 350, '<350'], [350, 700, '350–699'], [700, Infinity, '≥700']]
const MATCH_IOU = 0.3
const ANNOTATE = process.argv.includes('--annotate')
const SCORES = process.argv.includes('--scores')
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) ?? '').slice(7) // 샘플 키에 이 문자열이 든 것만

const labels = {}
for (const name of ['labels.json', 'labels.local.json']) {
  const p = resolve(ROOT, SAMPLES_DIR, name)
  if (!existsSync(p)) continue
  for (const [k, v] of Object.entries(JSON.parse(readFileSync(p, 'utf8')))) if (!k.startsWith('_')) labels[k] = v
}
// 라벨 값은 출력 파일명·samples/ 아래 경로·페이지 안 코드에 들어가므로 형식을 검사한다
const isBox = (b) => ['x', 'y', 'w', 'h'].every((p) => Number.isFinite(b?.[p]))
const samples = Object.entries(labels)
  .map(([key, v]) => {
    const s = { key, file: v.file ?? `${key}.jpg`, scales: v.scales ?? DEFAULT_SCALES, faces: v.faces, fp: v.fp ?? [] }
    const ok = KEY_RE.test(key) && FILE_RE.test(s.file) && !s.file.split('/').includes('..') && resolve(SAMPLES_ROOT, s.file).startsWith(SAMPLES_ROOT + sep)
      && Array.isArray(s.scales) && s.scales.every((x) => Number.isFinite(x) && x > 0)
      && Array.isArray(s.faces) && s.faces.every(isBox) && Array.isArray(s.fp) && s.fp.every(isBox)
    if (!ok) { console.error(`라벨 형식 오류: ${key}`); process.exit(1) }
    return s
  })
  .filter((s) => !ONLY || s.key.includes(ONLY))
  .filter((s) => {
    const ok = existsSync(resolve(ROOT, SAMPLES_DIR, s.file))
    if (!ok) console.log(`건너뜀: ${s.key} (${SAMPLES_DIR}/${s.file} 없음)`)
    return ok
  })
if (!samples.length) { console.error('평가할 샘플이 없다'); process.exit(1) }
if (ANNOTATE || SCORES) mkdirSync(OUT_DIR, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const up = (url) => fetch(url).then((r) => r.ok, () => false)

// 1. dev 서버 (이미 떠 있으면 재사용)
const kids = []
process.on('exit', () => kids.forEach((k) => k.kill()))
const base = `http://localhost:${DEV_PORT}/`
if (!(await up(base + 'editor-demo.html'))) {
  kids.push(spawn('npx', ['vite', '--port', String(DEV_PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' }))
  for (let i = 0; i < 100 && !(await up(base + 'editor-demo.html')); i++) await sleep(200)
}

// 2. headless Chrome (CPU/swiftshader — 교사 PC 최악 조건에 가깝다). 프로필은 매번 새 임시 폴더에 만들고 끝나면 지워 캐시에 사진이 남지 않게 한다
const profile = mkdtempSync(join(tmpdir(), 'pg-eval-chrome-'))
const rmProfile = () => { try { rmSync(profile, { recursive: true, force: true }) } catch { /* 이미 지워짐 */ } }
process.on('exit', rmProfile) // 비정상 종료용 — Chrome 이 아직 쓰는 중이면 일부가 남을 수 있어 정상 경로에선 아래 shutdown 이 기다렸다 지운다
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${profile}`, '--window-size=1280,900', '--use-gl=angle', '--use-angle=swiftshader', 'about:blank',
], { stdio: 'ignore' })
kids.push(chrome)
const shutdown = async () => {
  chrome.kill()
  await Promise.race([new Promise((r) => chrome.once('exit', r)), sleep(3000)])
  rmProfile()
}
let targets
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://localhost:${CDP_PORT}/json`)).json(); break } catch { await sleep(200) }
}
const page = targets?.find((t) => t.type === 'page')
if (!page) { console.error('headless Chrome 디버그 포트가 열리지 않았다'); process.exit(1) }
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let seq = 0; const pending = new Map()
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) } }
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails))
  return r.result.result.value
}
await send('Page.enable'); await send('Runtime.enable')
await send('Page.navigate', { url: base + 'editor-demo.html' })
for (let i = 0; i < 50 && !(await ev(`typeof customElements.get('photo-guard-editor')`).then((v) => v === 'function', () => false)); i++) await sleep(200)

// 샘플을 scale 배로 축소해 연다 — 고해상도 단체사진의 뒷줄(작은 얼굴)을 흉내 내는 용도.
// --scores 는 편집기 대신 detectFaces 를 직접 불러 탐지별 타일 크기(tile)까지 받는다 (load() 와 같은 전처리: EXIF 회전, 긴 변 ≤4096).
const loadSample = (file, scale) => ev(`(async () => {
  const r = await fetch(${JSON.stringify(`/${SAMPLES_DIR}/${file}`)})
  let blob = await r.blob()
  if (${JSON.stringify(scale)} !== 1) {
    const bmp = await createImageBitmap(blob)
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * ${JSON.stringify(scale)}); c.height = Math.round(bmp.height * ${JSON.stringify(scale)})
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.95))
  }
  const f = new File([blob], 'sample', { type: blob.type || 'image/jpeg' })
  if (${JSON.stringify(SCORES)}) {
    const { detectFaces } = await import('/src/editor/detect.ts')
    let bmp = await createImageBitmap(f, { imageOrientation: 'from-image' })
    const k = Math.min(1, 4096 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    const t0 = performance.now()
    const dets = await detectFaces(c)
    return { ms: Math.round(performance.now() - t0), w: c.width, h: c.height, faces: dets.map((d, i) => ({ id: i + 1, score: d.score, tile: d.tile ?? -1, verify: d.verify, ...d.box })) }
  }
  const t0 = performance.now()
  const d = await ed.load(f)
  return { ms: Math.round(performance.now() - t0), w: d.width, h: d.height, faces: d.faces.map((x) => ({ id: x.id, score: x.score, ...x.box })) }
})()`)

const iou = (a, b) => {
  const iw = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), ih = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (iw <= 0 || ih <= 0) return 0
  const i = iw * ih; return i / (a.w * a.h + b.w * b.h - i)
}
const bucketOf = (v, buckets) => (buckets.find(([lo, hi]) => v >= lo && v < hi) ?? [0, 0, '?'])[2]
const bucket = (b) => bucketOf(Math.min(b.w, b.h), BUCKETS)
const short = (b) => Math.round(Math.min(b.w, b.h))
const pct = (x) => Math.round(x * 100)
const scores = (ds) => ds.map((d) => pct(d.score)).sort((a, b) => b - a).join(' ')

await loadSample(samples[0].file, 1) // 워밍업: WASM·모델 로딩 시간은 제외
const rows = [], total = {}, dump = {}, hist = {}
for (const s of samples) for (const scale of s.scales) {
  const r = await loadSample(s.file, scale)
  const tag = s.key + (scale === 1 ? '' : `@${scale}`)
  dump[tag] = r
  const sc = (b) => ({ ...b, x: b.x * scale, y: b.y * scale, w: b.w * scale, h: b.h * scale })
  const gt = { faces: s.faces.map(sc), fp: s.fp.map(sc) }
  const matched = new Map() // 탐지 index → 라벨 index
  const hit = gt.faces.map((g, gi) => {
    let best = -1, bi = 0
    r.faces.forEach((d, i) => { const v = iou(g, d); if (v > bi && !matched.has(i)) { bi = v; best = i } })
    if (bi >= MATCH_IOU) { matched.set(best, gi); return true }
    return false
  })
  const tps = r.faces.filter((_, i) => matched.has(i))
  const fps = r.faces.filter((_, i) => !matched.has(i))
  const per = Object.fromEntries(BUCKETS.map(([, , k]) => [k, { hit: 0, n: 0 }]))
  gt.faces.forEach((g, i) => { const k = bucket(g); per[k].n++; if (hit[i]) per[k].hit++; total[k] ??= { hit: 0, n: 0 }; total[k].n++; if (hit[i]) total[k].hit++ })
  const missed = gt.faces.filter((_, i) => !hit[i]).map((g) => `${g.name ?? ''}(${short(g)}px)`).join(', ')
  rows.push({ tag, r, gt, per, tps, fps, missed })
  console.log(`\n### ${tag} — ${r.w}×${r.h}, 탐지 ${r.faces.length}개 (라벨 ${gt.faces.length}, 정탐 ${tps.length}), ${r.ms}ms`)
  console.log(`정탐 점수(%): ${scores(tps) || '–'}`)
  if (SCORES) console.log(`정탐 재검증(%): ${tps.map((d) => pct(d.verify ?? 0)).sort((a, b) => b - a).join(' ') || '–'}`)
  if (missed) console.log(`놓침: ${missed}`)
  if (fps.length) console.log(`오탐: ${fps.map((d) => `#${d.id} ${Math.round(d.x)},${Math.round(d.y)} ${short(d)}px ${pct(d.score)}%${SCORES ? ` 타일${d.tile}${d.verify != null ? ` 재검증${pct(d.verify)}%` : ''}` : ''}`).join(' | ')}`)

  if (SCORES) for (const d of r.faces) {
    const k = bucketOf(d.tile, TILE_BUCKETS)
    hist[k] ??= { tp: [], fp: [] }
    hist[k][matched.has(r.faces.indexOf(d)) ? 'tp' : 'fp'].push(pct(d.score))
  }

  if (ANNOTATE && scale === 1) {
    const png = await ev(`(async () => {
      const r = await fetch(${JSON.stringify(`/${SAMPLES_DIR}/${s.file}`)}); const bmp = await createImageBitmap(await r.blob(), { imageOrientation: 'from-image' })
      const k = Math.min(1, 4096 / Math.max(bmp.width, bmp.height))
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); const g = c.getContext('2d')
      g.drawImage(bmp, 0, 0, c.width, c.height); g.lineWidth = Math.max(2, Math.round(c.width / 800)); g.font = 'bold ' + Math.max(16, Math.round(c.width / 100)) + 'px sans-serif'
      for (const f of ${JSON.stringify(r.faces)}) { g.strokeStyle = '#0f0'; g.strokeRect(f.x, f.y, f.w, f.h); g.fillStyle = '#0f0'; g.fillText(f.id, f.x, f.y - 3) }
      for (const f of ${JSON.stringify(gt.faces)}) { g.strokeStyle = '#f00'; g.strokeRect(f.x, f.y, f.w, f.h); g.fillStyle = '#f00'; g.fillText(f.name ?? '', f.x, f.y + f.h + 16) }
      for (const f of ${JSON.stringify(gt.fp)}) { g.strokeStyle = '#ff0'; g.strokeRect(f.x, f.y, f.w, f.h) }
      return c.toDataURL('image/png').split(',')[1]
    })()`)
    writeFileSync(resolve(OUT_DIR, `${s.key}.png`), Buffer.from(png, 'base64'))
  }
}

console.log('\n| 샘플 | 정탐/라벨 | ' + BUCKETS.map(([, , k]) => k).join(' | ') + ' | 오탐 | 시간 |')
console.log('|---|---|' + BUCKETS.map(() => '---').join('|') + '|---|---|')
const cell = (p) => (p.n ? `${p.hit}/${p.n}` : '–')
for (const { tag, r, gt, per, tps, fps } of rows) {
  console.log(`| ${tag} | ${tps.length}/${gt.faces.length} | ${BUCKETS.map(([, , k]) => cell(per[k])).join(' | ')} | ${fps.length} | ${r.ms}ms |`)
}
const sum = (f) => rows.reduce((s, x) => s + f(x), 0)
const TP = sum((x) => x.tps.length), N = sum((x) => x.gt.faces.length), FP = sum((x) => x.fps.length), DET = sum((x) => x.r.faces.length)
console.log(`| **합계** | **${TP}/${N}** | ${BUCKETS.map(([, , k]) => cell(total[k] ?? { n: 0 })).join(' | ')} | ${FP} | ${sum((x) => x.r.ms)}ms |`)
console.log(`\n재현율 ${TP}/${N} = ${(100 * TP / N).toFixed(1)}%, 정밀도 ${TP}/${DET} = ${(100 * TP / DET).toFixed(1)}% (탐지 ${DET}, 오탐 ${FP})`)

if (SCORES) {
  console.log('\n타일 크기 구간별 점수(%) — 탐지별로 NMS 에서 살아남은(점수 최고) 인스턴스의 타일 기준')
  console.log('| 타일 | 정탐 n | 정탐 점수 (내림차순) | 오탐 n | 오탐 점수 |')
  console.log('|---|---|---|---|---|')
  for (const k of [...TILE_BUCKETS.map((b) => b[2]), ...Object.keys(hist).filter((k) => !TILE_BUCKETS.some((b) => b[2] === k))]) {
    const h = hist[k]; if (!h) continue
    const fmt = (a) => a.sort((x, y) => y - x).join(' ') || '–'
    console.log(`| ${k} | ${h.tp.length} | ${fmt(h.tp)} | ${h.fp.length} | ${fmt(h.fp)} |`)
  }
}
if (ANNOTATE || SCORES) writeFileSync(resolve(OUT_DIR, 'dets.json'), JSON.stringify(dump, null, 1))
ws.close()
await shutdown()
process.exit(0)
