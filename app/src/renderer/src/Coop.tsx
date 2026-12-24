import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { COOP_TURNS, sameUntil, type CoopAnswers, type CoopPair, type CoopResult, type CoopSummary } from '@shared/coop'
import type { FriendMember, FriendPlayset } from '@shared/friends'
import type { Profile } from '@shared/profile'
import { useData } from './data'
import { useEscape } from './escape'
import { t, tn } from './i18n'

/**
 * Co-op test (alpha, mocks/mt1–mt3; shared/coop.ts, main/coop.ts, relay/coop.js): a maintainer shares a playset as a test under "Play with
 * friends". Whoever joined with its code gets the list of things to do before the game starts, and three questions after it; the log of
 * both PCs goes to the relay, where the app that made the code reads it and compares them.
 */

/** Is this playset part of a co-op test, and with which code? */
export const coopCode = (p: Profile): string | undefined => (p.friend?.test ? p.friend.code : p.hosting?.test ? p.hosting.code : undefined)

/** The fingerprint of the co-op pack made here, per code and version of the host's list: the others' apps compare it with theirs. */
const patches = new Map<string, string>()
const patchKey = (code: string, rev: number) => `${code}|${rev}`
export const coopActivity = (code: string, rev: number): { activity?: string } => { const p = patches.get(patchKey(code, rev)); return p ? { activity: `patch:${p}` } : {} }

type Other = Pick<FriendMember, 'ready' | 'missing' | 'activity' | 'at'>
const RECENT_MS = 3 * 86400 * 1000

