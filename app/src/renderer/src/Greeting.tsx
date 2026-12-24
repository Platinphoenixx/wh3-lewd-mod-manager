import { useMemo, useState } from 'react'
import { GREETING_KEY, greetingDue } from '@shared/greeting'
import { useEscape } from './escape'
import { t } from './i18n'

/** A Christmas greeting over the whole window, once (mocks/xm1, xm2): fir twigs with a few lights in the corners and quiet snow. */
export const greetingIsDue = (): boolean => {
  try { return greetingDue(new Date(), !!localStorage.getItem(GREETING_KEY)) } catch { return false } // without storage it would come every time
}

/** Numbers that look random and are the same at every drawing. */
const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647

/** A bent stem with needles on both sides, shorter towards the tip. */
function twig(rnd: () => number, x: number, y: number, a: number, length: number, bend: number) {
  const at: [number, number][] = []
  const n = Math.round(length / 4)
  let stem = `M${x} ${y}`
  let needles = ''
  for (let i = 0; i < n; i++) {
    a += bend / n
    x += Math.cos(a) * 4
    y += Math.sin(a) * 4
    at.push([x, y])
    stem += `L${x.toFixed(1)} ${y.toFixed(1)}`
    const l = (30 - 20 * (i / n)) * (0.8 + rnd() * 0.35)
    for (const side of [-1, 1]) {
      const b = a + side * (0.72 + rnd() * 0.25)
      needles += `M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.cos(b) * l).toFixed(1)} ${(Math.sin(b) * l).toFixed(1)}`
    }
  }
  return { stem, needles, on: (f: number) => at[Math.floor(f * (n - 1))] }
}

function Fir({ side }: { side: 'l' | 'r' }) {
  const { twigs, lights } = useMemo(() => {
    const rnd = dice(7)
    const twigs = [twig(rnd, -10, 34, 0.12, 350, 0.42), twig(rnd, -10, 4, 0.5, 300, 0.35), twig(rnd, 30, -10, 0.02, 380, 0.22), twig(rnd, -14, 90, 0.9, 200, 0.3)]
    return { twigs, lights: [twigs[0].on(0.42), twigs[0].on(0.82), twigs[1].on(0.72), twigs[2].on(0.62), twigs[3].on(0.66)] }
  }, [])
  return (
    <svg className={`fir ${side}`} viewBox="0 0 430 330" aria-hidden="true">
      <defs><radialGradient id={`fir-glow-${side}`}><stop offset="0" stopColor="#f7b260" stopOpacity=".75" /><stop offset=".35" stopColor="#f0a04e" stopOpacity=".28" /><stop offset="1" stopColor="#f0a04e" stopOpacity="0" /></radialGradient></defs>
      <g fill="none" strokeLinecap="round">
        {twigs.map((x, i) => <g key={i}><path d={x.needles} stroke={['#2f4a3c', '#27402f', '#3a5a48', '#233a2c'][i]} strokeWidth="2" /><path d={x.stem} stroke="#4a3a2a" strokeWidth="3" /></g>)}
      </g>
      {lights.map(([x, y], i) => <g key={i}><circle cx={x} cy={y} r="30" fill={`url(#fir-glow-${side})`} /><circle cx={x} cy={y} r="4.4" fill="#ffe0b0" /></g>)}
    </svg>
  )
}

export function Greeting({ onClose }: { onClose(): void }) {
  const [flakes] = useState(() => {
    const rnd = dice(11)
    return Array.from({ length: 70 }, () => { const r = 1.5 + rnd() * 3, s = 26 + rnd() * 34; return { left: `${rnd() * 100}%`, width: r, height: r, opacity: 0.12 + rnd() * 0.4, animationDuration: `${s}s`, animationDelay: `${-rnd() * s}s` } })
  })
  const done = () => {
    try { localStorage.setItem(GREETING_KEY, '1') } catch { /* it comes once more */ }
    onClose()
  }
  useEscape(done)
  const [before, after] = t('Take care of yourself. And if things are rough right now: there is a way forward, and you don’t have to walk it alone. A friend is a good start, and so is {site}.', { site: '\n' }).split('\n')
  return (
    <div className="greeting" role="dialog" aria-label={t('Merry Christmas')}>
      <div className="snow" aria-hidden="true">{flakes.map((f, i) => <i key={i} style={f} />)}</div>
      <Fir side="l" /><Fir side="r" />
      <div className="in">
        <svg className="star" viewBox="0 0 48 48" fill="currentColor" aria-hidden="true"><path d="M24 1 27 21 47 24 27 27 24 47 21 27 1 24 21 21Z" /></svg>
        <h2>{t('Merry Christmas')}</h2>
        <p className="first">{t('Wherever you live and whatever you believe in: I wish you a wonderful Christmas, with good company, good food and a bit of peace.')}</p>
        <p>{t('I hope you, your family and your friends are healthy and well.')}</p>
        <p>{before}<a onClick={() => void window.api.openExternal('https://findahelpline.com')}>findahelpline.com</a>{after}</p>
        <p>{t('Now keep on gooning.')}</p>
        <p className="by">Platinphoenixx</p>
        <div className="answers">
          <button autoFocus onClick={done}>{t('Okay')}</button>
          <button onClick={done}>&lt;3</button>
          <button onClick={done}>{t('Fuck off')}</button>
        </div>
      </div>
    </div>
  )
}
