import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AuthorQuestion, Catalog, Mod, ModTarget, Preset } from '@catalog/schema'
import { DEFAULTS, OTHER_APPS, type AuthorKeyInfo, type AuthorStatus, type AuthorWaiting } from '@shared/api'
import wh3lmmIcon from './assets/wh3lmm-icon.png'
import stellarisIcon from './assets/stellaris-icon.png'
import makerLogo from './assets/maker-logo.png' // the app's maker (the catalog repository's owner): their own logo
import { authorByName, catalogNames, formOf, keepMine, modsOfAuthor, opsFromForm, presetForProfile, relatedNames, similarNames, takeOver, type ModForm } from '@shared/authors'
import type { Profile } from '@shared/profile'
import { GAME_SETTINGS, levelLabel } from '@shared/gamesettings'
import { useData } from './data'
import { useEscape } from './escape'
import { useLook } from './look'

/*
 * Mod authors as admins of their own mods (mocks/a1–a5). With an author key (Settings → Mod author) the app shows the
 * "Your mods" tab: quick questions about their mods, what players reported, their mods to edit, a new version in a few
 * clicks, their page and the playsets managed by them. Every change goes through the relay and becomes a GitHub issue the
 * catalog applies with its next update (curator/authors_layer.py).
 */

/**
 * Maintainers may wear the Exalted look to test it, as any author of the catalog (Settings → Look → Preview as): an author
 * with a key shows their own page; anyone else is put together the way the build would (the first picture of their mods,
 * a colour picked by their name) – without the profile picture, which is only fetched for authors with a key.
 */
const PREVIEW_KEY = 'exaltedPreview'
const PREVIEW_COLORS = ['#8e1f3a', '#1f4f52', '#2c3e66', '#4a5a24', '#6b3a1f', '#3d3d44', '#7a5a12', '#5c1f2e']
export function useExaltedPreview(): [string, (name: string) => void] {
  const [name, setName] = useState(() => localStorage.getItem(PREVIEW_KEY) ?? '')
  useEffect(() => {
    const sync = () => setName(localStorage.getItem(PREVIEW_KEY) ?? '')
    window.addEventListener('exalted-preview', sync)
    return () => window.removeEventListener('exalted-preview', sync)
  }, [])
  return [name, (n) => { localStorage.setItem(PREVIEW_KEY, n); window.dispatchEvent(new Event('exalted-preview')) }]
}
/** The maintainer's own works: the apps themselves. */
export const MAINTAINER_WORKS = [wh3lmmIcon, ...OTHER_APPS.map((a) => (a.id === 'stellaris' ? stellarisIcon : '')).filter(Boolean)]
export const PREVIEW_ME = '' // the stored choice for "yourself" (also what nothing chosen means)
export function previewAuthor(catalog: Catalog, name: string, me?: { login: string; avatar?: string } | null): { name: string; color: string; picture?: string; images: string[] } {
  if (name === PREVIEW_ME || !name) {
    if (me) {
      const maker = me.login.toLowerCase() === DEFAULTS.contribRepo.split('/')[0].toLowerCase()
      const picture = maker ? makerLogo : me.avatar
      return { name: me.login, color: PREVIEW_COLORS[hashName(me.login) % PREVIEW_COLORS.length], ...(picture ? { picture } : {}), images: MAINTAINER_WORKS }
    }
    name = catalog.authors?.[0]?.name ?? catalogNames(catalog)[0]?.name ?? 'Mod author'
  }
  const keyed = authorByName(catalog, name)
  if (keyed) return { ...keyed, images: keyed.images ?? [] }
  const mods = modsOfAuthor(catalog, { id: '', names: [name] })
  const images = [...mods].sort((a, b) => (b.images?.length ?? 0) - (a.images?.length ?? 0)).flatMap((m) => m.images?.slice(0, 1).map((i) => i.url) ?? []).slice(0, 8)
  return { name, color: PREVIEW_COLORS[hashName(name) % PREVIEW_COLORS.length], images }
}
function hashName(name: string): number {
  let h = 0
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) >>> 0
  return h
}

const KINDS: Record<string, string> = {
  requires: 'needs', recommends: 'recommends', optional: 'optional add-on', incompatible: 'does not work with', extends: 'builds on', supersedes: 'replaces'
}
const STATUS: Record<string, string> = { stable: 'stable', beta: 'beta', wip: 'work in progress', abandoned: 'abandoned', superseded: 'replaced by another' }

/** "✦ Exalted" next to a name whose author runs their mods in the app; opens their page. */
export function ExaltedMark({ name }: { name: string }) {
  const data = useData()
  const a = authorByName(data.catalog, name)
  if (!a) return null
  return <a className="ex-mark" title={`${a.name} looks after their mods in this app – their page`} onClick={() => data.openAuthor(a.id)}>Exalted</a>
}

/** "Managed by …" on a playset made by or built around an author's mods. */
export function ManagedBy({ preset }: { preset: Preset }) {
  const data = useData()
  const who = (preset.managedBy ?? []).map((id) => data.catalog.authors?.find((a) => a.id === id)).filter(Boolean)
  if (!who.length) return null
  return (
    <span className="managed-by small">
      Managed by{' '}
      {who.map((a, i) => <span key={a!.id}>{i ? ' · ' : ''}<a onClick={(e) => { e.stopPropagation(); data.openAuthor(a!.id) }}>{a!.name}</a></span>)}
    </span>
  )
}

/** An author's page: their words, their links, their mods and playsets. */
export function AuthorPage({ id, onClose }: { id: string; onClose(): void }) {
  const data = useData()
  useEscape(onClose)
  const a = data.catalog.authors?.find((x) => x.id === id)
  if (!a) return null
  const mods = modsOfAuthor(data.catalog, a)
  const playsets = data.catalog.presets.filter((p) => p.managedBy?.includes(a.id))
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer author-page" onClick={(e) => e.stopPropagation()}>
        <button className="drawer-close" title="Close (Esc)" onClick={onClose}>← Close</button>
        <div className="author-page-banner"><ExaltedBanner author={a} width={170} /></div>
        <h2>{a.name} <span className="ex-mark">Exalted</span></h2>
        <p className="muted small">
          Looks after {a.mods} mod{a.mods === 1 ? '' : 's'} in this app{a.since ? ` since ${a.since}` : ''}. What they say about their mods is the last word in the catalog.
          {a.names.length > 1 && <> Also known as {a.names.filter((n) => n !== a.name).join(', ')}.</>}
        </p>
        {a.bio && <div className="author-bio">{a.bio.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>}
        {a.links?.length ? (
          <div className="author-links">
            {a.links.map((l) => <button key={l.url} onClick={() => window.api.openExternal(l.url)}>{l.label}</button>)}
          </div>
        ) : null}
        <h3>Their mods</h3>
        <ul className="plain-list">
          {mods.map((m) => <li key={m.id}><a onClick={() => data.openMod(m.id)}>{m.name}</a> <span className="muted small">{m.summary.split(/(?<=\.)\s/)[0]}</span></li>)}
        </ul>
        {playsets.length > 0 && (
          <>
            <h3>Playsets they manage</h3>
            <ul className="plain-list">
              {playsets.map((p) => <li key={p.id}><a onClick={() => { onClose(); data.openProfile({ preset: p.id }) }}>{p.name}</a></li>)}
            </ul>
          </>
        )}
      </aside>
    </div>
  )
}