export function CoopDialog({ profile, paths, ready, mods, onPlay, onFetch, onAfter, onInstall, onClose }: {
  profile: Profile; paths: string[]; ready: boolean; mods: number; onPlay(): void; onFetch(): void; onAfter(): void; onInstall(): void; onClose(): void
}) {
  useEscape(onClose)
  const code = coopCode(profile)!
  const [made, setMade] = useState<{ sha: string } | { error: string } | null>(null)
  const [others, setOthers] = useState<Other[] | null>(null)
  const [played, setPlayed] = useState<CoopSummary | null>(null)
  const list = paths.join('\n')
  useEffect(() => {
    let live = true
    setMade(null)
    if (ready) void window.api.coopPrepare(paths).then((r) => {
      if (!live) return
      setMade(r)
      if ('error' in r) return
      const rev = profile.friend?.rev ?? profile.hosting?.rev ?? 0
      patches.set(patchKey(code, rev), r.sha)
      // The host may be one of the two players: then the other one has to see them too.
      void window.api.friends('status', { code, name: profile.friend?.me ?? localStorage.getItem('shareName') ?? '', ready: true, missing: 0, differs: [], rev, ...coopActivity(code, rev) })
    })
    return () => { live = false }
  }, [list, ready, profile.friend?.rev, profile.hosting?.rev]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true
    void window.api.coopPlayed(code).then((s) => live && setPlayed(s))
    const read = () => window.api.friends('get', { code }).then((r) => {
      const s = r as unknown as FriendPlayset
      if (live && r.ok) setOthers((s.isHost ? s.members ?? [] : s.others ?? []).filter((o) => Date.now() - Date.parse(o.at) < RECENT_MS))
    })
    void read()
    const id = setInterval(() => void read(), 20_000)
    return () => { live = false; clearInterval(id) }
  }, [code])

  const sha = made && 'sha' in made ? made.sha : ''
  const partner = (): { ok: boolean; text: string } => {
    if (!others) return { ok: false, text: t('Looking…') }
    const patchOf = (o: Other) => /^patch:(\w+)/.exec(o.activity ?? '')?.[1]
    if (sha && others.some((o) => o.ready && patchOf(o) === sha)) return { ok: true, text: `✓ ${t('Ready: the same files as yours')}` }
    if (others.some((o) => o.ready && patchOf(o))) return { ok: false, text: sha ? t('Their co-op patch is not the same as yours. Both of you need the latest version of the app.') : t('Ready, waiting for you') }
    if (others.length) return { ok: false, text: t('Joined, not ready yet') }
    return { ok: false, text: t('Has not joined yet. Send them the same code.') }
  }
  const p = partner()
  const todo: { done: boolean; text: string; note?: string; state?: string }[] = [
    { done: !!played, text: t('Start a new Immortal Empires campaign together'), note: t('Your own saves stay as they are.') },
    { done: (played?.turns ?? 0) >= COOP_TURNS, text: t('Play {n} turns and answer Alarielle’s scenes', { n: COOP_TURNS }), state: played && played.turns < COOP_TURNS ? t('{n} of {all}', { n: played.turns, all: COOP_TURNS }) : '' },
    { done: !!played?.battles, text: t('Fight one battle yourselves, not by auto-resolve') },
    { done: !!played?.loaded, text: t('Save, close the game and load that save again') }
  ]
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal coop" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t('Co-op test: Alarielle’s story')} <span className="beta">Alpha</span></h2>
        <p className="lead">{t('One of you plays Alarielle, the other any faction you like. The app makes the story work for two players from the mod files on each PC, and writes down what the mods do.')}</p>
        <div className="coop-two">
          <div><b>{t('You')}</b><span className={sha ? 'ok-text' : 'warn-text'}>
            {!ready ? t('Not everything is installed yet') : !made ? t('Making the co-op patch…') : 'error' in made ? made.error : `✓ ${t('Ready: {n} mods, co-op patch made', { n: mods })}`}</span></div>
          <div><b>{t('Your partner')}</b><span className={p.ok ? 'ok-text' : 'muted'}>{p.text}</span></div>
        </div>
        <h3>{t('What to do')}</h3>
        <ol>{todo.map((x, i) => <li key={x.text} className={x.done ? 'done' : ''}><i>{x.done ? '✓' : i + 1}</i><span>{x.text}{x.note && <small>{x.note}</small>}</span><em>{x.done ? t('done') : x.state}</em></li>)}</ol>
        <div className="coop-foot">
          {ready ? <button className="primary big" disabled={!sha} onClick={onPlay}>▶ {t('Play the test')}</button> : profile.friend
            ? <><button className="primary big" onClick={onFetch}>{t('Get what is missing')}</button><button className="btn" onClick={onInstall}>{t('Go to the install step')}</button></>
            : <button className="primary big" onClick={onInstall}>{t('Go to the install step')}</button>}
          {played && <button className="btn" onClick={onAfter}>{t('Send the result…')}</button>}
          <span className="small muted">{t('The app ticks these off by itself. If the game says you are out of sync, let it resync and play on: that moment is what we are looking for.')}</span>
        </div>
      </div>
    </div>
  )
}

