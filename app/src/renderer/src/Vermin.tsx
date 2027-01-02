import { useEffect, useRef, useState } from 'react'
import { warpOn, WARP_EVENT, type WarpJob } from './warp'

/**
 * What moves in the Warpstone look (mocks/wp_motion.html): rats along the menu – now and then, and with a job when something happens –, the
 * charge at ▶ Play, eyes in the dark, warp fog, the swarm behind five clicks on the mark, and the pipe a download runs through. All of it is drawn
 * here, touches nothing (no clicks) and rests while another window is in front; with reduced motion one rat sits in the corner and that is all.
 */
type Load = 'none' | 'stone' | 'box' | 'note'

/** A Skaven rat running to the right, and what it carries. */
export function Rat({ load = 'none' }: { load?: Load }) {
  return (
    <svg viewBox="0 0 132 56" className="rat" data-load={load} aria-hidden="true">
      <path className="tail" d="M34 31C22 24 20 37 11 33C5 30 6 23 1 21" />
      <g className="legs far"><path d="M44 36l-9 8-9 1 1 4 12-1 12-7z" /><path d="M87 37l10 7 9-1 1 3-11 3-16-7z" /></g>
      <path className="body" d="M128 32c-4-1-8-4-12-7-3-3-7-6-11-6 1-5-2-9-6-9-3 1-4 5-2 9-4-1-7-3-10-3l-3-4-3 3-6-4-4 3-6-4-5 4-7-3-4 4-6-1-2 5-6 1-1 5c-3 5-1 11 4 14 7 4 17 4 26 3 9 2 18 2 26-1 7-1 12-3 17-4 5 1 10 0 13-2 2-1 3-2 4-3l4-1z" />
      <path className="ear" d="M105 19c1-4-2-8-6-8-2 2-2 6 0 9z" />
      <g className="legs near"><path d="M52 36c-6 4-9 8-16 10l-1 4 13-1c6-3 10-7 14-11z" /><path d="M93 37l2 9 8 3 4-1-5-5-1-8z" /></g>
      <path className="teeth" d="M121 34l1 4 2-4z" />
      <path className="whisk" d="M121 30l10 6M120 29l12 2" />
      <circle className="eye" cx="111" cy="25" r="2" />
      {load === 'stone' && <g className="stone"><path d="M62 17l-9-11 8-6 13 3 3 9-6 6z" /><path className="lit" d="M62 17l-1-17 13 3z" /></g>}
      {load === 'box' && <g transform="translate(46 -19)"><path fill="#8a6a3c" d="M0 4l30-3 2 30-31 1z" /><path fill="#a98450" d="M0 4l30-3 1 7-30 3z" /><path stroke="#e4d8ab" strokeWidth="2" fill="none" d="M15 2l1 30M1 19l31-3" /></g>}
      {load === 'note' && <g><path fill="#e6d6a8" d="M112 30l18-14 12 12-17 15z" /><path stroke="#6a5730" strokeWidth="1.5" d="M120 29l10-7M124 33l10-8" /></g>}
    </svg>
  )
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const between = (a: number, b: number) => a + Math.random() * (b - a)
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const LOADS: Load[] = ['none', 'stone', 'box', 'note']

function useRats() {
  const layer = useRef<HTMLDivElement>(null)
  const cages = useRef<HTMLDivElement>(null)
  /** A rat at `x`; `go` runs it to the next place (it turns around by itself), `sniff` stops it for a while. */
  const rat = (x: number, load: Load = 'none', size = 1, up = 0) => {
    const el = document.createElement('div')
    el.className = 'vermin runs'
    el.style.cssText = `zoom:${size};bottom:${(61 + up) / size}px;transform:translateX(${x / size}px)`
    const wear = (l: Load) => { const r = cages.current?.querySelector(`[data-load="${l}"]`); if (r) el.replaceChildren(r.cloneNode(true)) }
    wear(load)
    layer.current?.append(el)
    let at = x
    return {
      wear, el,
      async go(to: number, v = 260) {
        el.classList.toggle('back', to < at)
        el.classList.add('runs'); el.classList.remove('sniffs')
        const from = at
        at = to
        await el.animate([{ transform: `translateX(${from / size}px)` }, { transform: `translateX(${to / size}px)` }], { duration: (Math.abs(to - from) / v) * 1000, fill: 'forwards' }).finished
      },
      async sniff(ms: number) { el.classList.remove('runs'); el.classList.add('sniffs'); await wait(ms) },
      gone() { el.remove() }
    }
  }
  return { layer, cages, rat }
}

export function Vermin() {
  const { layer, cages, rat } = useRats()
  const flash = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (still()) return
    let live = true
    const W = () => window.innerWidth
    const quiet = (p: Promise<unknown>) => void p.catch(() => { /* the look was changed meanwhile */ })
    const tab = () => document.querySelector<HTMLElement>('.menu > button.m:nth-child(2)')
    const tabX = () => { const r = tab()?.getBoundingClientRect(); return r ? r.left + r.width / 2 - 30 : W() * .15 }

    // Behind another window (the game, above all) everything rests.
    const rest = () => { if (document.hasFocus()) delete document.documentElement.dataset.warpRest; else document.documentElement.dataset.warpRest = '' }
    rest()
    window.addEventListener('focus', rest); window.addEventListener('blur', rest)

    // Now and then: one, or a few in a row, with a stop to sniff.
    const stroll = async () => {
      const back = Math.random() < .5, n = Math.random() < .25 ? 3 : Math.random() < .35 ? 2 : 1, stop = between(.2, .7) * W(), pause = between(900, 2400)
      await Promise.all(Array.from({ length: n }, async (_, i) => {
        const size = between(.82, 1.08), gap = i * between(66, 96) * (back ? 1 : -1)
        const r = rat((back ? W() + 20 : -80) + gap, i === 0 && Math.random() < .6 ? 'stone' : 'none', size)
        await r.go(stop + gap); await r.sniff(pause); await r.go((back ? -90 : W() + 30) + gap)
        r.gone()
      }))
    }
    quiet((async () => {
      for (let ms = 1500; live; ms = between(14_000, 45_000)) {
        await wait(ms)
        if (live && !document.hidden && document.hasFocus()) await stroll()
      }
    })())

    const jobs: Record<WarpJob, () => Promise<void>> = {
      // The warpstone charges (warpstone.css, data-warp), the crack flashes, and the rats run for it.
      play: async () => {
        document.documentElement.dataset.warp = 'charge'
        setTimeout(() => delete document.documentElement.dataset.warp, 2700)
        for (const x of [.2, .34, .52, .66, .8]) quiet((async () => { const r = rat((x + between(-.05, .05)) * W(), Math.random() < .25 ? 'stone' : 'none', between(.8, 1.1)); await r.go(x < .5 ? -90 : W() + 40, between(520, 680)); r.gone() })())
        await wait(650)
        flash.current?.animate([{ opacity: 0, maskPosition: '-60% 0' }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .8 }, { opacity: 0, maskPosition: '170% 0' }], { duration: 950, easing: 'ease-in' })
      },
      // A parcel for the playsets, or one carried away from there.
      add: async () => {
        const r = rat(Math.min(W() * .62, tabX() + 520), 'box')
        await r.go(tabX(), 330)
        tab()?.animate([{ transform: 'none' }, { transform: 'scale(1.14)', filter: 'brightness(1.6)' }, { transform: 'none' }], { duration: 420 })
        r.wear('none')
        await r.go(-90, 340); r.gone()
      },
      take: async () => { const r = rat(tabX(), 'box'); await r.go(W() + 40, 230); r.gone() },
      news: async () => { const r = rat(W() + 20, 'note'); await r.go(W() * .8); await r.sniff(1300); r.wear('none'); await r.go(W() + 40, 330); r.gone() },
      swarm: async () => {
        const top = window.innerHeight * .62
        for (let i = 0; i < 46; i++) { quiet((async () => { const r = rat(-90, Math.random() < .18 ? 'stone' : 'none', between(.6, 1.35), between(0, top)); await r.go(W() + 120, between(330, 560)); r.gone() })()); await wait(between(25, 95)) }
      }
    }
    const last: Partial<Record<WarpJob, number>> = {}
    const on = (e: Event) => {
      const job = (e as CustomEvent<WarpJob>).detail, now = Date.now()
      // One rat for a whole batch of mods.
      if (document.hidden || (job !== 'play' && !document.hasFocus()) || now - (last[job] ?? 0) < 1500) return
      last[job] = now
      quiet(jobs[job]())
    }
    window.addEventListener(WARP_EVENT, on)
    return () => {
      live = false
      window.removeEventListener(WARP_EVENT, on); window.removeEventListener('focus', rest); window.removeEventListener('blur', rest)
      delete document.documentElement.dataset.warp; delete document.documentElement.dataset.warpRest
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (still()) return <div className="vermin" style={{ right: 150, left: 'auto' }}><Rat load="stone" /></div>
  return (
    <>
      <div ref={cages} hidden>{LOADS.map((l) => <Rat key={l} load={l} />)}</div>
      <div className="warp-fog" aria-hidden="true"><i /><i /></div>
      <Eyes />
      <div ref={flash} className="warp-flash" aria-hidden="true" />
      <div ref={layer} aria-hidden="true" />
    </>
  )
}

/** Pairs of eyes where the page is empty; they shut when the pointer comes near. */
function Eyes() {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const pairs = [...(box.current?.children ?? [])] as HTMLElement[]
    const timers = new Set<number>()
    const later = (f: () => void, ms: number) => { const t = window.setTimeout(() => { timers.delete(t); f() }, ms); timers.add(t) }
    // Empty: what lies there is only a part of the page that holds others, without a colour or words of its own.
    const empty = (x: number, y: number) => {
      const e = document.elementFromPoint(x, y)
      return !!e && e.childElementCount > 0 && !e.closest('.menu, .titlebar, .modal-backdrop, .drawer, button, a, table, svg') && getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(e).backgroundImage === 'none' && ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())
    }
    const show = (p: HTMLElement) => {
      for (let i = 0; i < 14; i++) {
        const x = between(30, window.innerWidth - 60), y = between(70, window.innerHeight - 90)
        if (document.hidden || !document.hasFocus() || ![[0, 0], [30, 0], [0, 14], [30, 14]].every(([a, b]) => empty(x + a, y + b))) continue
        p.style.transform = `translate(${x}px, ${y}px) scale(${between(.75, 1.25)})`
        p.style.opacity = String(between(.55, .95))
        later(() => { p.style.opacity = '0'; later(() => show(p), between(3000, 9000)) }, between(4000, 9000))
        return
      }
      later(() => show(p), 6000)
    }
    pairs.forEach((p, i) => later(() => show(p), 2500 + i * 2600))
    let seen = 0
    const near = (e: PointerEvent) => {
      if (e.timeStamp - seen < 60) return
      seen = e.timeStamp
      for (const p of pairs) { if (p.style.opacity === '0' || !p.style.opacity) continue; const r = p.getBoundingClientRect(); if (Math.hypot(r.x - e.clientX, r.y - e.clientY) < 130) p.style.opacity = '0' }
    }
    window.addEventListener('pointermove', near, { passive: true })
    return () => { window.removeEventListener('pointermove', near); timers.forEach((t) => window.clearTimeout(t)) }
  }, [])
  return <div ref={box} className="warp-eyes" aria-hidden="true">{[0, 1, 2, 3].map((i) => <span key={i} style={{ opacity: 0 }}><i style={{ animationDelay: `${-i * .8}s` }} /><i style={{ animationDelay: `${-i * .8}s` }} /></span>)}</div>
}

/** A download as warpstone in a patched brass pipe; a rat gnaws at it once nothing has come for a minute. Nothing in the other looks. */
export function WarpPipe({ part }: { part: number | undefined }) {
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    setStuck(false)
    const t = window.setTimeout(() => setStuck(true), 60_000)
    return () => window.clearTimeout(t)
  }, [part])
  if (!warpOn() || part === undefined) return null
  const at = Math.round(Math.min(1, Math.max(0, part)) * 1000) / 10
  return (
    <div className={`warp-pipe${stuck ? ' stuck' : ''}`} aria-hidden="true">
      <div className="in"><div className="liq" style={{ width: `${at}%` }}>{[8, 21, 37, 52, 66, 83].map((x, i) => <i key={x} style={{ left: `${x}%`, animationDelay: `${-i * .31}s` }} />)}</div></div>
      {stuck && <span className="gnaws" style={{ left: `min(${at}%, calc(100% - 50px))` }}><Rat /></span>}
    </div>
  )
}