/** Settings → Mod author: the key, or a claim with a code on one of the author's pages. */
export function AuthorSettings() {
  const data = useData()
  const [status, setStatus] = useState<(AuthorStatus & { pages?: string[] }) | null>(null)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [names, setNames] = useState<string[]>([])
  const all = useMemo(() => catalogNames(data.catalog), [data.catalog])
  useEffect(() => { window.api.authorStatus().then(setStatus) }, [])
  const changed = (s: AuthorStatus & { pages?: string[] }) => {
    setStatus(s)
    window.dispatchEvent(new Event('author-changed'))
  }
  const run = async (f: () => Promise<AuthorStatus & { pages?: string[] }>) => {
    setBusy(true)
    try { changed(await f()) } finally { setBusy(false) }
  }
  // The same name with a number ("Kerberos 2") comes along, like in an invite; it can be taken off again.
  const pick = (n: string) => setNames((l) => (l.includes(n) ? l.filter((x) => x !== n)
    : [...new Set([...l, n, ...similarNames(all, n).map((s) => s.name)])].slice(0, 5)))
  const suggestions = names.length ? names.flatMap((n) => similarNames(all, n)).filter((x) => !names.includes(x.name)) : []
  return (
    <section>
      <h2>Mod author</h2>
      <p className="small muted">
        For people whose mods are in the catalog. As a mod author you decide about your own mods: their facts, versions, requirements,
        conflicts and load order, the warnings players see, and what players report about them. Your changes reach every player with
        the next catalog update. No GitHub account is needed.
      </p>
      {status?.newKey && (
        <p className="small callout">Your key, shown only this once – keep it somewhere safe to use the app on another PC: <code>{status.newKey}</code></p>
      )}
      {status?.ok ? (
        <p className="small">
          <span className="ok-text">✓ You are {status.author?.names.join(' / ')} in the app ({status.mods?.length ?? 0} mods).</span>{' '}
          <a onClick={() => data.goTab('yours')}>Your mods</a> · <a onClick={() => run(() => window.api.clearAuthorKey())}>Remove key from this PC</a>
        </p>
      ) : (
        <>
          {status?.hasKey && <p className="small warn-text">{status.message}</p>}
          <h3 className="sub">I have an author key</h3>
          <div className="row">
            <input type="password" value={key} placeholder="wh3lmm-author-…" onChange={(e) => setKey(e.target.value)} style={{ width: 340 }} />
            <button disabled={busy || !key.trim()} onClick={() => run(() => window.api.setAuthorKey(key))}>Save key</button>
          </div>
          <p className="small muted">A maintainer sends it to you when they invite you. It is stored encrypted on this PC and only sent to the app's relay.</p>
          <h3 className="sub">Claim your mods yourself</h3>
          {status?.claim ? (
            <>
              <p className="small">
                Your code for {status.claim.names.join(' / ')}: <code>{status.claim.code}</code>{' '}
                <button onClick={() => navigator.clipboard.writeText(status.claim!.code)}>Copy</button>
              </p>
              <ol className="small steps-list">
                <li>Put the code in your Steam profile’s summary or in the description of one of your public Workshop items.</li>
                <li>Click <b>Check now</b>. The app looks at the pages the catalog has for your mods and your profile.</li>
                <li>You can take the code out again afterwards.</li>
              </ol>
              <p className="small muted">
                LoversLab and Nexus Mods block automatic visitors, and adult Workshop items need a login, so the app usually cannot see a
                code there. If your mods are only there, ask for an invite on the app’s LoversLab page instead: you get a key.
              </p>
              <div className="row">
                <button className="primary" disabled={busy} onClick={() => run(() => window.api.authorClaimCheck())}>{busy ? 'Looking…' : 'Check now'}</button>
                <a className="small" onClick={() => run(() => window.api.authorClaim(status.claim!.names))}>New code</a>
              </div>
              {status.message && <p className="small warn-text">{status.message}</p>}
              {status.pages?.length ? <p className="small muted">Looked at: {status.pages.join(' · ')}</p> : null}
            </>
          ) : (
            <>
              <div className="row">
                <select value="" onChange={(e) => e.target.value && pick(e.target.value)} style={{ width: 280 }}>
                  <option value="">Your name in the catalog…</option>
                  {all.slice(0, 400).map((n) => <option key={n.name} value={n.name}>{n.name} – {n.mods} mod{n.mods === 1 ? '' : 's'}</option>)}
                </select>
                {names.map((n) => <button key={n} title="Remove" onClick={() => pick(n)}>{n} ×</button>)}
              </div>
              {suggestions.length > 0 && (
                <p className="small">Also yours? {suggestions.map((s) => <a key={s.name} onClick={() => pick(s.name)}>+ {s.name} ({s.mods})</a>)}</p>
              )}
              <div className="row">
                <button disabled={busy || !names.length} onClick={() => run(() => window.api.authorClaim(names))}>Get my code</button>
              </div>
              {status?.message && <p className="small warn-text">{status.message}</p>}
            </>
          )}
        </>
      )}
    </section>
  )
}

/** Settings → Maintainer: invite an author (a key shown once) and see or revoke the keys. */
/**
 * Names an author's key does not hold yet: the same name with a number (their mods under it are left out – Kerberos'
 * ATB, AZR and CL under "Kerberos 2") and names that share their profile page (perhaps a co-author). Added to the same key.
 */
function MissingNames({ issue, names, onAdded }: { issue: number; names: string[]; onAdded(): void }) {
  const data = useData()
  const { variants, shared } = useMemo(() => relatedNames(data.catalog, names), [data.catalog, names])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!variants.length && !shared.length) return null
  const add = async (n: string) => {
    if (!confirm(`Add "${n}" to the key of ${names[0]}? Their mods under that name become theirs too; the key stays the same.`)) return
    setBusy(true); setError('')
    try { await window.api.addAuthorNames(issue, [n]); onAdded() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const link = (x: { name: string; mods: number }) => <a key={x.name} className={busy ? 'muted' : ''} onClick={() => !busy && add(x.name)}>+ {x.name} ({x.mods})</a>
  return (
    <div className="small">
      {variants.length > 0 && <div className="warn-text">Also listed as: {variants.map(link)} – these mods are not theirs in the app yet</div>}
      {shared.length > 0 && <div className="muted">Same person? (shares a profile page): {shared.map(link)}</div>}
      {error && <div className="warn-text">{error}</div>}
    </div>
  )
}

export function InviteAuthors() {
  const data = useData()
  const all = useMemo(() => catalogNames(data.catalog), [data.catalog])
  const [names, setNames] = useState<string[]>([])
  const [keys, setKeys] = useState<AuthorKeyInfo[] | null>(null)
  const [made, setMade] = useState<{ key: string; names: string[] } | null>(null)
  const [error, setError] = useState('')
  const load = () => window.api.listAuthorKeys().then(setKeys, (e) => setError((e as Error).message))
  useEffect(() => { void load() }, [])
  // Picking a name brings its other spellings along ("Kerberos" → "Kerberos 2", his LoversLab name): a key for one of
  // them alone leaves the author's main mods out. Each can be taken off again if it is someone else.
  const [also, setAlso] = useState<string[]>([])
  const pick = (n: string) => {
    if (names.includes(n)) { setNames(names.filter((x) => x !== n)); return }
    const more = similarNames(all, n).map((s) => s.name).filter((x) => !names.includes(x))
    setNames([...names, n, ...more].slice(0, 5))
    setAlso([...also, ...more])
  }
  const related = useMemo(() => relatedNames(data.catalog, names), [data.catalog, names])
  const suggestions = [...related.variants, ...related.shared]
  return (
    <div className="invite-authors">
      <h3 className="sub">Invite a mod author</h3>
      <div className="row">
        <select value="" onChange={(e) => e.target.value && pick(e.target.value)} style={{ width: 280 }}>
          <option value="">Author…</option>
          {all.slice(0, 400).map((n) => <option key={n.name} value={n.name}>{n.name} – {n.mods} mod{n.mods === 1 ? '' : 's'}</option>)}
        </select>
        {names.map((n) => <button key={n} title="Remove" onClick={() => pick(n)}>{n} ×</button>)}
        <button disabled={!names.length} onClick={async () => {
          setError('')
          try {
            const r = await window.api.inviteAuthor(names)
            setMade({ key: r.key, names })
            setNames([])
            void load()
          } catch (e) { setError((e as Error).message) }
        }}>Create author key</button>
      </div>
      {names.some((n) => also.includes(n)) && (
        <p className="small">Added as the same person: {names.filter((n) => also.includes(n)).join(', ')} – take a name off (×) if it is someone else.</p>
      )}
      {suggestions.length > 0 && <p className="small">Same person? {suggestions.map((s) => <a key={s.name} onClick={() => pick(s.name)}>+ {s.name} ({s.mods})</a>)}</p>}
      {made && (
        <p className="small">
          Key for <b>{made.names.join(' / ')}</b>, shown only once: <code>{made.key}</code> <button onClick={() => navigator.clipboard.writeText(made.key)}>Copy</button>
          <br /><span className="muted">Send it to them yourself, e.g. on Discord. It works for every mod under these names and for mods they add later as their own.</span>
        </p>
      )}
      {error && <p className="small warn-text">{error}</p>}
      {keys && keys.length > 0 && (
        <table className="small author-keys">
          <thead><tr className="muted"><td>Author</td><td>How</td><td>Since</td><td></td></tr></thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k.issue} className={k.open ? '' : 'muted'}>
                <td><b>{k.names.join(' / ')}</b>{k.open && <MissingNames issue={k.issue} names={k.names} onAdded={load} />}</td>
                <td>{k.how}</td>
                <td>{k.since}</td>
                <td className="right">
                  <a onClick={() => window.api.openExternal(k.url)}>Issue</a>
                  {k.open ? <> · <a onClick={async () => { if (confirm(`Revoke the key of ${k.names[0]}? Their changes stay; they cannot make new ones.`)) { await window.api.revokeAuthor(k.issue); void load() } }}>Revoke</a></> : ' · revoked'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="small muted">To lock a field against an author's changes, add it to <code>authorLocks</code> in curator/manual.json; to undo one change, close its issue as not planned.</p>
    </div>
  )
}

const answeredKey = 'authorAnswered'
const readAnswered = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(answeredKey) ?? '{}') } catch { return {} } }