/** After the game: three questions, and the log goes to whoever made the test. */
export function CoopAfter({ code, onClose }: { code: string; onClose(): void }) {
  useEscape(onClose)
  const data = useData()
  const [played, setPlayed] = useState<CoopSummary | null>(null)
  const [a, setA] = useState<Partial<CoopAnswers>>({})
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shown, setShown] = useState(false)
  useEffect(() => void window.api.coopPlayed(code).then(setPlayed), [code])
  const send = async () => {
    setBusy(true)
    setError('')
    const r = await window.api.coopSend(code, { sync: a.sync!, scenes: a.scenes!, crash: a.crash!, ...(notes.trim() ? { notes: notes.trim() } : {}) })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    data.notify({ kind: 'done', text: t('Sent. Thank you for testing! You can play on and send it again; the newer result replaces this one.') })
    onClose()
  }
  const row = <K extends 'sync' | 'scenes' | 'crash'>(key: K, text: string, options: [CoopAnswers[K], string][]) => (
    <div className="coop-q"><span>{text}</span><div>{options.map(([v, label]) => <button key={label} className={`btn${a[key] === v ? ' on' : ''}`} onClick={() => setA((p) => ({ ...p, [key]: v }))}>{label}</button>)}</div></div>
  )
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal coop" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t('How did the test go?')}</h2>
        <p className="lead">{played ? t('The app has written down {turns}, {scenes} and {battles}.', { turns: tn(played.turns, '{n} turn', '{n} turns'), scenes: tn(played.scenes, '{n} scene', '{n} scenes'), battles: tn(played.battles, '{n} battle', '{n} battles') }) : t('Nothing was written down yet. The log starts with a co-op campaign.')}</p>
        {row('sync', t('Did the game say you were out of sync?'), [['never', t('Never')], ['some', t('Once or twice')], ['often', t('Often')]])}
        {row('scenes', t('Did Alarielle’s scenes come as they should?'), [['yes', t('Yes')], ['missing', t('Some were missing')], ['no', t('No')]])}
        {row('crash', t('Did it crash or get stuck?'), [[false, t('No')], [true, t('Yes')]])}
        <h3>{t('Anything you noticed')}</h3>
        <textarea value={notes} maxLength={1500} placeholder={t('For example: turn 7, my partner saw a scene I did not.')} onChange={(e) => setNotes(e.target.value)} />
        {error && <p className="callout warn small">{error}</p>}
        <div className="coop-foot">
          <button className="primary big" disabled={busy || !played || !a.sync || !a.scenes || a.crash === undefined} onClick={() => void send()}>{busy ? t('Sending…') : t('Send the result')}</button>
          <span className="small muted">{t('Sent with it: what the mods did in each turn, the state of the factions, the versions of the app and the game, and your answers. No names, no folders, no chat.')} <a onClick={() => setShown(true)}>{t('See everything that is sent')}</a></span>
        </div>
        {shown && <CoopRaw code={code} onClose={() => setShown(false)} />}
      </div>
    </div>
  )
}

function CoopRaw({ code, onClose }: { code: string; onClose(): void }) {
  useEscape(onClose)
  const [text, setText] = useState<string | null>(null)
  useEffect(() => void window.api.coopRaw(code).then(setText), [code])
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal coop wide" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t('What is sent')}</h2>
        <textarea className="coop-raw" readOnly value={text ?? t('Loading…')} />
      </div>
    </div>, document.body)
}

const SYNC = { never: () => t('never out of sync'), some: () => t('out of sync once or twice'), often: () => t('often out of sync') }
const SCENES = { yes: () => '', missing: () => t('scenes were missing'), no: () => t('the scenes did not come') }

