import { useEffect, useRef, useState } from 'react'

/** A Skaven rat running to the right, drawn here (no picture from the game or a mod); some carry a piece of warpstone. */
export function Rat({ stone }: { stone?: boolean }) {
  return (
    <svg viewBox="0 0 132 56" className="rat" aria-hidden="true">
      <path className="tail" d="M34 31C22 24 20 37 11 33C5 30 6 23 1 21" />
      <g className="legs far"><path d="M44 36l-9 8-9 1 1 4 12-1 12-7z" /><path d="M87 37l10 7 9-1 1 3-11 3-16-7z" /></g>
      <path className="body" d="M128 32c-4-1-8-4-12-7-3-3-7-6-11-6 1-5-2-9-6-9-3 1-4 5-2 9-4-1-7-3-10-3l-3-4-3 3-6-4-4 3-6-4-5 4-7-3-4 4-6-1-2 5-6 1-1 5c-3 5-1 11 4 14 7 4 17 4 26 3 9 2 18 2 26-1 7-1 12-3 17-4 5 1 10 0 13-2 2-1 3-2 4-3l4-1z" />
      <path className="ear" d="M105 19c1-4-2-8-6-8-2 2-2 6 0 9z" />
      <g className="legs near"><path d="M52 36c-6 4-9 8-16 10l-1 4 13-1c6-3 10-7 14-11z" /><path d="M93 37l2 9 8 3 4-1-5-5-1-8z" /></g>
      <path className="teeth" d="M121 34l1 4 2-4z" />
      <path className="whisk" d="M121 30l10 6M120 29l12 2" />
      <circle className="eye" cx="111" cy="25" r="2" />
      {stone && <g className="stone"><path d="M62 17l-9-11 8-6 13 3 3 9-6 6z" /><path className="lit" d="M62 17l-1-17 13 3z" /></g>}
    </svg>
  )
}

type Run = { id: number; rats: { stone: boolean; gap: number; size: number }[]; back: boolean }
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const between = (a: number, b: number) => a + Math.random() * (b - a)

/**
 * The Warpstone look's rats: every now and then one, or a few in a row, runs along the top of the menu, stops to sniff and goes on. They
 * touch nothing (no clicks) and rest while the window is hidden; with reduced motion one sits in the corner.
 */
export function Vermin() {
  const [run, setRun] = useState<Run | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [pace, setPace] = useState<'runs' | 'sniffs'>('runs')
  useEffect(() => {
    if (still()) return
    let timer: number
    const next = (ms: number) => {
      timer = window.setTimeout(() => {
        if (document.hidden) return next(5000)
        const n = Math.random() < .25 ? 3 : Math.random() < .35 ? 2 : 1
        setRun({ id: Date.now(), back: Math.random() < .5, rats: Array.from({ length: n }, (_, i) => ({ stone: i === 0 && Math.random() < .6, gap: between(6, 34), size: between(.82, 1.08) })) })
      }, ms)
    }
    if (!run) next(between(14_000, 45_000))
    return () => window.clearTimeout(timer)
  }, [run])
  // The first one comes soon after the look was picked.
  useEffect(() => { if (!still()) setRun({ id: 0, back: false, rats: [{ stone: true, gap: 0, size: 1 }] }) }, [])
  useEffect(() => {
    const el = box.current
    if (!run || !el) return
    const from = run.back ? window.innerWidth + 20 : -el.offsetWidth - 20, to = run.back ? -el.offsetWidth - 20 : window.innerWidth + 20
    const stop = from + (to - from) * between(.25, .7)
    const ms = (px: number) => Math.abs(px) / .26 // 260 px a second
    const at = (x: number) => ({ transform: `translateX(${x}px)` })
    let gone = false
    const go = async () => {
      setPace('runs')
      await el.animate([at(from), at(stop)], { duration: ms(stop - from), fill: 'forwards' }).finished
      if (gone) return
      setPace('sniffs')
      await el.animate([at(stop), at(stop)], { duration: between(900, 2400), fill: 'forwards' }).finished
      if (gone) return
      setPace('runs')
      await el.animate([at(stop), at(to)], { duration: ms(to - stop), fill: 'forwards' }).finished
      if (!gone) setRun(null)
    }
    void go().catch(() => { /* the look was changed while it ran */ })
    return () => { gone = true; el.getAnimations().forEach((a) => a.cancel()) }
  }, [run])
  if (still()) return <div className="vermin" style={{ left: 'auto', right: 150 }}><Rat stone /></div>
  if (!run) return null
  return (
    <div key={run.id} ref={box} className={`vermin ${pace}${run.back ? ' back' : ''}`} style={{ display: 'flex', alignItems: 'flex-end', transform: 'translateX(-400px)' }}>
      {(run.back ? run.rats : [...run.rats].reverse()).map((r, i) => <div key={i} style={{ zoom: r.size, marginLeft: i ? r.gap : 0 }}><Rat stone={r.stone} /></div>)}
    </div>
  )
}
