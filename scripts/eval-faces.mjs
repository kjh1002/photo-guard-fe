// 얼굴 탐지 평가 하네스: dev 서버 + headless Chrome(CDP)으로 실제 편집기 load()를 돌려 샘플별
// 탐지 수·크기 분포·시간·라벨(docs/prototype/samples/labels.json) 대비 재현율/오탐을 마크다운 표로 찍는다.
//   node scripts/eval-faces.mjs            # 표 출력
//   node scripts/eval-faces.mjs --annotate # /tmp/pg-eval-sampleN.png 에 박스 그린 그림도 저장 (라벨링용)
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DEV_PORT = 5199, CDP_PORT = 9444
const BUCKETS = [[0, 16, '<16'], [16, 32, '16–31'], [32, 64, '32–63'], [64, Infinity, '≥64']]
const MATCH_IOU = 0.3
const ANNOTATE = process.argv.includes('--annotate')
const labels = JSON.parse(readFileSync(resolve(ROOT, 'docs/prototype/samples/labels.json'), 'utf8'))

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

// 2. headless Chrome (CPU/swiftshader — 교사 PC 최악 조건에 가깝다)
kids.push(spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--no-default-browser-check',
  '--user-data-dir=/tmp/pg-eval-chrome', '--window-size=1280,900', '--use-gl=angle', '--use-angle=swiftshader', 'about:blank',
], { stdio: 'ignore' }))
let targets
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://localhost:${CDP_PORT}/json`)).json(); break } catch { await sleep(200) }
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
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

// 샘플을 scale 배로 축소해 연다 — 고해상도 단체사진의 뒷줄(작은 얼굴)을 흉내 내는 용도
const loadSample = (n, scale = 1) => ev(`(async () => {
  const r = await fetch('/docs/prototype/samples/sample${n}.jpg')
  let blob = await r.blob()
  if (${scale} !== 1) {
    const bmp = await createImageBitmap(blob)
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * ${scale}); c.height = Math.round(bmp.height * ${scale})
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.95))
  }
  const f = new File([blob], 'sample.jpg', { type: 'image/jpeg' })
  const t0 = performance.now()
  const d = await ed.load(f)
  return { ms: Math.round(performance.now() - t0), w: d.width, h: d.height, faces: d.faces.map((x) => ({ id: x.id, score: x.score, ...x.box })) }
})()`)

const iou = (a, b) => {
  const iw = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), ih = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (iw <= 0 || ih <= 0) return 0
  const i = iw * ih; return i / (a.w * a.h + b.w * b.h - i)
}
const bucket = (b) => BUCKETS.find(([lo, hi]) => Math.min(b.w, b.h) >= lo && Math.min(b.w, b.h) < hi)[2]
const short = (b) => Math.round(Math.min(b.w, b.h))

await loadSample(1) // 워밍업: WASM·모델 로딩 시간은 제외
const SCALES = [1, 0.5, 0.25]
const rows = [], total = {}, dump = {}
for (const n of [1, 2, 3]) for (const scale of SCALES) {
  const r = await loadSample(n, scale)
  dump[`sample${n}@${scale}`] = r
  const sc = (b) => ({ ...b, x: b.x * scale, y: b.y * scale, w: b.w * scale, h: b.h * scale })
  const gt = { faces: labels[`sample${n}`].faces.map(sc), fp: (labels[`sample${n}`].fp ?? []).map(sc) }
  const tag = `sample${n}` + (scale === 1 ? '' : `@${scale}`)
  const matched = new Set()
  const hit = gt.faces.map((g) => {
    let best = -1, bi = 0
    r.faces.forEach((d, i) => { const v = iou(g, d); if (v > bi && !matched.has(i)) { bi = v; best = i } })
    if (bi >= MATCH_IOU) { matched.add(best); return true }
    return false
  })
  const fps = r.faces.filter((_, i) => !matched.has(i))
  const per = Object.fromEntries(BUCKETS.map(([, , k]) => [k, { hit: 0, n: 0 }]))
  gt.faces.forEach((g, i) => { const k = bucket(g); per[k].n++; if (hit[i]) per[k].hit++ ; total[k] ??= { hit: 0, n: 0 }; total[k].n++; if (hit[i]) total[k].hit++ })
  const sizes = r.faces.map((d) => short(d)).sort((a, b) => a - b).join(' ')
  const missed = gt.faces.filter((_, i) => !hit[i]).map((g) => `${g.name ?? ''}(${short(g)}px)`).join(', ')
  rows.push({ tag, r, gt, per, fps, missed })
  console.log(`\n### ${tag} — ${r.w}×${r.h}, 탐지 ${r.faces.length}개 (라벨 ${gt.faces.length}), ${r.ms}ms`)
  console.log(`탐지 박스 짧은 변(px): ${sizes}`)
  if (missed) console.log(`놓침: ${missed}`)
  if (fps.length) console.log(`오탐: ${fps.map((d) => `#${d.id} ${Math.round(d.x)},${Math.round(d.y)} ${short(d)}px ${Math.round(d.score * 100)}%`).join(' | ')}`)

  if (ANNOTATE && scale === 1) {
    const png = await ev(`(async () => {
      const r = await fetch('/docs/prototype/samples/sample${n}.jpg'); const bmp = await createImageBitmap(await r.blob())
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d')
      g.drawImage(bmp, 0, 0); g.lineWidth = 2; g.font = 'bold 16px sans-serif'
      for (const f of ${JSON.stringify(r.faces)}) { g.strokeStyle = '#0f0'; g.strokeRect(f.x, f.y, f.w, f.h); g.fillStyle = '#0f0'; g.fillText(f.id, f.x, f.y - 3) }
      for (const f of ${JSON.stringify(gt.faces)}) { g.strokeStyle = '#f00'; g.strokeRect(f.x, f.y, f.w, f.h); g.fillStyle = '#f00'; g.fillText(f.name ?? '', f.x, f.y + f.h + 16) }
      for (const f of ${JSON.stringify(gt.fp ?? [])}) { g.strokeStyle = '#ff0'; g.strokeRect(f.x, f.y, f.w, f.h) }
      return c.toDataURL('image/png').split(',')[1]
    })()`)
    writeFileSync(`/tmp/pg-eval-sample${n}.png`, Buffer.from(png, 'base64'))
  }
}

console.log('\n| 샘플 | 탐지/라벨 | ' + BUCKETS.map(([, , k]) => k).join(' | ') + ' | 오탐 | 시간 |')
console.log('|---|---|' + BUCKETS.map(() => '---').join('|') + '|---|---|')
const cell = (p) => (p.n ? `${p.hit}/${p.n}` : '–')
for (const { tag, r, gt, per, fps } of rows) {
  console.log(`| ${tag} | ${r.faces.length}/${gt.faces.length} | ${BUCKETS.map(([, , k]) => cell(per[k])).join(' | ')} | ${fps.length} | ${r.ms}ms |`)
}
console.log(`| **합계** | ${rows.reduce((s, x) => s + x.r.faces.length, 0)}/${rows.reduce((s, x) => s + x.gt.faces.length, 0)} | ${BUCKETS.map(([, , k]) => cell(total[k] ?? { n: 0 })).join(' | ')} | ${rows.reduce((s, x) => s + x.fps.length, 0)} | ${rows.reduce((s, x) => s + x.r.ms, 0)}ms |`)
if (ANNOTATE) writeFileSync('/tmp/pg-eval-dets.json', JSON.stringify(dump, null, 1))
ws.close()
process.exit(0)
