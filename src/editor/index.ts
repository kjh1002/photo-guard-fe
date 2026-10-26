// <photo-guard-editor> — 브라우저 안에서만 동작하는 사진 가림 편집기 (프레임워크 의존 없음)
// 원본 사진·얼굴 좌표·가림 내용은 이 요소의 메모리에만 있고 서버로 보내지 않는다 (기획서 2.5).
import { detectFaces } from './detect.ts'
import { MIN_FACE_PX, clipBox, expandBox, mosaicBlockSize, nextFaceId, numberFaces, type Box } from './geometry.ts'
import { mosaic } from './mosaic.ts'
import { TEXT_DETECTION, detectTextRegions } from './text.ts'

export type { Box }
/** source: 'auto' = 자동 탐지, 'manual' = 교사가 직접 표시 (score 1) */
export interface Face { id: number; box: Box; score: number; source: 'auto' | 'manual' }
export interface Mask { id: string; box: Box; source: 'text-auto' | 'manual' }
export type Mode = 'individual' | 'group'
export type Tool = 'select' | 'mask' | 'face'
export interface ChangeDetail { revealed: number[]; masks: Mask[]; faces: Face[] }
export interface LoadResult { width: number; height: number; faces: Face[]; masks: Mask[]; textDetection: 'auto' | 'manual-only' }

const MAX_SIDE = 4096
const ACCEPT = ['image/jpeg', 'image/png']
const MIN_MASK_PX = 4

const CSS = `
:host { display:block; position:relative; overflow:hidden; background:#12100e; border-radius:14px; min-height:200px;
  touch-action:none; user-select:none; -webkit-user-select:none; font-family:inherit; }
canvas { display:block; width:100%; height:100%; }
:host([tool="mask"]) canvas, :host([tool="face"]) canvas { cursor:crosshair; }
:host([zoomed]) canvas { cursor:grab; }
.ov { position:absolute; inset:0; pointer-events:none; overflow:hidden; }
.ov > * { position:absolute; left:0; top:0; box-sizing:border-box; }
.ring { border:2px solid #1f8a55; border-radius:6px; box-shadow:0 0 0 1px rgba(0,0,0,.35); }
.badge { pointer-events:auto; transform:translate(-40%,-40%); display:inline-flex; align-items:stretch; height:26px;
  border-radius:999px; border:2px solid #fff; background:#4a453d; color:#fff; font:700 13px/1 inherit;
  box-shadow:0 1px 4px rgba(0,0,0,.45); white-space:nowrap; overflow:hidden; }
.badge button { cursor:pointer; display:inline-flex; align-items:center; gap:4px; min-width:26px; padding:0 6px; border:0;
  background:none; color:inherit; font:inherit; }
.badge button:focus-visible { outline:2px solid #f2c14e; outline-offset:-2px; }
.badge .rm { border-left:1px solid rgba(255,255,255,.4); padding:0 7px; font-weight:400; font-size:12px; }
:host([tool="mask"]) .badge .rm { display:none; }
.badge.on { background:#1f8a55; border-color:#5ccf8e; }
.badge span { font-weight:500; font-size:11px; }
.mask { border:2px dashed #f2c14e; }
.mask.auto { border-color:#6cc5b3; }
.mask button { pointer-events:auto; cursor:pointer; position:absolute; right:-11px; top:-11px; width:22px; height:22px; padding:0;
  border-radius:50%; border:1px solid #f2c14e; background:#12100e; color:#fff; font:700 12px/1 inherit; }
.mask button:focus-visible { outline:2px solid #fff; }
.drag { border:2px dashed #f2c14e; background:rgba(242,193,78,.18); display:none; }
`

export class PhotoGuardEditor extends HTMLElement {
  static readonly observedAttributes = ['tool']

  // 작업 이미지(원본 픽셀, 긴 변 ≤ 4096)와 가림 반영본(화면·내보내기 공통 원본)
  readonly #work = document.createElement('canvas')
  readonly #view = document.createElement('canvas')
  readonly #screen = document.createElement('canvas')
  readonly #ov = document.createElement('div')
  readonly #drag = document.createElement('div')
  readonly #ro = new ResizeObserver(() => this.#render())

