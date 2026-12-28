import type { Person } from './types'

/** Moves a value toward a target at a rate that doesn't depend on the frame rate. */
const ease = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt)
/** Like ease, but it also starts gently and carries its speed on when the target changes. */
function spring(x: number, v: number, to: number, w: number, dt: number): [number, number] {
  const d = x - to, c = v + w * d, e = Math.exp(-w * dt)
  return [to + (d + c * dt) * e, (v - w * c * dt) * e]
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) }

export type Figure = {
  person: Person; root: HTMLElement; tag: HTMLElement
  shift: { x: number; y: number; vx: number; vy: number }; x: number; y: number; near: number; shown: number
}

/**
 * One loop moves the line. The pictures themselves are never altered, only placed and scaled.
 * It lives outside React, which only hears about it when the active person changes.
 */
export class Engine {
  figures = new Map<string, Figure>()
  list: Person[] = []
  pos = 0; to = 0
  open = 0; openTo = 0
  crowd = 0; crowdTo = 0
  vw = 1; vh = 1
  /** Cursor position across the room, -1 to 1. */
  side = 0; sideTo = 0
  hover: string | null = null
  drag: null | { x: number; t: number; pos: number; moved: boolean; v: number } = null
  calm = matchMedia('(prefers-reduced-motion:reduce)').matches
  crowdHeight = 0
  private vPos = 0
  private vOpen = 0
  private vCrowd = 0
  onActive: (i: number) => void = () => {}
  private active = -1
  private raf = 0
  private last = 0
  private settle = 0
  private wheelFrom: number | null = null

  get n() { return this.list.length }
  get loops() { return this.n >= 5 }
  /** A phone on its side, or a very short window. */
  get low() { return this.vh <= 500 }
  get phone() { return this.vw < 700 && !this.low }
  index(p = this.to) { return this.n ? ((Math.round(p) % this.n) + this.n) % this.n : 0 }

  /** The shape of the room. Feet positions and heights are in pixels. */
  room() {
    const { vw, vh, phone, low } = this, short = vh <= 700
    // Below the feet there is room for the name, the arrows and the buttons that choose who stands here.
    const feet = phone ? (vh - 56) * .755 : low ? vh - 82 : Math.min(vh * .815, vh - 134)
    const H = phone ? Math.min(vh * .54, vw * 1.3, feet - (short ? 104 : 130)) : low ? feet - 64 : vh * .62
    /** On a phone, how much the poses, outfits and buttons take at the bottom. */
    const panel = short ? 206 : 252, name = Math.min(vh * .15, vw * .196) * (short ? .62 : .8)
    const openFeet = phone ? vh - panel - name - 40 : low ? vh - 82 : vh * .91
    const openH = phone ? Math.min(vh * .46, vw * 1.35, openFeet - 60) : low ? openFeet - 58 : vh * .76
    // Beside the poses and outfits, whoever is open stands clear of them.
    const openX = phone ? vw / 2 : low ? vw * .22 : Math.min(vw / 2, vw - 308 - openH * .2)
    const gap = this.loops ? Math.max(H * .46, (vw + H * .5) / this.n) : H * .52
    return { H, feet, openH, openFeet, openX, panel, gap, horizon: feet - vh * .045 }
  }

  setList(list: Person[], keep?: string) {
    const before = this.n > 0
    this.list = list
    this.pos = this.to = Math.max(0, list.findIndex(p => p.slug === keep))
    this.active = -1
    this.vPos = 0
    // Everyone glides from where they stood to their new place.
    if (before) for (const f of this.figures.values()) {
      const at = this.place(f)
      if (at) { f.shift.x = f.x - at.x; f.shift.y = f.y - at.y; f.shift.vx = f.shift.vy = 0 }
    }
  }
  private limit(i: number, slack = 0) { return this.loops ? i : clamp(i, -slack, Math.max(0, this.n - 1) + slack) }
  /** Steps to a person by the shortest way round. */
  goTo(i: number, instant = false) {
    if (this.loops) i += this.n * Math.round((this.to - i) / this.n)
    this.to = this.limit(i)
    if (instant || this.calm) { this.pos = this.to; this.vPos = 0 }
  }
  /** Leans a little toward the next person and back, to show that the line moves sideways. */
  peek() {
    if (this.drag || this.calm || this.n < 2 || Math.abs(this.to - this.pos) > .01) return
    const at = this.to, by = mix(.3, .13, this.open), lean = at + (!this.loops && at + by > this.n - 1 ? -by : by)
    this.to = lean
    setTimeout(() => { if (this.to === lean && !this.drag?.moved) this.to = at }, 480)
  }
  step(d: number) { this.to = this.limit(Math.round(this.to) + d) }

