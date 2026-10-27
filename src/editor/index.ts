// <photo-guard-editor> — 브라우저 안에서만 동작하는 사진 가림 편집기 (프레임워크 의존 없음)
// 원본 사진·얼굴 좌표·가림 내용은 이 요소의 메모리에만 있고 서버로 보내지 않는다 (기획서 2.5).
import { detectFaces } from './detect.ts'
import { MIN_FACE_PX, clipBox, expandBox, mosaicBlockSize, nextFaceId, numberFaces, type Box } from './geometry.ts'
import { blur, canBlur, fill, mosaic } from './mosaic.ts'
import { TEXT_DETECTION, detectTextRegions } from './text.ts'

export type { Box }
/** source: 'auto' = 자동 탐지, 'manual' = 교사가 직접 표시 (score 1) */
/** exact: 선생님이 손잡이로 크기를 바꾼 뒤에는 box 그대로 가린다 (자동 확장 없음) */
export interface Face { id: number; box: Box; score: number; source: 'auto' | 'manual'; exact?: boolean; effect?: FaceEffect }
/** 얼굴을 가리는 방식. level 0~10, 5가 기본. 어떤 값이어도 알아볼 수 없을 만큼은 가린다 (#paintFace의 하한) */
export interface FaceEffect { kind: 'mosaic' | 'blur' | 'color'; level: number; color?: string }
export const DEFAULT_EFFECT: FaceEffect = { kind: 'mosaic', level: 5 }
const FILL_COLOR = '#9da3ba'
const HEX = /^#[0-9a-f]{6}$/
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
.fbox { pointer-events:auto; border:1px solid rgba(255,255,255,.35); cursor:pointer; transition:border-color .12s, box-shadow .12s; }
.fbox:hover, .fbox:focus-within, .fbox.hv { border-color:#5c59f3; }
.fbox.on { border-color:rgba(255,255,255,.95); border-width:2px; }
.fbox .peek { position:absolute; inset:0; width:100%; height:100%; display:block; pointer-events:none; }
:host([readonly]) .fbox.hl { cursor:pointer; }
.fbox.hl { border:2px solid #5c59f3; box-shadow:none; cursor:move; }
.fbox .h { display:none; position:absolute; width:10px; height:10px; box-sizing:border-box; background:#fff; border:1.5px solid #5c59f3; touch-action:none; }
.fbox.hl .h { display:block; }
:host([readonly]) .fbox .h { display:none; }
.h.tl { left:-6px; top:-6px; cursor:nwse-resize; } .h.tc { left:50%; top:-6px; margin-left:-5px; cursor:ns-resize; } .h.tr { right:-6px; top:-6px; cursor:nesw-resize; }
.h.ml { left:-6px; top:50%; margin-top:-5px; cursor:ew-resize; } .h.mr { right:-6px; top:50%; margin-top:-5px; cursor:ew-resize; }
.h.bl { left:-6px; bottom:-6px; cursor:nesw-resize; } .h.bc { left:50%; bottom:-6px; margin-left:-5px; cursor:ns-resize; } .h.br { right:-6px; bottom:-6px; cursor:nwse-resize; }
:host([tool="mask"]) .fbox, :host([tool="face"]) .fbox { pointer-events:none; }
  background:none; color:inherit; font:inherit; }
.mask { border:2px dashed #f2c14e; }
.mask.auto { border-color:#6cc5b3; }
.mask button { pointer-events:auto; cursor:pointer; position:absolute; right:-11px; top:-11px; width:22px; height:22px; padding:0;
  border-radius:50%; border:1px solid #f2c14e; background:#12100e; color:#fff; font:700 12px/1 inherit; }
.mask button:focus-visible { outline:2px solid #fff; }
.drag { border:2px dashed #f2c14e; background:rgba(242,193,78,.18); display:none; }
:host([tool="face"]) .drag { border-radius:50%; }
`

export class PhotoGuardEditor extends HTMLElement {
  static readonly observedAttributes = ['tool', 'readonly']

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
  #hl: number | null = null
  #hv: number | null = null
  #peek: number | null = null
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
  attributeChangedCallback(name: string, _old: string | null, value: string | null) {
    if (name === 'tool') this.#tool = value === 'mask' || value === 'face' ? value : 'select'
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

  /** 얼굴 하나의 가리는 방식·강도를 바꾼다 */
  setFaceEffect(id: number, effect: FaceEffect): void {
    const level = Math.min(10, Math.max(0, Math.round(effect.level)))
    const color = effect.color?.toLowerCase()
    const next: FaceEffect = color && HEX.test(color) ? { kind: effect.kind, level, color } : { kind: effect.kind, level }
    this.#faces = this.#faces.map((f) => (f.id === id ? { ...f, effect: next } : f))
    this.#commit()
  }

  /** 목록에서 고른 얼굴을 사진 위에서 선택 상태(인디고·손잡이)로 보여 준다. null이면 해제 */
  setHighlight(id: number | null): void {
    this.#hl = id
    for (const el of this.#ov.children as Iterable<HTMLElement>) {
      if (el.dataset.face) el.classList.toggle('hl', +el.dataset.face === id)
    }
  }

  /** 목록에서 고른 얼굴의 원본을 사진 위에 잠시 보여 준다(화면 전용, 내보내기 캔버스에는 닿지 않음). null이면 해제 */
  setPeek(id: number | null): void {
    if (this.#peek === id) return
    this.#peek = id
    this.#rebuildOverlay(); this.#render()
  }

  /** 목록에서 마우스를 올린 얼굴을 사진 위 호버와 같은 모양으로 보여 준다. null이면 해제 */
  setHover(id: number | null): void {
    this.#hv = id
    for (const el of this.#ov.children as Iterable<HTMLElement>) {
      if (el.dataset.face) el.classList.toggle('hv', +el.dataset.face === id)
    }
  }

  /** 얼굴 영역을 원본 픽셀에서 정사각형으로 잘라 낸 작은 미리보기(data URL). 목록에서 누구인지 알아보는 용도 */
  faceImage(id: number, size = 80): string | null {
    const f = this.#faces.find((x) => x.id === id)
    if (!f || !this.#loaded) return null
    const b = clipBox(expandBox(f.box, 0.15), this.#work.width, this.#work.height)
    const side = Math.max(b.w, b.h)
    const c = document.createElement('canvas')
    c.width = c.height = size
    c.getContext('2d')!.drawImage(this.#work, b.x + (b.w - side) / 2, b.y + (b.h - side) / 2, side, side, 0, 0, size, size)
    return c.toDataURL('image/jpeg', 0.85)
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
    this.#faces = []; this.#masks = []; this.#revealed = new Set(); this.#hl = null; this.#peek = null
    this.#pan = { x: 0, y: 0 }
    this.#setZoom(1)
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
    const ctx = this.#view.getContext('2d')!
    ctx.drawImage(this.#work, 0, 0)
    for (const f of this.#faces) {
      if (!this.#revealed.has(f.id)) this.#paintFace(ctx, f)
    }
    for (const m of this.#masks) mosaic(ctx, this.#work, m.box, mosaicBlockSize(m.box), false)
  }

  /** 얼굴 배지·보임 테두리·수동 가림 외곽선 DOM을 다시 만든다 (위치는 #render가 잡음).
   *  화면에 보이는 번호는 목록 순서(1..n)다 — 얼굴을 지우면 뒤 번호가 당겨진다. id는 아이 배정·보여줌을 잇는 내부 키라 바뀌지 않는다. */
  #rebuildOverlay() {
    this.#ov.replaceChildren(this.#drag)
    for (const f of this.#faces) {
      const on = this.#revealed.has(f.id)
      const box = document.createElement('div')
      box.className = `fbox${on ? ' on' : ''}${f.id === this.#hv ? ' hv' : ''}${f.id === this.#hl ? ' hl' : ''}`; box.dataset.face = String(f.id)
      box.setAttribute('role', 'button'); box.tabIndex = 0
      box.setAttribute('aria-label', `얼굴${on ? ' (보여줌)' : ' (가림)'}`)
      const pick = () => this.dispatchEvent(new CustomEvent('face-click', { detail: { id: f.id } }))
      let dragged = false
      box.addEventListener('pointerdown', (e) => { dragged = false; if (e.target === box && box.classList.contains('hl')) this.#startMove(e, f.id, box, () => { dragged = true }) })
      box.addEventListener('click', (e) => { if (e.target === box && !dragged) pick() })
      box.addEventListener('keydown', (e) => {
        if (e.target !== box) return
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick() }
        else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); this.removeFace(f.id) }
      })
      if (f.id === this.#peek && this.#loaded) {
        const b = this.#maskBox(f)
        const c = document.createElement('canvas'); c.className = 'peek'
        c.width = Math.max(1, Math.round(b.w)); c.height = Math.max(1, Math.round(b.h))
        c.getContext('2d')!.drawImage(this.#work, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height)
        box.append(c)
      }
      for (const pos of ['tl', 'tc', 'tr', 'ml', 'mr', 'bl', 'bc', 'br']) {
        const h = document.createElement('i'); h.className = `h ${pos}`
        h.addEventListener('pointerdown', (e) => this.#startResize(e, f.id, pos, h))
        box.append(h)
      }
      this.#ov.append(box)
    }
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

  /** 얼굴 하나를 효과대로 가린다. 강도를 낮춰도 블록은 변의 1/10·8px, 흐림 반지름은 변의 1/12 아래로 내려가지 않는다 */
  #paintFace(ctx: CanvasRenderingContext2D, f: Face) {
    const box = this.#maskBox(f)
    const ef = f.effect ?? DEFAULT_EFFECT
    const side = Math.max(box.w, box.h)
    if (ef.kind === 'color') fill(ctx, box, ef.color ?? FILL_COLOR)
    else if (ef.kind === 'blur' && canBlur(ctx)) blur(ctx, this.#work, box, Math.max(side / 12, (side * ef.level) / 40))
    else mosaic(ctx, this.#work, box, Math.max(8, Math.ceil(side / 10), Math.round((mosaicBlockSize(box) * ef.level) / 5)), true)
  }

  /** 실제로 가려지는 영역: 자동 얼굴은 탐지 상자를 넓힌 것, 직접 표시했거나 크기를 바꾼 얼굴은 상자 그대로 */
  #maskBox(f: Face): Box {
    return clipBox(f.source === 'manual' || f.exact ? f.box : expandBox(f.box), this.#work.width, this.#work.height)
  }

  /** 선택한 얼굴을 끌어 가리는 영역을 옮긴다. 3px 이상 움직였을 때만 이동으로 치고, 놓을 때 모자이크를 다시 그린다 */
  #startMove(e: PointerEvent, id: number, el: HTMLElement, onDrag: () => void) {
    const f = this.#faces.find((x) => x.id === id)
    if (!f || this.#tool !== 'select' || this.hasAttribute('readonly')) return
    e.preventDefault(); e.stopPropagation()
    el.setPointerCapture(e.pointerId)
    const base = this.#maskBox(f)
    const origin = this.#local(e)
    const start = this.#toImage(origin)
    const W = this.#work.width, H = this.#work.height
    let moved = false
    const apply = (ev: PointerEvent) => {
      const q = this.#local(ev)
      if (!moved && Math.hypot(q.x - origin.x, q.y - origin.y) < 3) return
      moved = true; onDrag()
      const p = this.#toImage(q)
      const x = Math.min(Math.max(0, base.x + p.x - start.x), W - base.w)
      const y = Math.min(Math.max(0, base.y + p.y - start.y), H - base.h)
      this.#faces = this.#faces.map((x2) => (x2.id === id ? { ...x2, box: { ...base, x, y }, exact: true } : x2))
      this.#render()
    }
    const stop = () => {
      el.removeEventListener('pointermove', apply)
      el.removeEventListener('pointerup', stop)
      el.removeEventListener('pointercancel', stop)
      if (moved) this.#commit()
    }
    el.addEventListener('pointermove', apply)
    el.addEventListener('pointerup', stop)
    el.addEventListener('pointercancel', stop)
  }

  /** 선택한 얼굴의 손잡이를 끌어 가리는 영역을 키우거나 줄인다. 끄는 동안은 테두리만 따라가고 놓을 때 모자이크를 다시 그린다 */
  #startResize(e: PointerEvent, id: number, pos: string, el: HTMLElement) {
    const f = this.#faces.find((x) => x.id === id)
    if (!f || this.#tool !== 'select' || this.hasAttribute('readonly')) return
    e.preventDefault(); e.stopPropagation()
    el.setPointerCapture(e.pointerId)
    const base = this.#maskBox(f)
    const start = this.#toImage(this.#local(e))
    const W = this.#work.width, H = this.#work.height
    const apply = (ev: PointerEvent) => {
      const p = this.#toImage(this.#local(ev))
      const dx = p.x - start.x, dy = p.y - start.y
      let { x, y, w, h } = base
      if (pos.includes('l')) { x = Math.min(base.x + dx, base.x + base.w - MIN_FACE_PX); w = base.x + base.w - x }
      if (pos.includes('r')) w = Math.max(MIN_FACE_PX, base.w + dx)
      if (pos.includes('t')) { y = Math.min(base.y + dy, base.y + base.h - MIN_FACE_PX); h = base.y + base.h - y }
      if (pos.includes('b')) h = Math.max(MIN_FACE_PX, base.h + dy)
      const box = clipBox({ x, y, w, h }, W, H)
      this.#faces = this.#faces.map((x) => (x.id === id ? { ...x, box, exact: true } : x))
      this.#render()
    }
    const stop = () => {
      el.removeEventListener('pointermove', apply)
      el.removeEventListener('pointerup', stop)
      el.removeEventListener('pointercancel', stop)
      this.#commit()
    }
    el.addEventListener('pointermove', apply)
    el.addEventListener('pointerup', stop)
    el.addEventListener('pointercancel', stop)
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
      const { face, mask } = el.dataset
      if (face) { const f = this.#faces.find((x) => x.id === +face); if (f) place(el, this.#maskBox(f)) }
      else if (mask) { const m = this.#masks.find((x) => x.id === mask); if (m) place(el, m.box) }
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
    if (next !== this.#zoom) {
      this.#zoom = next
      this.dispatchEvent(new CustomEvent('zoom', { detail: { zoom: next } }))
    }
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
    if (this.#tool !== 'select' && !d.moved) {
      // 도구를 켠 채 드래그 없이 누르면 도구를 끄고 그 클릭은 평소처럼 처리한다
      this.dispatchEvent(new CustomEvent('tool-exit'))
      this.#clickFace(p)
    } else if (this.#tool !== 'select') {
      const a = this.#toImage(d), b = this.#toImage(p)
      const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
      if (this.#tool === 'face') this.addFace(box) // 너무 작으면 addFace가 -1로 거른다
      else if (box.w >= MIN_MASK_PX && box.h >= MIN_MASK_PX) this.addMask(box)
    } else if (!d.moved) {
      this.#clickFace(p)
    }
  }

  /** 사진의 한 점을 눌렀을 때 그 자리에 가려진 얼굴이 있으면 face-click */
  #clickFace(p: { x: number; y: number }) {
    const q = this.#toImage(p)
    const hit = this.#faces.find((f) => {
      const b = this.#maskBox(f)
      return q.x >= b.x && q.x <= b.x + b.w && q.y >= b.y && q.y <= b.y + b.h
    })
    if (hit) this.dispatchEvent(new CustomEvent('face-click', { detail: { id: hit.id } }))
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