/** The "Your mods" tab. */
export function AuthorView() {
  const data = useData()
  const me = data.author
  const [editing, setEditing] = useState<string | null>(null)
  const [editingPlayset, setEditingPlayset] = useState<string | null>(null)
  const [othersOpen, setOthersOpen] = useState(false)
  const [updating, setUpdating] = useState<string | null>(null)
  const [waiting, setWaiting] = useState<AuthorWaiting[] | null>(null)
  const [answered, setAnswered] = useState(readAnswered)
  const [msg, setMsg] = useState('')
  const look = useLook()
  useEffect(() => { window.api.authorWaiting().then((r) => setWaiting(r.items), () => setWaiting([])) }, [])
  if (!me?.ok || !me.author) return <div className="content"><p className="muted">No author key on this PC. Settings → Mod author.</p></div>
  const mods = modsOfAuthor(data.catalog, me.author).filter((m) => !me.mods || me.mods.includes(m.id) || m.makers?.includes(me.author!.id))
  const mine = new Set(mods.map((m) => m.id))
  const questions = mods.flatMap((m) => (m.questions ?? []).map((q) => ({ m, q }))).filter(({ q }) => !answered[q.id]).slice(0, 5)
  const playsets = data.catalog.presets.filter((p) => p.managedBy?.includes(me.author!.id))
  const others = data.catalog.presets.filter((p) => !p.managedBy?.includes(me.author!.id) && p.entries.some((e) => e.target && 'mod' in e.target && mine.has(e.target.mod)))
  const answer = async (m: Mod, q: AuthorQuestion, value: 'yes' | 'no' | 'unknown') => {
    const r = await window.api.authorEdit(m.id, [{ answer: { question: q.id, value } }])
    setMsg(r.message)
    if (r.ok) {
      const next = { ...readAnswered(), [q.id]: value }
      localStorage.setItem(answeredKey, JSON.stringify(next))
      setAnswered(next)
    }
  }
  if (editing) {
    const m = data.index.mods.get(editing)
    if (m) return <ModEditor mod={m} onClose={() => setEditing(null)} />
  }
  if (editingPlayset) {
    const p = data.catalog.presets.find((x) => x.id === editingPlayset)
    if (p) return <PlaysetEditor preset={p} onClose={() => setEditingPlayset(null)} />
  }
  if (othersOpen) return <OwnEntries presets={others} mine={mine} onClose={() => setOthersOpen(false)} />
  return (
    <div className="content author-view">
      {(() => {
        const page = data.catalog.authors?.find((a) => a.id === me.author!.id)
        const shown = page ?? { name: me.author.names[0], color: '#8e1f3a', images: mods.flatMap((m) => (m.images ?? []).slice(0, 1).map((i) => i.url)).slice(0, 5) }
        return look === 'exalted' ? <ExaltedHero author={shown} line={mods.slice(0, 3).map((m) => m.name).join(' · ')} /> : null
      })()}
      <div className="author-head">
        <h2>Your mods</h2>
        <span className="muted">{me.author.names.join(' / ')} · {mods.length} mods</span>
      </div>
      <p className="small muted">What you change here reaches every player with the next catalog update. Every change is listed publicly on GitHub, and a maintainer can undo it.</p>
      {msg && <p className="small callout">{msg}</p>}
      <div className="author-grid">
        <div>
          {questions.length > 0 && (
            <section className="author-box">
              <h3>Quick questions</h3>
              <p className="small muted">Yes, no or “I don't know” – a yes or no changes the catalog right away; nobody asks twice.</p>
              {questions.map(({ m, q }) => (
                <div key={q.id} className="author-row">
                  <div><div>{q.text}</div><div className="small muted">{q.why}</div></div>
                  <div className="nowrap">
                    <button onClick={() => answer(m, q, 'yes')}>Yes</button> <button onClick={() => answer(m, q, 'no')}>No</button>{' '}
                    <button onClick={() => answer(m, q, 'unknown')}>I don't know</button>
                  </div>
                </div>
              ))}
            </section>
          )}
          <WaitingBox items={waiting} onDone={(n, m) => { setMsg(m); setWaiting((w) => (w ?? []).filter((x) => x.issue !== n)) }} />
          <section className="author-box">
            <h3>Your mods</h3>
            {mods.map((m) => (
              <div key={m.id} className="author-row">
                <div>
                  <a className="plain" onClick={() => data.openMod(m.id)}>{m.name}</a>
                  <div className="small muted">
                    {m.status ? STATUS[m.status] : 'no status'} · {m.knownIssues?.length ?? 0} warnings · in {data.catalog.presets.filter((p) => p.entries.some((e) => e.target && 'mod' in e.target && e.target.mod === m.id)).length} playsets
                    {m.authorUpdate ? ` · your version ${m.authorUpdate.version ?? m.authorUpdate.date}` : ''}
                  </div>
                </div>
                <div className="nowrap"><button onClick={() => setUpdating(m.id)}>New version…</button> <button onClick={() => setEditing(m.id)}>Edit</button></div>
              </div>
            ))}
          </section>
        </div>
        <div>
          <ProfileBox />
          <section className="author-box">
            <h3>Playsets managed by you</h3>
            <p className="small muted">Lists you made or that are built around your mods – you can change everything in them. Players see “Managed by” you on them, and are asked before their profiles take your changes over.</p>
            {playsets.length ? playsets.map((p) => (
              <div key={p.id} className="author-row">
                <div>{p.name}<div className="small muted">{p.entries.length} mods{p.launchTest ? ` · launch-tested ${p.launchTest.game}` : ''}{p.authorChanges?.length ? ` · last changed ${p.authorChanges.at(-1)!.date}` : ''}</div></div>
                <div className="nowrap"><button onClick={() => setEditingPlayset(p.id)}>Edit</button></div>
              </div>
            )) : <p className="small muted">None yet.</p>}
          </section>
          {others.length > 0 && (
            <section className="author-box">
              <h3>Other playsets with your mods</h3>
              <p className="small muted">{others.filter((p) => p.origin !== 'community').length} guides and templates, {others.filter((p) => p.origin === 'community').length} shared setups by players. Here you change only the entries of your own mods: their files, take them out, add a note.</p>
              <div className="row"><button onClick={() => setOthersOpen(true)}>Open</button></div>
            </section>
          )}
        </div>
      </div>
      {updating && data.index.mods.get(updating) && <UpdateDialog mod={data.index.mods.get(updating)!} onClose={(m) => { setUpdating(null); if (m) setMsg(m) }} />}
    </div>
  )
}