  wheel(delta: number) {
    this.wheelFrom ??= Math.round(this.to)
    this.to = this.limit(this.to + clamp(delta, -160, 160) / (this.room().gap * 1.25), .3)
    clearTimeout(this.settle)
    this.settle = window.setTimeout(() => {
      const from = this.wheelFrom!, moved = this.to - from
      this.wheelFrom = null
      // A small flick still counts as one step.
      this.to = this.limit(Math.abs(moved) > .12 && Math.abs(moved) < .5 ? from + Math.sign(moved) : Math.round(this.to))
    }, 130)
  }
  press(x: number) { this.drag = { x, t: performance.now(), pos: this.pos, moved: false, v: 0 } }
  move(x: number) {
    const g = this.drag
    if (!g) return
    const now = performance.now(), dx = x - g.x
    if (!g.moved && Math.abs(dx) < 6) return
    if (g.moved) {
      g.v = g.v * .6 + dx / Math.max(1, now - g.t) * .4
      const past = !this.loops && (this.pos < 0 || this.pos > this.n - 1) ? .3 : 1
      this.pos -= dx / this.dragGap() * past
      this.to = this.pos
    }
    g.moved = true; g.x = x; g.t = now
  }
  private dragGap() { return mix(this.room().gap, this.vw * .8, this.open) }
  /** Returns whether it was a real drag, not a click. */
  release() {
    const g = this.drag
    this.drag = null
    if (!g?.moved) return false
    if (performance.now() - g.t > 90) g.v = 0
    const from = Math.round(g.pos), thrown = this.pos - clamp(g.v * 190 / this.dragGap(), -2.5, 2.5)
    let to = Math.round(thrown)
    if (to === from && Math.abs(thrown - from) > .15) to += Math.sign(thrown - from)
    this.to = this.limit(to)
    // Leave the hand at the speed it was moving.
    this.vPos = clamp(-g.v * 1000 / this.dragGap(), -12, 12)
    return true
  }

  /** Where someone stands, or null when filtered out. */
  private place(f: Figure) {
    const i = this.list.indexOf(f.person)
    if (i < 0) return null
    let d = i - this.pos
    if (this.loops) d -= this.n * Math.round(d / this.n)
    const { vw, vh, phone } = this, r = this.room(), size = (f.person.height ?? 178) / 185
    const depth = 1 / (1 + .13 * Math.min(Math.abs(d), 4))
    // Nearer people shift a little more than those behind, which gives the room its depth.
    const x = mix(vw / 2, r.openX, this.open) + d * mix(r.gap, vw * .95, this.open) - this.side * 26 * (depth - .55) * (1 - this.open * .6)
    const y = mix(r.horizon + (r.feet - r.horizon) * depth ** 3, r.openFeet, this.open)
    const h = mix(r.H * depth, r.openH, this.open)
    // In the crowd everyone gets their own spot, and leaves for it one after another.
    const cols = Math.min(this.n, phone ? 2 : clamp(Math.floor(vw / 190), 3, 8)), rows = Math.ceil(this.n / cols)
    const pad = phone ? 8 : 24, cell = (vw - pad * 2) / cols, top = phone ? 120 : 128
    const ch = Math.min(cell * 1.75, vh * (rows > 1 ? .5 : .62)), row = ch + (phone ? 62 : 76)
    this.crowdHeight = top + rows * row + 84
    const lead = Math.max(0, (vh - this.crowdHeight) / 2)
    const c = this.calm ? this.crowd : smooth(this.crowd * 1.5 - i / Math.max(1, this.n - 1) * .5)
    const last = Math.floor(i / cols) === rows - 1 ? cols - (this.n - (rows - 1) * cols) : 0
    return {
      d, c,
      x: mix(x, pad + (i % cols + .5 + last / 2) * cell, c),
      y: mix(y, lead + top + Math.floor(i / cols) * row + ch, c),
      h: mix(h, ch, c) * size,
    }
  }

  start() {
    this.last = performance.now()
    const loop = (now: number) => { this.raf = requestAnimationFrame(loop); this.frame(Math.min(.05, (now - this.last) / 1000)); this.last = now }
    this.raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(this.raf); clearTimeout(this.settle) }
  }

  private frame(dt: number) {
    if (!dt || !this.n) return
    const quick = this.calm ? 60 : 1
    if (!this.drag?.moved) [this.pos, this.vPos] = spring(this.pos, this.vPos, this.to, 10 * quick, dt)
    ;[this.open, this.vOpen] = spring(this.open, this.vOpen, this.openTo, 9 * quick, dt)
    ;[this.crowd, this.vCrowd] = spring(this.crowd, this.vCrowd, this.crowdTo, 6.5 * quick, dt)
    this.side = ease(this.side, this.calm ? 0 : this.sideTo, 3.5, dt)
    // The name answers a step at once; it doesn't wait for the line to arrive.
    const active = this.index(this.drag?.moved ? this.pos : this.to)
    if (active !== this.active) { this.active = active; this.onActive(active) }
    const base = this.room().openH
    for (const f of this.figures.values()) this.pose(f, base, dt)
  }

  private pose(f: Figure, base: number, dt: number) {
    const at = this.place(f), s = f.root.style
    f.shown = ease(f.shown, at ? 1 : 0, 8, dt)
    s.opacity = f.shown.toFixed(3)
    if (!at) { if (f.shown < .01) s.visibility = 'hidden'; return }
    const g = f.shift, w = this.calm ? 600 : 9
    ;[g.x, g.vx] = spring(g.x, g.vx, 0, w, dt)
    ;[g.y, g.vy] = spring(g.y, g.vy, 0, w, dt)
    f.x = at.x + f.shift.x; f.y = at.y + f.shift.y
    // Whoever the cursor is on takes half a step forward.
    f.near = ease(f.near, this.hover === f.person.slug && !this.openTo && !this.drag?.moved ? 1 : 0, 7, dt)
    const k = at.h / base * (1 + f.near * .035)
    s.visibility = f.x < -at.h || f.x > this.vw + at.h ? 'hidden' : 'visible'
    s.zIndex = String(100 - Math.round(Math.abs(at.d) * 10))
    s.transform = `translate3d(${f.x.toFixed(2)}px,${(f.y + f.near * this.vh * .008).toFixed(2)}px,0) scale(${k.toFixed(4)})`
    f.tag.style.opacity = smooth(at.c * 2 - 1).toFixed(2)
    f.tag.style.transform = `translateX(-50%) scale(${(1 / k).toFixed(3)})`
  }
}