/** The results of a test, for the app that made its code (the host's dialog and the Review tab). */
export function CoopResults({ code }: { code: string }) {
  const [r, setR] = useState<{ ok: boolean; message: string; pairs: CoopPair[] } | null>(null)
  const [open, setOpen] = useState<CoopPair | null>(null)
  const load = () => { setR(null); void window.api.coopResults(code).then(setR) }
  useEffect(load, [code])
  const state = (p: CoopPair) => {
    if (!p.story || !p.other) return p.story ? t('only Alarielle’s PC so far') : t('only the partner’s PC so far')
    const d = p.comparison?.first
    return d ? t('different from turn {n}', { n: d.turn }) : !p.comparison ? t('the logs could not be read') : !p.comparison.turns.some((x) => x.state === 'same') ? t('nothing to compare yet') : t('the same up to turn {n}', { n: sameUntil(p.comparison) })
  }
  return (
    <div className="coop-results">
      <h3 className="friends-h">{t('Results of the co-op test')} <a className="small" onClick={load}>{t('Refresh')}</a></h3>
      {!r ? <p className="small muted">{t('Loading…')}</p> : !r.ok ? <p className="small warn-text">{r.message}</p> : !r.pairs.length ? <p className="small muted">{t('Nobody has sent a result yet.')}</p> : (
        <ul>{r.pairs.map((p, i) => (
          <li key={p.run}><b>{t('Campaign {n}', { n: r.pairs.length - i })}</b><span>{p.at.slice(0, 10)} · {state(p)}</span><button className="btn small" onClick={() => setOpen(p)}>{t('Open')}</button></li>
        ))}</ul>
      )}
      {open && <CoopCompare pair={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function CoopCompare({ pair, onClose }: { pair: CoopPair; onClose(): void }) {
  useEscape(onClose)
  const [copied, setCopied] = useState(false)
  const c = pair.comparison
  const d = c?.first
  const both = [pair.story, pair.other]
  const pc = (x: CoopResult | undefined, name: string) => (
    <div><b>{name}</b>{!x ? <span className="muted">{t('Has not sent anything yet')}</span> : (
      <>
        <span>{[tn(x.turns, '{n} turn', '{n} turns'), tn(x.scenes, '{n} scene', '{n} scenes'), tn(x.battles, '{n} battle', '{n} battles'), ...(x.loaded ? [t('loaded a save')] : [])].join(' · ')}</span>
        <span className={x.answers.sync === 'never' && x.answers.scenes === 'yes' && !x.answers.crash ? 'ok-text' : 'warn-text'}>{[SYNC[x.answers.sync](), SCENES[x.answers.scenes](), x.answers.crash ? t('crashed or got stuck') : ''].filter(Boolean).join(' · ')}</span>
      </>)}</div>
  )
  const text = [pair.text, ...both.flatMap((x, i) => (x?.answers.notes ? [`${i ? 'The other PC' : "Alarielle's PC"} says: ${x.answers.notes}`] : [])), both.map((x) => (x ? `${x.app ?? ''} / game ${x.game ?? ''} / patch ${x.patch ?? ''}` : '')).filter(Boolean).join('\n')].filter(Boolean).join('\n\n')
  const samePatch = !pair.story?.patch || !pair.other?.patch || pair.story.patch === pair.other.patch
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal coop" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t('Co-op test')}</h2>
        <p className="lead">{both.every(Boolean) ? t('Both PCs sent their result.') : t('One PC is still missing; the comparison needs both.')} {t('Game {v}', { v: (pair.story ?? pair.other)?.game ?? '?' })}</p>
        <div className="coop-two">{pc(pair.story, t('Alarielle’s PC'))}{pc(pair.other, t('The partner’s PC'))}</div>
        {!samePatch && <p className="callout warn small">{t('The two did not play with the same co-op patch, so differences say little.')}</p>}
        {c && (
          <>
            <h3>{d ? (d.turn > c.turns[0].turn ? t('The same up to turn {a}, different from turn {b}', { a: d.turn - 1, b: d.turn }) : t('Different from turn {n}', { n: d.turn })) : t('The same on both PCs up to turn {n}', { n: sameUntil(c) })}</h3>
            <div className="coop-turns">{c.turns.map((x) => <div key={x.turn} className={x.state}>{x.turn}</div>)}</div>
            {c.turns.some((x) => x.state === 'none') && <p className="small muted">{t('Only one PC has the faint turns, so they are not compared.')}</p>}
            {!!c.skipped && <p className="small muted">{tn(c.skipped, 'One PC started or loaded the campaign once more alone; that part is not compared.', 'One PC started or loaded the campaign {n} times more alone; those parts are not compared.')}</p>}
            {d && <pre>{d.at && <>{d.at}{'\n'}</>}<u>{d.only === 'both' ? t('Alarielle’s PC') : d.only === 'a' ? t('only on Alarielle’s PC') : t('only on the partner’s PC')}</u>  {d.what}{d.other !== undefined && <>{'\n'}<u>{t('The partner’s PC')}</u>  {d.other}</>}{d.before && <>{'\n'}<s>{t('before it, the same on both:')}</s>  {d.before}</>}</pre>}
          </>
        )}
        {both.map((x, i) => x?.answers.notes && <p key={i} className="coop-says">“{x.answers.notes}” <span className="muted">– {i ? t('The partner’s PC') : t('Alarielle’s PC')}</span></p>)}
        <div className="coop-foot">
          <button className="primary" onClick={() => { void navigator.clipboard.writeText(text); setCopied(true) }}>{copied ? t('Copied') : t('Copy for the fix')}</button>
          {both.map((x, i) => x && <button key={i} className="btn" onClick={() => void window.api.coopSaveLog((x as CoopResult & { id: number }).id, pair)}>{i ? t('Save the partner’s log…') : t('Save Alarielle’s log…')}</button>)}
        </div>
      </div>
    </div>, document.body)
}