function WaitingBox({ items, onDone }: { items: AuthorWaiting[] | null; onDone(issue: number, message: string): void }) {
  const data = useData()
  const [answering, setAnswering] = useState<{ item: AuthorWaiting; action: string } | null>(null)
  const [text, setText] = useState('')
  if (!items?.length) return null
  const decide = async (item: AuthorWaiting, action: string, answer?: string) => {
    const r = await window.api.authorDecide(item.issue, action, answer)
    if (r.ok) onDone(item.issue, r.message)
    else alert(r.message)
  }
  return (
    <section className="author-box">
      <h3>Waiting for you <span className="muted">· {items.length}</span></h3>
      {items.map((i) => (
        <div key={i.issue} className="author-row">
          <div>
            <div><b>{i.kind === 'flag' ? 'Flag' : i.kind === 'hint' ? 'Hint' : 'Fix'}</b> on {data.index.mods.get(i.mod)?.name ?? i.mod}{i.title ? ` · “${i.title}”` : ''}</div>
            <div className="small muted">{i.kind === 'flag' ? `The catalog says: ${i.says ?? ''} · ${i.reports ?? 0} player(s) think it is wrong.` : i.text}</div>
            <div className="small"><a onClick={() => window.api.openExternal(i.url)}>What they wrote</a></div>
          </div>
          <div className="nowrap">
            {i.kind === 'flag' ? (
              <>
                <button onClick={() => { setAnswering({ item: i, action: 'keep' }); setText('') }}>Keep</button>{' '}
                <button onClick={() => { setAnswering({ item: i, action: 'change' }); setText(i.says ?? '') }}>Change…</button>{' '}
                <button onClick={() => decide(i, 'retire')}>Retire</button>
              </>
            ) : (
              <><button onClick={() => decide(i, 'accept')}>{i.kind === 'hint' ? 'Confirm' : 'Accept'}</button> <button onClick={() => decide(i, 'hide')}>{i.kind === 'hint' ? 'Hide' : 'Reject'}</button></>
            )}
          </div>
        </div>
      ))}
      {answering && (
        <div className="author-answer">
          <div className="small">{answering.action === 'keep' ? 'Why it is right (players see this):' : 'The rule’s new wording:'}</div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={!text.trim()} onClick={async () => { await decide(answering.item, answering.action, text); setAnswering(null) }}>Send</button>
            <button onClick={() => setAnswering(null)}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  )
}

const BANNER_COLORS = ['#8e1f3a', '#5c1f2e', '#6b3a1f', '#7a5a12', '#4a5a24', '#1f4f52', '#2c3e66', '#3d3d44']

function ProfileBox() {
  const data = useData()
  const me = data.author!
  const page = data.catalog.authors?.find((a) => a.id === me.author!.id)
  const own = modsOfAuthor(data.catalog, me.author!)
  const pictures = [...new Set(own.flatMap((m) => (m.images ?? []).filter((i) => i.kind === 'cover' || i.kind === 'screenshot').map((i) => i.url)))].slice(0, 40)
  const [open, setOpen] = useState(false)
  const [bio, setBio] = useState(page?.bio ?? '')
  const [links, setLinks] = useState(page?.links?.length ? page.links : [{ label: '', url: '' }])
  const [picture, setPicture] = useState(page?.picture ?? '')
  const [color, setColor] = useState(page?.color ?? BANNER_COLORS[0])
  const [images, setImages] = useState<string[]>(page?.images ?? [])
  const [msg, setMsg] = useState('')
  const preview = { name: page?.name ?? me.author!.names[0], picture: picture || undefined, color, images }
  return (
    <section className="author-box">
      <h3>Your page</h3>
      <p className="small muted">Players open it from “Exalted” next to your name and from “Managed by” on your playsets: your banner, a few words of yours and your links (Patreon, Ko-fi, Discord …). The same banner, picture and works make your Exalted look of the app.</p>
      {!open ? (
        <div className="row">
          <button onClick={() => setOpen(true)}>Edit your page</button>
          {page && <a className="small" onClick={() => data.openAuthor(page.id)}>See it</a>}
        </div>
      ) : (
        <>
          <div className="author-page-edit">
            <ExaltedBanner author={preview} width={150} />
            <div>
              <label className="field">Your picture (a link; your Steam or LoversLab picture by default)
                <input value={picture} placeholder="https://…" onChange={(e) => setPicture(e.target.value)} />
              </label>
              <div className="small">Your banner's colour</div>
              <div className="row">
                {BANNER_COLORS.map((c) => <button key={c} className={`swatch${c === color ? ' on' : ''}`} style={{ background: c }} title={c} onClick={() => setColor(c)} />)}
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Another colour" />
              </div>
            </div>
          </div>
          <div className="small" style={{ marginTop: 8 }}>Pictures of your works for your banner and the background ({images.length}/8; none chosen = the first picture of each of your mods)</div>
          <div className="author-picks">
            {pictures.map((u) => (
              <button key={u} className={`pick${images.includes(u) ? ' on' : ''}${data.blurImages ? ' blur' : ''}`} style={{ backgroundImage: `url("${u}")` }}
                onClick={() => setImages(images.includes(u) ? images.filter((x) => x !== u) : [...images, u].slice(0, 8))}>{images.includes(u) ? images.indexOf(u) + 1 : ''}</button>
            ))}
          </div>
          <textarea className="author-bio-edit" value={bio} placeholder="Who you are, what you make, where players find you." onChange={(e) => setBio(e.target.value)} />
          {links.map((l, i) => (
            <div key={i} className="row">
              <input value={l.label} placeholder="Ko-fi" style={{ width: 120 }} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input value={l.url} placeholder="https://…" style={{ width: 320 }} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
              <a onClick={() => setLinks(links.filter((_, j) => j !== i))}>×</a>
            </div>
          ))}
          <div className="row">
            <a className="small" onClick={() => setLinks([...links, { label: '', url: '' }])}>+ Link</a>
          </div>
          <div className="row">
            <button className="primary" onClick={async () => {
              const r = await window.api.authorProfile({
                bio, links: links.filter((l) => l.label.trim() && l.url.trim()),
                ...(/^https:\/\//.test(picture.trim()) ? { picture: picture.trim() } : {}), color, ...(images.length ? { images } : {})
              })
              setMsg(r.message)
              if (r.ok) setOpen(false)
            }}>Save</button>
            <button onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </>
      )}
      {msg && <p className="small">{msg}</p>}
    </section>
  )
}

/** A new version: the link, what changed, and whether it works with the current game version. */
function UpdateDialog({ mod, onClose }: { mod: Mod; onClose(message?: string): void }) {
  const data = useData()
  useEscape(() => onClose())
  const page = mod.sources.loverslab?.url ?? mod.sources.nexus?.url ?? (mod.sources.steam?.[0] ? `https://steamcommunity.com/sharedfiles/filedetails/?id=${mod.sources.steam[0].id}` : '')
  const [link, setLink] = useState(page)
  const [version, setVersion] = useState('')
  const [note, setNote] = useState('')
  const game = data.scan?.gameVersion?.split(' ')[0]
  const [works, setWorks] = useState(!!game)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <div className="modal-backdrop" onClick={() => onClose()}>
      <div className="modal share" onClick={(e) => e.stopPropagation()}>
        <h3>New version of {mod.name}</h3>
        <p className="small muted">Publish it as always – then tell the app here. Players with it in a profile get a short note.</p>
        <label className="field">Where it is<input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Workshop, LoversLab, Nexus or Discord link" /></label>
        <label className="field">Version (optional)<input value={version} onChange={(e) => setVersion(e.target.value)} placeholder="3.2" /></label>
        <label className="field">What changed (optional, players see it)<textarea value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {game && <label className="check"><input type="checkbox" checked={works} onChange={(e) => setWorks(e.target.checked)} /> It works with the current game version ({game})</label>}
        <p className="small muted">Pack files renamed or added? Change them under Edit → Packs; otherwise nothing else is needed.</p>
        {error && <p className="small warn-text">{error}</p>}
        <div className="row">
          <button className="primary" disabled={busy || !/^https:\/\//.test(link.trim())} onClick={async () => {
            setBusy(true)
            const r = await window.api.authorEdit(mod.id, [{ update: { link: link.trim(), ...(version.trim() ? { version: version.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}), ...(works && game ? { works: game } : {}) } }])
            setBusy(false)
            if (r.ok) onClose(r.message)
            else setError(r.message)
          }}>Tell players</button>
          <button onClick={() => onClose()}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

const TABS = ['About', 'Packs', 'Needs & conflicts', 'Load order', 'Warnings', 'Game settings', 'Support links'] as const

/** Editing one of the author's mods (mocks/a3). */
function ModEditor({ mod, onClose }: { mod: Mod; onClose(): void }) {
  const data = useData()
  const [tab, setTab] = useState<(typeof TABS)[number]>('About')
  const [form, setForm] = useState<ModForm>(() => formOf(mod))
  const [why, setWhy] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const ops = useMemo(() => opsFromForm(mod, form), [mod, form])
  const name = (t: ModTarget) => ('mod' in t ? data.index.mods.get(t.mod)?.name ?? t.mod : 'external' in t ? data.catalog.external.find((e) => e.id === t.external)?.name ?? t.external : JSON.stringify(t))
  const upd = (f: Partial<ModForm>) => setForm((x) => ({ ...x, ...f }))
  const modNames = useMemo(() => new Map(data.catalog.mods.map((m) => [m.name, m.id])), [data.catalog])
  const [newRel, setNewRel] = useState({ kind: 'requires', mod: '', note: '' })
  const [newLo, setNewLo] = useState({ side: 'below' as 'above' | 'below', mod: '' })
  const src = (t: ModTarget, kind?: string) => {
    const r = mod.relations.find((x) => (!kind || x.kind === kind) && JSON.stringify(x.target) === JSON.stringify(t))
    return r ? ({ loverslab: 'from your LoversLab page', steam: 'from the Workshop page', nexus: 'from your Nexus page', discord: 'from Discord', inferred: 'worked out from the packs', community: 'from a player', author: 'from you', wiki: 'from the wiki', user: '' } as Record<string, string>)[r.source.type] ?? '' : 'new'
  }
  return (
    <div className="content author-view">
      <div className="small"><a onClick={onClose}>← Your mods</a></div>
      <div className="author-head"><h2>{mod.name}</h2><span className="muted">editing as its author</span></div>
      <div className="row subtabs">{TABS.map((t) => <button key={t} className={tab === t ? 'primary' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      <div className="author-grid">
        <section className="author-box">
          {tab === 'About' && (
            <>
              <label className="field">Status
                <select value={form.status} onChange={(e) => upd({ status: e.target.value })}>
                  <option value="">–</option>
                  {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="field">Summary (one to three sentences, shown in lists)<textarea value={form.summary} onChange={(e) => upd({ summary: e.target.value })} /></label>
              <label className="field">Description (shown on the mod's page)<textarea className="tall" value={form.description} onChange={(e) => upd({ description: e.target.value })} /></label>
            </>
          )}
          {tab === 'Packs' && (
            <>
              <p className="small muted">The .pack files of your mod. Versions players pick one of share a group name (e.g. “edition”).</p>
              {form.packs.map((p, i) => (
                <div key={i} className="row">
                  <input value={p.file} style={{ width: 300 }} onChange={(e) => upd({ packs: form.packs.map((x, j) => (j === i ? { ...x, file: e.target.value } : x)) })} />
                  <label className="check"><input type="checkbox" checked={!!p.optional} onChange={(e) => upd({ packs: form.packs.map((x, j) => (j === i ? { ...x, optional: e.target.checked || undefined } : x)) })} /> optional</label>
                  <input value={p.exclusiveGroup ?? ''} placeholder="group" style={{ width: 100 }} onChange={(e) => upd({ packs: form.packs.map((x, j) => (j === i ? { ...x, exclusiveGroup: e.target.value || undefined } : x)) })} />
                  <input value={p.note ?? ''} placeholder="note" style={{ width: 220 }} onChange={(e) => upd({ packs: form.packs.map((x, j) => (j === i ? { ...x, note: e.target.value || undefined } : x)) })} />
                  <a onClick={() => upd({ packs: form.packs.filter((_, j) => j !== i) })}>Remove</a>
                </div>
              ))}
              <a className="small" onClick={() => upd({ packs: [...form.packs, { file: '' }] })}>+ Pack file</a>
            </>
          )}
          {tab === 'Needs & conflicts' && (
            <>
              {form.relations.map((r, i) => (
                <div key={i} className="author-row">
                  <div>
                    <div><span className="muted">{KINDS[r.kind] ?? r.kind}</span> {name(r.target)}</div>
                    <input className="note" value={r.note ?? ''} placeholder="why (optional)" onChange={(e) => upd({ relations: form.relations.map((x, j) => (j === i ? { ...x, note: e.target.value || undefined } : x)) })} />
                    <div className="small muted">{src(r.target, r.kind)}</div>
                  </div>
                  <div><a onClick={() => upd({ relations: form.relations.filter((_, j) => j !== i) })}>Remove</a></div>
                </div>
              ))}
              <div className="row">
                <select value={newRel.kind} onChange={(e) => setNewRel({ ...newRel, kind: e.target.value })}>
                  {['requires', 'recommends', 'optional', 'incompatible', 'supersedes'].map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}
                </select>
                <input list="author-mod-names" value={newRel.mod} placeholder="mod name" style={{ width: 280 }} onChange={(e) => setNewRel({ ...newRel, mod: e.target.value })} />
                <input value={newRel.note} placeholder="why (optional)" style={{ width: 220 }} onChange={(e) => setNewRel({ ...newRel, note: e.target.value })} />
                <button disabled={!modNames.has(newRel.mod)} onClick={() => {
                  upd({ relations: [...form.relations, { kind: newRel.kind, target: { mod: modNames.get(newRel.mod)! }, ...(newRel.note ? { note: newRel.note } : {}) }] })
                  setNewRel({ kind: newRel.kind, mod: '', note: '' })
                }}>Add</button>
              </div>
            </>
          )}
          {tab === 'Load order' && (
            <>
              <p className="small muted">Higher in the load order = loaded later = its files win. “Above X” means your mod must win over X.</p>
              {form.loadOrder.map((r, i) => (
                <div key={i} className="author-row">
                  <div><span className="muted">{r.side}</span> {name(r.target)}</div>
                  <div><a onClick={() => upd({ loadOrder: form.loadOrder.filter((_, j) => j !== i) })}>Remove</a></div>
                </div>
              ))}
              <div className="row">
                <select value={newLo.side} onChange={(e) => setNewLo({ ...newLo, side: e.target.value as 'above' | 'below' })}><option value="above">above</option><option value="below">below</option></select>
                <input list="author-mod-names" value={newLo.mod} placeholder="mod name" style={{ width: 280 }} onChange={(e) => setNewLo({ ...newLo, mod: e.target.value })} />
                <button disabled={!modNames.has(newLo.mod)} onClick={() => { upd({ loadOrder: [...form.loadOrder, { side: newLo.side, target: { mod: modNames.get(newLo.mod)! } }] }); setNewLo({ ...newLo, mod: '' }) }}>Add</button>
              </div>
            </>
          )}
          {tab === 'Warnings' && (
            <>
              <label className="field">Known issues players should know (one per line)
                <textarea className="tall" value={form.knownIssues.join('\n')} onChange={(e) => upd({ knownIssues: e.target.value.split('\n') })} />
              </label>
              <label className="field">Install notes (one per line)
                <textarea value={form.installNotes.join('\n')} onChange={(e) => upd({ installNotes: e.target.value.split('\n') })} />
              </label>
              <p className="small muted">Warnings the catalog adds later from players' reports stay next to yours.</p>
            </>
          )}
          {tab === 'Game settings' && (
            <>
              <p className="small muted">Settings your mod needs; the app checks the game's settings file before a list with your mod is played and offers to set them.</p>
              {Object.keys(GAME_SETTINGS).map((key) => {
                const g = form.gameSettings.find((x) => x.key === key)
                const max = GAME_SETTINGS[key as keyof typeof GAME_SETTINGS].levels.length - 1
                return (
                  <div key={key} className="row">
                    <span style={{ width: 140 }}>{GAME_SETTINGS[key as keyof typeof GAME_SETTINGS].label}</span>
                    <select value={g ? String(g.min) : ''} onChange={(e) => {
                      const rest = form.gameSettings.filter((x) => x.key !== key)
                      upd({ gameSettings: e.target.value === '' ? rest : [...rest, { key, min: +e.target.value, reason: g?.reason ?? '' }] })
                    }}>
                      <option value="">not needed</option>
                      {Array.from({ length: max + 1 }, (_, i) => <option key={i} value={i}>at least {levelLabel(key, i)}</option>)}
                    </select>
                    {g && <input value={g.reason} placeholder="why" style={{ width: 320 }} onChange={(e) => upd({ gameSettings: form.gameSettings.map((x) => (x.key === key ? { ...x, reason: e.target.value } : x)) })} />}
                  </div>
                )
              })}
            </>
          )}
          {tab === 'Support links' && (
            <>
              {form.support.map((s, i) => (
                <div key={i} className="row">
                  <input value={s.platform} placeholder="Patreon" style={{ width: 120 }} onChange={(e) => upd({ support: form.support.map((x, j) => (j === i ? { ...x, platform: e.target.value } : x)) })} />
                  <input value={s.url} placeholder="https://…" style={{ width: 360 }} onChange={(e) => upd({ support: form.support.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />
                  <a onClick={() => upd({ support: form.support.filter((_, j) => j !== i) })}>Remove</a>
                </div>
              ))}
              <a className="small" onClick={() => upd({ support: [...form.support, { platform: '', url: '' }] })}>+ Link</a>
            </>
          )}
          <datalist id="author-mod-names">{data.catalog.mods.map((m) => <option key={m.id} value={m.name} />)}</datalist>
        </section>
        <section className="author-box">
          <h3>Your changes</h3>
          {ops.length ? <p className="small">{ops.length} change{ops.length === 1 ? '' : 's'} not saved yet</p> : <p className="small muted">Nothing changed yet.</p>}
          <label className="field">Why (optional, shown with the change)<input value={why} onChange={(e) => setWhy(e.target.value)} /></label>
          <p className="small muted">Saved changes reach every player with the next catalog update (usually within an hour). They are listed publicly as issues of the catalog repository.</p>
          <div className="row">
            <button className="primary" disabled={busy || !ops.length} onClick={async () => {
              setBusy(true)
              const r = await window.api.authorEdit(mod.id, ops, why)
              setBusy(false)
              setMsg(r.message)
            }}>Save changes</button>
            <button onClick={() => setForm(formOf(mod))}>Discard</button>
          </div>
          {msg && <p className="small">{msg}</p>}
        </section>
      </div>
    </div>
  )
}

/* -- The Exalted look (mocks/b5–b7): only for mod authors – iron, parchment, their banner in their colour, their picture
   and their works. Their name is set inside the banner and never runs past its edges. -- */

/** A colour a step darker or lighter (#rrggbb, -1…1). */
export function shade(hex: string, by: number): string {
  const n = parseInt(hex.slice(1), 16)
  const ch = (v: number) => Math.round(by < 0 ? v * (1 + by) : v + (255 - v) * by)
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('')}`
}

let exId = 0
function GoldDefs({ id }: { id: string }) {
  return (
    <>
      <linearGradient id={`${id}-gold`} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="#f7e6ad" /><stop offset=".45" stopColor="#d9b25c" /><stop offset="1" stopColor="#8a6326" />
      </linearGradient>
      <radialGradient id={`${id}-ring`} cx=".38" cy=".32" r=".8">
        <stop offset="0" stopColor="#f3dfa0" /><stop offset=".55" stopColor="#b88d3e" /><stop offset="1" stopColor="#5a3f14" />
      </radialGradient>
    </>
  )
}
const ringPath = (cx: number, cy: number, r: number) =>
  Array.from({ length: 32 }, (_, i) => {
    const a = (i / 32) * Math.PI * 2
    const rr = i % 2 ? r * 0.9 : r
    return `${i ? 'L' : 'M'}${(cx + rr * Math.cos(a)).toFixed(2)} ${(cy + rr * Math.sin(a)).toFixed(2)}`
  }).join(' ') + 'Z'

/** Their picture in a notched gold ring (their initial without a picture). */
export function ExaltedSeal({ author, size = 46 }: { author: { name: string; picture?: string; color: string }; size?: number }) {
  const [id] = useState(() => `ex${++exId}`)
  return (
    <svg className="ex-seal" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <defs><GoldDefs id={id} /><clipPath id={`${id}-c`}><circle cx="24" cy="24" r="17" /></clipPath></defs>
      <path fill={`url(#${id}-ring)`} d={ringPath(24, 24, 23.8)} />
      <circle cx="24" cy="24" r="17" fill={author.color} />
      {author.picture
        ? <image href={author.picture} x="7" y="7" width="34" height="34" clipPath={`url(#${id}-c)`} preserveAspectRatio="xMidYMid slice" />
        : <text x="24" y="30.5" textAnchor="middle" fontFamily="Georgia,serif" fontSize="18" fontWeight="700" fill="#f3dfa0">{author.name[0]?.toUpperCase()}</text>}
      <circle cx="24" cy="24" r="17" fill="none" stroke="#3a2a12" strokeWidth="1.4" />
      <circle cx="24" cy="24" r="18.3" fill="none" stroke="rgba(243,223,160,.7)" strokeWidth=".8" />
    </svg>
  )
}

/** The war banner: their colour, a gold trim, their name (fitted to the cloth), "Exalted" and their picture. */
export function ExaltedBanner({ author, width = 210 }: { author: { name: string; picture?: string; color: string }; width?: number }) {
  const [id] = useState(() => `ex${++exId}`)
  const name = author.name.toUpperCase()
  const room = 98 // the cloth's inner width in the banner's units
  const est = (fs: number) => name.length * fs * 0.74 + (name.length - 1) * fs * 0.12
  const size = Math.max(7, Math.min(17, room / (name.length * 0.86)))
  // Always a fixed width for the name: never wider than the cloth, whatever the font makes of it.
  const nameWidth = Math.min(est(size), room)
  return (
    <svg className="ex-banner" width={width} height={(width * 124) / 132} viewBox="0 0 132 124" aria-label={`${author.name}, Exalted`}>
      <defs>
        <GoldDefs id={id} />
        <linearGradient id={`${id}-cloth`} x1="0" x2="1">
          <stop offset="0" stopColor={shade(author.color, -0.45)} /><stop offset=".5" stopColor={author.color} /><stop offset="1" stopColor={shade(author.color, -0.45)} />
        </linearGradient>
        <clipPath id={`${id}-c`}><circle cx="66" cy="74" r="15" /></clipPath>
      </defs>
      <rect x="0" y="0" width="132" height="6" rx="3" fill={`url(#${id}-gold)`} />
      <circle cx="3" cy="3" r="4" fill={`url(#${id}-gold)`} /><circle cx="129" cy="3" r="4" fill={`url(#${id}-gold)`} />
      <path d="M8 6 H124 V110 L104 100 L86 118 L66 104 L46 118 L28 100 L8 110 Z" fill={`url(#${id}-cloth)`} />
      <path d="M12 9 H120 V105 L104 96 L86 113 L66 100 L46 113 L28 96 L12 105 Z" fill="none" stroke="#d9b25c" strokeWidth="1.2" opacity=".85" />
      <text x="66" y="31" textAnchor="middle" fontFamily="Georgia,'Times New Roman',serif" fontWeight="700" fontSize={size} 
        fill={`url(#${id}-gold)`} stroke="rgba(0,0,0,.35)" strokeWidth=".3" textLength={nameWidth} lengthAdjust="spacingAndGlyphs">{name}</text>
      <text x="66" y="44" textAnchor="middle" fontFamily="'Segoe UI',sans-serif" fontWeight="700" fontSize="5.6" letterSpacing="2" fill="#f0d996">EXALTED</text>
      <path fill={`url(#${id}-ring)`} d={ringPath(66, 74, 21)} />
      <circle cx="66" cy="74" r="15" fill={shade(author.color, -0.3)} />
      {author.picture
        ? <image href={author.picture} x="51" y="59" width="30" height="30" clipPath={`url(#${id}-c)`} preserveAspectRatio="xMidYMid slice" />
        : <text x="66" y="80" textAnchor="middle" fontFamily="Georgia,serif" fontSize="16" fontWeight="700" fill="#f3dfa0">{name[0]}</text>}
      <circle cx="66" cy="74" r="15" fill="none" stroke="#3a2a12" strokeWidth="1.2" />
    </svg>
  )
}

/** The banner over a strip of their works (Your mods, their page). */
export function ExaltedHero({ author, line }: { author: { name: string; picture?: string; color: string; images?: string[] }; line?: string }) {
  const data = useData()
  return (
    <div className={`ex-hero${data.blurImages ? ' blur' : ''}`}>
      <div className="ex-works">{(author.images ?? []).slice(0, 5).map((u) => <div key={u} style={{ backgroundImage: `url("${u}")` }} />)}</div>
      <div className="ex-hero-banner"><ExaltedBanner author={author} /></div>
      {line && <div className="ex-hero-line">{line}</div>}
    </div>
  )
}

/** The title bar's left side in the Exalted look: their picture, their engraved name, their rank. */
export function ExaltedTitle({ author }: { author: { name: string; picture?: string; color: string } }) {
  // A long name ("Platinphoenixx") is set smaller until it fits whole, like the name on the banner; cut only below 12 px.
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      // As wide as the line below it ("Exalted · WH3 Lewd Mod Manager", its own width – styles.css keeps it from
      // stretching to the name): the title block never gets wider for a long name.
      const below = el.nextElementSibling as HTMLElement | null
      if (below) el.style.maxWidth = `${below.offsetWidth}px`
      const fits = () => el.scrollWidth <= el.clientWidth
      let size = 21
      el.style.letterSpacing = ''
      el.style.fontSize = `${size}px`
      while (!fits() && size > 14) el.style.fontSize = `${--size}px`
      if (!fits()) el.style.letterSpacing = '.06em' // a very long name: closer letters before smaller ones
      while (!fits() && size > 11) el.style.fontSize = `${--size}px`
    }
    fit()
    // Again once the fonts are there and whenever the line below changes size (zoom, a late font).
    void document.fonts?.ready.then(fit)
    const below = el.nextElementSibling
    const watch = below && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fit()) : null
    if (below) watch?.observe(below)
    return () => watch?.disconnect()
  }, [author.name])
  return (
    <span className="ex-title">
      <ExaltedSeal author={author} />
      <span className="ex-title-names"><b ref={ref}>{author.name}</b><i>Exalted <span>· WH3 Lewd Mod Manager</span></i></span>
    </span>
  )
}

/** Their works, darkened, behind everything. */
export function ExaltedGallery({ images, blur }: { images: string[]; blur: boolean }) {
  if (!images.length) return null
  return (
    <>
      <div className={`ex-gallery${blur ? ' blur' : ''}`} aria-hidden="true">{images.slice(0, 8).map((u) => <div key={u} style={{ backgroundImage: `url("${u}")` }} />)}</div>
      <div className="ex-vignette" aria-hidden="true" />
    </>
  )
}

/**
 * In a profile: the playset's makers changed it since the profile was made (or since its player last decided). The profile
 * plays the list as it was until its player takes the change over or keeps their list.
 */
export function PlaysetChanged({ profile, onChange }: { profile: Profile; onChange(p: Profile): void }) {
  const data = useData()
  const base = data.catalog.presets.find((p) => p.id === profile.presetId)
  if (!base) return null
  const { pending } = presetForProfile(base, profile)
  if (!pending.length) return null
  const who = [...new Set(pending.map((c) => data.catalog.authors?.find((a) => a.id === c.by)?.name ?? c.by))]
  return (
    <div className="callout playset-changed">
      <div><b>Updated by its makers</b> <span className="muted small">– {who.join(', ')}, {pending.at(-1)!.date}</span></div>
      <ul className="small">{[...new Set(pending.flatMap((c) => c.summary))].map((s) => <li key={s}>{s}</li>)}</ul>
      <div className="small muted">This profile plays the list as it was until you decide. Mid-campaign, keeping it is the safe choice.</div>
      <div className="row">
        <button className="primary" onClick={() => onChange({ ...takeOver(profile, base), updatedAt: new Date().toISOString() })}>Take the changes over</button>
        <button onClick={() => onChange({ ...keepMine(profile, base), updatedAt: new Date().toISOString() })}>Keep my list</button>
      </div>
    </div>
  )
}

type Entry = Preset['entries'][number]
const keyOf = (e: Entry) => (e.target && 'mod' in e.target ? `mod:${e.target.mod}` : `pack:${e.pack.toLowerCase()}`)

/** The packs to load for a mod newly added to a playset: its main files (the first of a pick-one group). */
function packsToAdd(m: Mod): Entry[] {
  const groups = new Set<string>()
  const files = m.packs.filter((p) => {
    if (p.optional) return false
    if (!p.exclusiveGroup) return true
    if (groups.has(p.exclusiveGroup)) return false
    groups.add(p.exclusiveGroup)
    return true
  })
  return (files.length ? files : m.packs.slice(0, 1)).map((p) => ({ pack: p.file, target: { mod: m.id }, from: p.from === 'steam' ? 'steam' : 'download', ...(p.steamId ? { steamId: p.steamId } : {}) }))
}

/** A playset the author manages: everything (mocks/a5). */
function PlaysetEditor({ preset, onClose }: { preset: Preset; onClose(): void }) {
  const data = useData()
  const [tab, setTab] = useState<'order' | 'recommends' | 'tips' | 'text'>('order')
  const [entries, setEntries] = useState<Entry[]>(preset.entries)
  const [recommends, setRecommends] = useState(preset.recommends ?? [])
  const [avoid, setAvoid] = useState(preset.avoid ?? [])
  const [tips, setTips] = useState((preset.tips ?? []).map((t) => ({ target: t.target, text: t.text })))
  const [text, setText] = useState(preset.description ?? '')
  const [add, setAdd] = useState('')
  const [rec, setRec] = useState({ kind: 'recommends' as 'recommends' | 'avoid', mod: '', note: '' })
  const [tip, setTip] = useState({ mod: '', text: '' })
  const [why, setWhy] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const modNames = useMemo(() => new Map(data.catalog.mods.map((m) => [m.name, m.id])), [data.catalog])
  const name = (t?: ModTarget) => (!t ? '' : 'mod' in t ? data.index.mods.get(t.mod)?.name ?? t.mod : 'external' in t ? data.catalog.external.find((e) => e.id === t.external)?.name ?? t.external : JSON.stringify(t))
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const ops: object[] = [
    ...(same(entries, preset.entries) ? [] : [{ setEntries: entries }]),
    ...(same(recommends, preset.recommends ?? []) ? [] : [{ setRecommends: recommends }]),
    ...(same(avoid, preset.avoid ?? []) ? [] : [{ setAvoid: avoid }]),
    ...(same(tips, (preset.tips ?? []).map((t) => ({ target: t.target, text: t.text }))) ? [] : [{ setTips: tips }]),
    ...(text.trim() === (preset.description ?? '').trim() ? [] : [{ setDescription: text }])
  ]
  const move = (i: number, by: number) => {
    const j = i + by
    if (j < 0 || j >= entries.length) return
    const next = [...entries]
    ;[next[i], next[j]] = [next[j], next[i]]
    setEntries(next)
  }
  const files = (e: Entry) => (e.target && 'mod' in e.target ? data.index.mods.get(e.target.mod)?.packs ?? [] : [])
  return (
    <div className="content author-view">
      <div className="small"><a onClick={onClose}>← Your mods</a></div>
      <div className="author-head"><h2>{preset.name}</h2><span className="muted">{preset.source.author ? `by ${preset.source.author} · ` : ''}{entries.length} mods{preset.launchTest ? ` · launch-tested ${preset.launchTest.game}` : ''}</span></div>
      <div className="row subtabs">
        {([['order', 'Load order'], ['recommends', 'Recommends & avoid'], ['tips', 'Good to know'], ['text', 'Text']] as const).map(([k, l]) => (
          <button key={k} className={tab === k ? 'primary' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <div className="author-grid">
        <section className="author-box">
          {tab === 'order' && (
            <>
              <div className="small muted">Top = loaded last = its files win. Play's sizes and the choices are worked out from this list and your recommendations.</div>
              {entries.map((e, i) => (
                <div key={`${e.pack}-${i}`} className={`author-row${same(e, preset.entries[i]) ? '' : ' changed'}`}>
                  <div><span className="muted small">{i + 1}</span> {e.target ? name(e.target) : <span className="muted">{e.pack}</span>}
                    {e.target && <div className="small muted">{files(e).length > 1 ? (
                      <select value={e.pack} onChange={(ev) => setEntries(entries.map((x, j) => (j === i ? { ...x, pack: ev.target.value } : x)))}>
                        {files(e).map((f) => <option key={f.file} value={f.file}>{f.file}</option>)}
                      </select>
                    ) : e.pack}</div>}
                  </div>
                  <div className="nowrap small"><a onClick={() => move(i, -1)}>↑</a> <a onClick={() => move(i, 1)}>↓</a> · <a onClick={() => setEntries(entries.filter((_, j) => j !== i))}>Take out</a></div>
                </div>
              ))}
              <div className="row">
                <input list="author-mod-names" value={add} placeholder="Add a mod (it goes on top; move it where it belongs)" style={{ width: 360 }} onChange={(ev) => setAdd(ev.target.value)} />
                <button disabled={!modNames.has(add)} onClick={() => { const m = data.index.mods.get(modNames.get(add)!)!; setEntries([...packsToAdd(m), ...entries]); setAdd('') }}>Add</button>
              </div>
            </>
          )}
          {tab === 'recommends' && (
            <>
              <h3>Recommended for this playset</h3>
              <p className="small muted">Play's “Extended” size takes all of these; the editor offers them first.</p>
              {recommends.map((r, i) => <div key={i} className="author-row"><div>{name(r.target)}<div className="small muted">{r.note}</div></div><div><a onClick={() => setRecommends(recommends.filter((_, j) => j !== i))}>Remove</a></div></div>)}
              <h3 style={{ marginTop: 14 }}>Leave out</h3>
              <p className="small muted">Never suggested for it, never in one of its sizes – with the reason players see.</p>
              {avoid.map((r, i) => <div key={i} className="author-row"><div>{name(r.target)}<div className="small muted">{r.note}</div></div><div><a onClick={() => setAvoid(avoid.filter((_, j) => j !== i))}>Remove</a></div></div>)}
              <div className="row">
                <select value={rec.kind} onChange={(ev) => setRec({ ...rec, kind: ev.target.value as 'recommends' | 'avoid' })}><option value="recommends">recommend</option><option value="avoid">leave out</option></select>
                <input list="author-mod-names" value={rec.mod} placeholder="mod name" style={{ width: 260 }} onChange={(ev) => setRec({ ...rec, mod: ev.target.value })} />
                <input value={rec.note} placeholder={rec.kind === 'avoid' ? 'why (needed)' : 'why (optional)'} style={{ width: 240 }} onChange={(ev) => setRec({ ...rec, note: ev.target.value })} />
                <button disabled={!modNames.has(rec.mod) || (rec.kind === 'avoid' && !rec.note.trim())} onClick={() => {
                  const item = { target: { mod: modNames.get(rec.mod)! }, ...(rec.note.trim() ? { note: rec.note.trim() } : {}) }
                  if (rec.kind === 'avoid') setAvoid([...avoid, { ...item, note: rec.note.trim() }])
                  else setRecommends([...recommends, item])
                  setRec({ ...rec, mod: '', note: '' })
                }}>Add</button>
              </div>
            </>
          )}
          {tab === 'tips' && (
            <>
              <p className="small muted">Shown as “Good to know” on the playset's page and, for the mods a profile has, before it is played.</p>
              {tips.map((t, i) => <div key={i} className="author-row"><div>{name(t.target)}<div className="small">{t.text}</div></div><div><a onClick={() => setTips(tips.filter((_, j) => j !== i))}>Remove</a></div></div>)}
              <div className="row">
                <input list="author-mod-names" value={tip.mod} placeholder="about which mod" style={{ width: 240 }} onChange={(ev) => setTip({ ...tip, mod: ev.target.value })} />
                <input value={tip.text} placeholder="what players should know" style={{ width: 320 }} onChange={(ev) => setTip({ ...tip, text: ev.target.value })} />
                <button disabled={!modNames.has(tip.mod) || !tip.text.trim()} onClick={() => { setTips([...tips, { target: { mod: modNames.get(tip.mod)! }, text: tip.text.trim() }]); setTip({ mod: '', text: '' }) }}>Add</button>
              </div>
            </>
          )}
          {tab === 'text' && <label className="field">What the playset is and how to play it (shown on its page)<textarea className="tall" value={text} onChange={(ev) => setText(ev.target.value)} /></label>}
          <datalist id="author-mod-names">{data.catalog.mods.map((m) => <option key={m.id} value={m.name} />)}</datalist>
        </section>
        <section className="author-box">
          <h3>Before you save</h3>
          {ops.length ? <p className="small">{ops.length} part{ops.length === 1 ? '' : 's'} changed</p> : <p className="small muted">Nothing changed yet.</p>}
          {preset.launchTest && !same(entries, preset.entries) && <p className="small muted">The last launch test was with the old list, so “launch-tested” shows again only after the next test.</p>}
          <p className="small muted">Players of this playset are asked before their profiles take your changes over; new profiles get them right away.</p>
          <label className="field">Why (optional, shown with the change)<input value={why} onChange={(ev) => setWhy(ev.target.value)} /></label>
          <div className="row">
            <button className="primary" disabled={busy || !ops.length} onClick={async () => {
              setBusy(true)
              const r = await window.api.authorPlayset(preset.id, ops, why)
              setBusy(false)
              setMsg(r.message)
            }}>Save for everyone</button>
            <button onClick={() => { setEntries(preset.entries); setRecommends(preset.recommends ?? []); setAvoid(preset.avoid ?? []); setTips((preset.tips ?? []).map((t) => ({ target: t.target, text: t.text }))); setText(preset.description ?? '') }}>Discard</button>
          </div>
          {msg && <p className="small">{msg}</p>}
        </section>
      </div>
    </div>
  )
}

/** Other people's playsets with the author's mods: only their own entries (mocks/a4). */
function OwnEntries({ presets, mine, onClose }: { presets: Preset[]; mine: Set<string>; onClose(): void }) {
  const data = useData()
  const [msg, setMsg] = useState('')
  const [bulk, setBulk] = useState('')
  const [noting, setNoting] = useState<{ preset: string; mod: string; text: string } | null>(null)
  const myMods = [...mine].map((id) => data.index.mods.get(id)!).filter(Boolean)
  const stale = (m: Mod) => presets.filter((p) => p.entries.some((e) => e.target && 'mod' in e.target && e.target.mod === m.id && !m.packs.some((f) => f.file.toLowerCase() === e.pack.toLowerCase())))
  const send = async (preset: Preset, op: object) => {
    const r = await window.api.authorPlayset(preset.id, [op])
    setMsg(`${preset.name}: ${r.message}`)
  }
  return (
    <div className="content author-view">
      <div className="small"><a onClick={onClose}>← Your mods</a></div>
      <div className="author-head"><h2>Other playsets with your mods</h2><span className="muted">you change only your own entries</span></div>
      {msg && <p className="small callout">{msg}</p>}
      <div className="author-grid">
        <section className="author-box">
          {presets.map((p) => {
            const own = p.entries.filter((e) => e.target && 'mod' in e.target && mine.has(e.target.mod))
            const ids = [...new Set(own.map((e) => (e.target as { mod: string }).mod))]
            return (
              <div key={p.id} className="own-playset">
                <div><b>{p.name}</b> <span className="small muted">{p.origin === 'community' ? 'shared by a player' : p.source.author ? `by ${p.source.author}` : p.origin} · {p.entries.length} entries, {own.length} yours</span></div>
                {ids.map((id) => {
                  const m = data.index.mods.get(id)
                  if (!m) return null
                  const packs = own.filter((e) => (e.target as { mod: string }).mod === id).map((e) => e.pack)
                  const note = p.tips?.find((t) => 'mod' in t.target && t.target.mod === id)?.text ?? ''
                  return (
                    <div key={id} className="author-row">
                      <div>{m.name}<div className="small muted">{packs.join(', ')}</div></div>
                      <div className="nowrap small">
                        {m.packs.length > 1 && (
                          <select value="" onChange={(ev) => ev.target.value && send(p, { own: { mod: id, packs: [ev.target.value] } })}>
                            <option value="">Version ▾</option>
                            {m.packs.map((f) => <option key={f.file} value={f.file}>{f.file}</option>)}
                          </select>
                        )}{' '}
                        <a onClick={() => confirm(`Take ${m.name} out of “${p.name}”?`) && send(p, { own: { mod: id, remove: true } })}>Take out</a> ·{' '}
                        <a onClick={() => setNoting({ preset: p.id, mod: id, text: note })}>Note…</a>
                      </div>
                      {noting?.preset === p.id && noting.mod === id && (
                        <div className="row" style={{ gridColumn: '1 / -1' }}>
                          <input value={noting.text} placeholder="What players of this list should know about it (empty removes your note)" style={{ flex: 1 }}
                            onChange={(ev) => setNoting({ ...noting, text: ev.target.value })} />
                          <button className="primary" onClick={async () => { await send(p, { note: { mod: id, text: noting.text } }); setNoting(null) }}>Save</button>
                          <button onClick={() => setNoting(null)}>Cancel</button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </section>
        <section className="author-box">
          <h3>Change it in every list at once</h3>
          <p className="small muted">For one of your mods: every playset that still loads a file your mod no longer has gets its current files.</p>
          <div className="row">
            <select value={bulk} onChange={(ev) => setBulk(ev.target.value)}>
              <option value="">Your mod…</option>
              {myMods.map((m) => <option key={m.id} value={m.id}>{m.name}{stale(m).length ? ` – ${stale(m).length} with old files` : ''}</option>)}
            </select>
            <button disabled={!bulk} onClick={async () => { const r = await window.api.authorEdit(bulk, [{ currentPacks: true }]); setMsg(r.message) }}>Use its current files everywhere</button>
          </div>
        </section>
      </div>
    </div>
  )
}