  #faces: Face[] = []
  #masks: Mask[] = []
  #revealed = new Set<number>()
  #tool: Tool = 'select'
  #zoom = 1
  #pan = { x: 0, y: 0 }
  #maskSeq = 0
  #loaded = false
  // 포인터 상태 (드래그·핀치)
  #ptrs = new Map<number, { x: number; y: number }>()
  #down: { x: number; y: number; pan: { x: number; y: number }; moved: boolean } | null = null
  #pinchDist = 0

  constructor() {
    super()
    const root = this.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = CSS
    this.#ov.className = 'ov'
    this.#drag.className = 'drag'
    this.#ov.append(this.#drag)
    root.append(style, this.#screen, this.#ov)

    this.#screen.addEventListener('pointerdown', this.#onDown)
    this.#screen.addEventListener('pointermove', this.#onMove)
    this.#screen.addEventListener('pointerup', this.#onUp)
    this.#screen.addEventListener('pointercancel', this.#onUp)
    this.#screen.addEventListener('wheel', this.#onWheel, { passive: false })
  }

  connectedCallback() { this.#ro.observe(this); this.#render() }
  disconnectedCallback() { this.#ro.disconnect() }
  attributeChangedCallback(_name: string, _old: string | null, value: string | null) {
    this.#tool = value === 'mask' || value === 'face' ? value : 'select'
  }

  // ---------- 공개 API ----------

  get faces(): readonly Face[] { return this.#faces }
  get masks(): readonly Mask[] { return this.#masks }
  get revealed(): ReadonlySet<number> { return this.#revealed }

  get tool() { return this.#tool }
  set tool(v: Tool) { this.setAttribute('tool', v) }

  get zoom() { return this.#zoom }
  set zoom(v: number) { this.#setZoom(v); this.#render() }

  async load(file: File): Promise<LoadResult> {
    try {
      if (!ACCEPT.includes(file.type)) throw new Error('JPEG 또는 PNG 사진만 열 수 있어요.')
      let bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
        .catch(() => { throw new Error('사진을 열 수 없어요. 파일이 손상되었거나 지원하지 않는 형식이에요.') })
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
      if (k < 1) {
        const small = await createImageBitmap(bmp, {
          resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: 'high',
        })
        bmp.close(); bmp = small
      }
      this.reset()
      this.#work.width = this.#view.width = bmp.width
      this.#work.height = this.#view.height = bmp.height
      this.#work.getContext('2d')!.drawImage(bmp, 0, 0)
      bmp.close()
      this.#loaded = true
      this.#applyMasks(); this.#render() // 탐지 중에도 사진은 보이게

      const found = await detectFaces(this.#work)
        .catch(() => { throw new Error('얼굴 찾기 기능을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.') })
      this.#faces = numberFaces(found).map(({ id, box, score }) => ({ id, box, score, source: 'auto' as const }))
      this.#masks = (await detectTextRegions(this.#work)).map((box) => ({ id: this.#nextMaskId(), box, source: 'text-auto' as const }))
      this.#applyMasks(); this.#rebuildOverlay(); this.#render()

      const detail: LoadResult = {
        width: this.#work.width, height: this.#work.height,
        faces: [...this.#faces], masks: [...this.#masks], textDetection: TEXT_DETECTION,
      }
      this.dispatchEvent(new CustomEvent('ready', { detail }))
      return detail
    } catch (e) {
      const message = e instanceof Error ? e.message : '알 수 없는 오류가 났어요.'
      this.dispatchEvent(new CustomEvent('error', { detail: { message } }))
      throw e
    }
  }

  setRevealed(ids: Iterable<number>): void {
    const known = new Set(this.#faces.map((f) => f.id))
    this.#revealed = new Set([...ids].filter((id) => known.has(id)))
    this.#commit()
  }

  addMask(box: Box): string {
    const id = this.#nextMaskId()
    this.#masks = [...this.#masks, { id, box: clipBox(box, this.#work.width, this.#work.height), source: 'manual' }]
    this.#commit()
    return id
  }

  removeMask(id: string): void {
    this.#masks = this.#masks.filter((m) => m.id !== id)
    this.#commit()
  }

  /**
   * 놓친 얼굴을 직접 표시한다. 자동 탐지 얼굴과 같이 기본으로 가려지고 번호(기존 최대 id + 1)가 붙는다.
   * 이미지 범위로 자른 뒤 한 변이 MIN_FACE_PX(12px) 미만이면 추가하지 않고 -1을 돌려준다.
   */
  addFace(box: Box): number {
    const b = clipBox(box, this.#work.width, this.#work.height)
    if (b.w < MIN_FACE_PX || b.h < MIN_FACE_PX) return -1
    const id = nextFaceId(this.#faces)
    this.#faces = [...this.#faces, { id, box: b, score: 1, source: 'manual' }]
    this.#commit()
    return id
  }

  /** 잘못 잡힌 얼굴 번호를 지운다. 그 영역은 더 이상 가리거나 번호를 붙이지 않는다 */
  removeFace(id: number): void {
    this.#faces = this.#faces.filter((f) => f.id !== id)
    this.#revealed.delete(id)
    this.#commit()
  }

  /** 가림이 픽셀에 반영된 JPEG. 배지 없음, canvas.toBlob 이라 EXIF/GPS 없음 */
  exportJpeg(): Promise<Blob> {
    if (!this.#loaded) return Promise.reject(new Error('사진을 먼저 열어 주세요.'))
    return new Promise((resolve, reject) =>
      this.#view.toBlob((b) => (b ? resolve(b) : reject(new Error('사진을 내보내지 못했어요.'))), 'image/jpeg', 0.92),
    )
  }

  /** 사진·얼굴·가림 상태를 모두 비우고 픽셀 메모리를 놓는다 */
  reset(): void {
    this.#loaded = false
    this.#work.width = this.#work.height = this.#view.width = this.#view.height = 0
    this.#faces = []; this.#masks = []; this.#revealed = new Set()
    this.#zoom = 1; this.#pan = { x: 0, y: 0 }
    this.#rebuildOverlay(); this.#render()
  }

  // ---------- 내부 ----------

  #nextMaskId() { return `m${++this.#maskSeq}` }

  #commit() {
    this.#applyMasks(); this.#rebuildOverlay(); this.#render()
    const detail: ChangeDetail = { revealed: [...this.#revealed], masks: [...this.#masks], faces: [...this.#faces] }
    this.dispatchEvent(new CustomEvent('change', { detail }))
  }

  /** #work(원본 픽셀) → #view(가림 반영). 화면과 내보내기가 같은 캔버스를 쓴다 */
  #applyMasks() {
    if (!this.#loaded) return
    const W = this.#work.width, H = this.#work.height
    const ctx = this.#view.getContext('2d')!
    ctx.drawImage(this.#work, 0, 0)
    for (const f of this.#faces) {
      if (this.#revealed.has(f.id)) continue
      const box = clipBox(expandBox(f.box), W, H)
      mosaic(ctx, this.#work, box, mosaicBlockSize(box), true)
    }
    for (const m of this.#masks) mosaic(ctx, this.#work, m.box, mosaicBlockSize(m.box), false)
  }

  /** 얼굴 배지·보임 테두리·수동 가림 외곽선 DOM을 다시 만든다 (위치는 #render가 잡음).
   *  화면에 보이는 번호는 목록 순서(1..n)다 — 얼굴을 지우면 뒤 번호가 당겨진다. id는 아이 배정·보여줌을 잇는 내부 키라 바뀌지 않는다. */
  #rebuildOverlay() {
    this.#ov.replaceChildren(this.#drag)
    this.#faces.forEach((f, i) => {
      const n = i + 1
      const on = this.#revealed.has(f.id)
      if (on) {
        const ring = document.createElement('div')
        ring.className = 'ring'; ring.dataset.face = String(f.id)
        this.#ov.append(ring)
      }
      const b = document.createElement('div')
      b.className = on ? 'badge on' : 'badge'; b.dataset.badge = String(f.id)
      const num = document.createElement('button')
      num.type = 'button'; num.textContent = String(n)
      num.setAttribute('aria-label', `얼굴 ${n}번${on ? ' (보여줌)' : ' (가림)'}`)
      if (on) { const s = document.createElement('span'); s.textContent = '보여줌'; num.append(s) }
      num.addEventListener('click', () => this.dispatchEvent(new CustomEvent('face-click', { detail: { id: f.id } })))
      // ✕: 얼굴 아님 → 번호 지우기 (mask 도구에서는 CSS로 숨김)
      const rm = document.createElement('button')
      rm.type = 'button'; rm.className = 'rm'; rm.textContent = '✕'; rm.setAttribute('aria-label', `얼굴 ${n}번 지우기 (얼굴 아님)`)
      rm.addEventListener('click', () => this.removeFace(f.id))
      b.append(num, rm)
      this.#ov.append(b)
    })
    for (const m of this.#masks) {
      const d = document.createElement('div')
      d.className = m.source === 'text-auto' ? 'mask auto' : 'mask'; d.dataset.mask = m.id
      const x = document.createElement('button')
      x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', '이 가림 지우기')
      x.addEventListener('click', () => this.removeMask(m.id))
      d.append(x)
      this.#ov.append(d)
    }
  }

  /** 화면 좌표계: 이미지 px → css px 배율 s, 좌상단 오프셋 (ox, oy) */
  #geom() {
    const cw = this.clientWidth, ch = this.clientHeight
    const W = this.#work.width, H = this.#work.height
    if (!W || !H || !cw || !ch) return null
    const s = Math.min(cw / W, ch / H) * this.#zoom
    const dw = W * s, dh = H * s
    // 확대했을 때만 이동 가능, 빈 여백이 생기지 않게 제한
    const mx = Math.max(0, (dw - cw) / 2), my = Math.max(0, (dh - ch) / 2)
    this.#pan.x = Math.min(mx, Math.max(-mx, this.#pan.x))
    this.#pan.y = Math.min(my, Math.max(-my, this.#pan.y))
    return { s, ox: (cw - dw) / 2 + this.#pan.x, oy: (ch - dh) / 2 + this.#pan.y, cw, ch }
  }

  #render() {
    const dpr = window.devicePixelRatio || 1
    const cw = this.clientWidth, ch = this.clientHeight
    if (this.#screen.width !== Math.round(cw * dpr) || this.#screen.height !== Math.round(ch * dpr)) {
      this.#screen.width = Math.round(cw * dpr); this.#screen.height = Math.round(ch * dpr)
    }
    const ctx = this.#screen.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, cw, ch)
    const g = this.#geom()
    this.toggleAttribute('zoomed', this.#zoom > 1)
    if (!g) return
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(this.#view, g.ox, g.oy, this.#work.width * g.s, this.#work.height * g.s)

    const place = (el: HTMLElement, b: Box) => {
      el.style.transform = `translate(${g.ox + b.x * g.s}px, ${g.oy + b.y * g.s}px)`
      el.style.width = `${b.w * g.s}px`; el.style.height = `${b.h * g.s}px`
    }
    for (const el of this.#ov.children as Iterable<HTMLElement>) {
      const { face, badge, mask } = el.dataset
      if (face) { const f = this.#faces.find((x) => x.id === +face); if (f) place(el, f.box) }
      else if (badge) {
        const f = this.#faces.find((x) => x.id === +badge)
        if (f) el.style.transform = `translate(${g.ox + f.box.x * g.s}px, ${g.oy + f.box.y * g.s}px) translate(-40%,-40%)`
      } else if (mask) { const m = this.#masks.find((x) => x.id === mask); if (m) place(el, m.box) }
    }
  }

  #setZoom(z: number, at?: { x: number; y: number }) {
    const next = Math.min(4, Math.max(1, z))
    const g = this.#geom()
    if (g && at) {
      // 커서 아래 이미지 지점이 그대로 있도록 pan 보정
      const px = (at.x - g.ox) / g.s, py = (at.y - g.oy) / g.s
      const s2 = (g.s / this.#zoom) * next
      this.#pan.x = at.x - px * s2 - (g.cw - this.#work.width * s2) / 2
      this.#pan.y = at.y - py * s2 - (g.ch - this.#work.height * s2) / 2
    }
    this.#zoom = next
  }

  #local(e: PointerEvent | WheelEvent) {
    const r = this.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  #toImage(p: { x: number; y: number }) {
    const g = this.#geom()
    return g ? { x: (p.x - g.ox) / g.s, y: (p.y - g.oy) / g.s } : p
  }

  #onDown = (e: PointerEvent) => {
    if (!this.#loaded) return
    this.#screen.setPointerCapture(e.pointerId)
    const p = this.#local(e)
    this.#ptrs.set(e.pointerId, p)
    if (this.#ptrs.size === 2) {
      const [a, b] = [...this.#ptrs.values()]
      this.#pinchDist = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      this.#down = null; this.#drag.style.display = 'none'
      return
    }
    this.#down = { x: p.x, y: p.y, pan: { ...this.#pan }, moved: false }
    if (this.#tool !== 'select') this.#drag.style.display = 'block'
  }

  #onMove = (e: PointerEvent) => {
    if (!this.#ptrs.has(e.pointerId)) return
    const p = this.#local(e)
    this.#ptrs.set(e.pointerId, p)
    if (this.#ptrs.size === 2) {
      const [a, b] = [...this.#ptrs.values()]
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      if (this.#pinchDist > 0) this.#setZoom(this.#zoom * (d / this.#pinchDist), { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 })
      this.#pinchDist = d
      this.#render()
      return
    }
    const d = this.#down
    if (!d) return
    if (Math.hypot(p.x - d.x, p.y - d.y) > 3) d.moved = true
    if (this.#tool !== 'select') {
      const x = Math.min(d.x, p.x), y = Math.min(d.y, p.y)
      this.#drag.style.transform = `translate(${x}px, ${y}px)`
      this.#drag.style.width = `${Math.abs(p.x - d.x)}px`; this.#drag.style.height = `${Math.abs(p.y - d.y)}px`
    } else if (this.#zoom > 1) {
      this.#pan = { x: d.pan.x + (p.x - d.x), y: d.pan.y + (p.y - d.y) }
      this.#render()
    }
  }

  #onUp = (e: PointerEvent) => {
    this.#ptrs.delete(e.pointerId)
    this.#pinchDist = 0
    const d = this.#down
    this.#down = null
    this.#drag.style.display = 'none'
    if (!d) return
    const p = this.#local(e)
    if (this.#tool !== 'select') {
      const a = this.#toImage(d), b = this.#toImage(p)
      const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
      if (this.#tool === 'face') this.addFace(box) // 너무 작으면 addFace가 -1로 거른다
      else if (box.w >= MIN_MASK_PX && box.h >= MIN_MASK_PX) this.addMask(box)
    } else if (!d.moved) {
      // 얼굴 영역을 직접 눌러도 배지를 누른 것과 같이 처리
      const q = this.#toImage(p)
      const hit = this.#faces.find((f) => q.x >= f.box.x && q.x <= f.box.x + f.box.w && q.y >= f.box.y && q.y <= f.box.y + f.box.h)
      if (hit) this.dispatchEvent(new CustomEvent('face-click', { detail: { id: hit.id } }))
    }
  }

  #onWheel = (e: WheelEvent) => {
    if (!this.#loaded) return
    e.preventDefault()
    this.#setZoom(this.#zoom * Math.exp(-e.deltaY * 0.002), this.#local(e))
    this.#render()
  }
}

if (!customElements.get('photo-guard-editor')) customElements.define('photo-guard-editor', PhotoGuardEditor)

declare global {
  interface HTMLElementTagNameMap { 'photo-guard-editor': PhotoGuardEditor }
}
