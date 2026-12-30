import { roleName } from './Creators'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AuthorQuestion, Catalog, Mod, ModTarget, Preset } from '@catalog/schema'
import { DEFAULTS, OTHER_APPS, type AuthorKeyInfo, type AuthorStatus, type AuthorWaiting } from '@shared/api'
import wh3lmmIcon from './assets/wh3lmm-icon.png'
import stellarisIcon from './assets/stellaris-icon.png'
import makerLogo from './assets/maker-logo.png' // the app's maker (the catalog repository's owner): their own logo
import { authorByName, catalogNames, formOf, keepMine, modsOfAuthor, opsFromForm, presetForProfile, relatedNames, similarNames, takeOver, targetOf, type ModForm } from '@shared/authors'
import { isShared } from '@shared/setups'
import { templateOf, type Profile } from '@shared/profile'
import { GAME_SETTINGS, levelLabel } from '@shared/gamesettings'
import { useData } from './data'
import { SubscribeButton, authorSubOf } from './Scene'
import { authorSub } from '@shared/feed'
import { statsOn } from '@shared/stats'
import { useEscape } from './escape'
import { useLook } from './look'
import { t, tn, mark } from './i18n'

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
  return <a className="ex-mark" title={t('{name} looks after their mods in this app. Click for their page.', { name: a.name })} onClick={() => data.openAuthor(a.id)}>{t('Exalted')}</a>
}

/** A creator's name that opens their page in the app (an Exalted author's, or a plain one put together from the catalog). */
export function CreatorLink({ name }: { name: string }) {
  const data = useData()
  const a = authorByName(data.catalog, name)
  return <a className="creator-link" onClick={(e) => { e.stopPropagation(); data.openAuthor(a ? a.id : CREATOR + name) }}>{name}</a>
}
const CREATOR = 'creator:'

/** Where a creator is outside the app: their profile pages and support links, from all their mods in the catalog. */
function pagesOf(mods: Mod[], names: string[], /** Others' mods they only helped with: nothing there without their name is theirs. */ helped: Mod[] = []): { label: string; url: string }[] {
  const mine = new Set(names.map((n) => n.toLowerCase()))
  const out = new Map<string, string>()
  for (const m of mods) {
    for (const p of m.authorPages ?? []) {
      if (helped.includes(m) || (p.name && !mine.has(p.name.toLowerCase()))) continue
      out.set(p.url, p.site === 'loverslab' ? t('LoversLab profile') : t('Steam Workshop'))
    }
  }
  for (const m of mods) {
    for (const s of m.support ?? []) if (s.owner ? mine.has(s.owner.toLowerCase()) : !helped.includes(m)) out.set(s.url, `♥ ${s.platform}`)
  }
  return [...out].map(([url, label]) => ({ url, label }))
}

/** "Managed by …" on a playset made by or built around an author's mods. */
export function ManagedBy({ preset }: { preset: Preset }) {
  const data = useData()
  const who = (preset.managedBy ?? []).map((id) => data.catalog.authors?.find((a) => a.id === id)).filter(Boolean)
  if (!who.length) return null
  return (
    <span className="managed-by small">
      {t('Managed by')}{' '}
      {who.map((a, i) => <span key={a!.id}>{i ? ' · ' : ''}<a onClick={(e) => { e.stopPropagation(); data.openAuthor(a!.id) }}>{a!.name}</a></span>)}
    </span>
  )
}

/** "maker of ATB": the author's mod in this list (else their first), by its short name where it has one. */
export function makerOf(catalog: Catalog, preset: Preset, a: { id: string; names: string[] }): string | undefined {
  const theirs = modsOfAuthor(catalog, a)
  const inList = new Set(preset.entries.map((e) => (e.target && 'mod' in e.target ? e.target.mod : '')))
  const m = theirs.find((x) => inList.has(x.id)) ?? theirs[0]
  if (!m) return undefined
  // Its own short name where it gives one ("(ATB)"); a long name of three or more words by its initials ("Alarielle,
  // Temptation's Bloom" → ATB); else the name without what stands in brackets.
  const short = /\(([A-Z]{2,6})\)/.exec(m.name)?.[1]
  const name = m.name.replace(/\s*[([].*?[)\]]/g, '').trim()
  const words = name.split(/[\s,:–-]+/).filter((w) => /^[A-Z]/.test(w))
  return short ?? (name.length > 26 && words.length >= 3 ? words.map((w) => w[0]).join('') : name)
}

/**
 * A setup a mod author shared (mocks/f1, f2): their picture in a gold ring, their name with the Exalted mark, their mod,
 * their words and how it went. Shown first, whatever its votes. `row` is the start page's one-line form.
 */
export function FeaturedSetup({ p, onOpen }: { p: Preset; onOpen(): void }) {
  const data = useData()
  const a = data.catalog.authors?.find((x) => x.id === p.managedBy?.[0])
  if (!a) return null
  const of = makerOf(data.catalog, p, a)
  const ring = <span className="ring" style={a.picture ? { backgroundImage: `url("${a.picture}")` } : undefined}>{a.picture ? null : a.name.slice(0, 1)}</span>
  const votes = p.votes ? `▲ ${p.votes.up} · ▼ ${p.votes.down}` : ''
  const facts = [tn(p.entries.length, '{n} mod', '{n} mods'), p.community?.far ? t('played to {far}', { far: p.community.far }) : '',
    p.uses && statsOn(data.settings) ? tn(p.uses, '{n} player uses it', '{n} players use it') : ''].filter(Boolean).join(' · ')
  const who = <a onClick={(e) => { e.stopPropagation(); data.openAuthor(a.id) }}>{a.name} ✦ {t('Exalted')}</a>
  return (
    <div className="feat" onClick={onOpen}>
      <div className="k">✦ {t("Shared by a mod's maker")}</div>
      <div className="who2">{ring}<div className="tx"><b>{p.name}</b><span className="by">{who}{of ? ' · ' + t('maker of {mod}', { mod: of }) : ''}</span></div></div>
      {p.description && <div className="note">“{p.description.length > 160 ? p.description.slice(0, 157).replace(/\s+\S*$/, '') + ' …' : p.description}”</div>}
      <small>{[facts, votes].filter(Boolean).join(' · ')}</small>
    </div>
  )
}

/** An author's page: their words, their links, their mods and playsets. */
function ModList({ mods, onClose }: { mods: Mod[]; onClose(): void }) {
  const data = useData()
  // The mod's page lies under this one: close it first, Back brings it back.
  return (
    <ul className="plain-list">
      {mods.map((m) => <li key={m.id}><a onClick={() => { onClose(); data.openMod(m.id) }}>{m.name}</a> <span className="muted small">{m.summary.split(/(?<=\.)\s/)[0]}</span></li>)}
    </ul>
  )
}

/** The page of a creator without an author key: their mods in the catalog and where to find them outside the app. */
function CreatorPage({ name, onClose }: { name: string; onClose(): void }) {
  const data = useData()
  const mods = modsOfAuthor(data.catalog, { id: '', names: [name] })
  const helped = data.catalog.mods.filter((m) => m.credits?.some((p) => p.name.toLowerCase() === name.toLowerCase()) && !mods.includes(m))
  const pages = pagesOf([...mods, ...helped], [name], helped)
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer author-page" onClick={(e) => e.stopPropagation()}>
        <button className="drawer-close" title={t('Close (Esc)')} onClick={onClose}>{t('← Close')}</button>
        <h2>{name}</h2>
        <p className="muted small">{mods.length || !helped.length ? tn(mods.length, '{n} mod in the catalog.', '{n} mods in the catalog.') : tn(helped.length, 'Helped with {n} mod in the catalog.', 'Helped with {n} mods in the catalog.')}</p>
        <div className="author-links">
          {mods.length > 0 && <SubscribeButton sub={authorSubOf(data, { ...mods[0], authors: [name] }) ?? authorSub(name)} label />}
          {pages.map((p) => <button key={p.url} onClick={() => window.api.openExternal(p.url)}>{p.label} ↗</button>)}
        </div>
        {mods.length > 0 && <><h3>{t('Their mods')}</h3><ModList mods={mods} onClose={onClose} /></>}
        {helped.length > 0 && <>
          <h3>{t('Helped with')}</h3>
          <ul className="plain-list">
            {helped.map((m) => <li key={m.id}><a onClick={() => { onClose(); data.openMod(m.id) }}>{m.name}</a> <span className="muted small">{m.credits!.filter((p) => p.name.toLowerCase() === name.toLowerCase()).map((p) => roleName(p.role)).join(', ')}</span></li>)}
          </ul>
        </>}
      </aside>
    </div>
  )
}

export function AuthorPage({ id, onClose }: { id: string; onClose(): void }) {
  const data = useData()
  useEscape(onClose)
  const a = data.catalog.authors?.find((x) => x.id === id)
  if (!a) return id.startsWith(CREATOR) ? <CreatorPage name={id.slice(CREATOR.length)} onClose={onClose} /> : null
  const mods = modsOfAuthor(data.catalog, a)
  const pages = pagesOf(mods, a.names)
  const playsets = [...data.catalog.presets, ...(data.catalog.collections ?? [])].filter((p) => p.managedBy?.includes(a.id))
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer author-page" onClick={(e) => e.stopPropagation()}>
        <button className="drawer-close" title={t('Close (Esc)')} onClick={onClose}>{t('← Close')}</button>
        <div className="author-page-banner"><ExaltedBanner author={a} width={170} /></div>
        <h2>{a.name} <span className="ex-mark">{t('Exalted')}</span></h2>
        <p className="muted small">
          {a.since
            ? t(a.mods === 1 ? 'Looks after {n} mod in this app since {since}.' : 'Looks after {n} mods in this app since {since}.', { n: a.mods, since: a.since })
            : tn(a.mods, 'Looks after {n} mod in this app.', 'Looks after {n} mods in this app.')}{' '}
          {t('Their word on their mods is final in the catalog.')}
          {a.names.length > 1 && <> {t('Also known as {names}.', { names: a.names.filter((n) => n !== a.name).join(', ') })}</>}
        </p>
        {a.bio && <div className="author-bio">{a.bio.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>}
        <div className="author-links">
          <SubscribeButton sub={authorSub(a.name, a.id)} label />
          {(a.links ?? []).map((l) => <button key={l.url} onClick={() => window.api.openExternal(l.url)}>{l.label} ↗</button>)}
          {pages.filter((p) => !a.links?.some((l) => l.url === p.url)).map((p) => <button key={p.url} onClick={() => window.api.openExternal(p.url)}>{p.label} ↗</button>)}
        </div>
        <h3>{t('Their mods')}</h3>
        <ModList mods={mods} onClose={onClose} />
        {playsets.length > 0 && (
          <>
            <h3>{t('Playsets they manage')}</h3>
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
      <h2>{t('Mod author')}</h2>
      <p className="small muted">
        {t('Manage your own mods in the catalog: facts, versions, needs, conflicts, load order, warnings and what players report. Your changes reach every player with the next catalog update. No GitHub account needed.')}
      </p>
      {status?.newKey && (
        <p className="small callout">{t('Save your key now. The app shows it only once, and you need it to use the app on another PC:')} <code>{status.newKey}</code></p>
      )}
      {status?.ok ? (
        <p className="small">
          <span className="ok-text">{t((status.mods?.length ?? 0) === 1 ? '✓ You are {names} ({n} mod).' : '✓ You are {names} ({n} mods).', { names: status.author?.names.join(' / ') ?? '', n: status.mods?.length ?? 0 })}</span>{' '}
          <a onClick={() => data.goTab('yours')}>{t('Your mods')}</a> · <a onClick={() => run(() => window.api.clearAuthorKey())}>{t('Remove key from this PC')}</a>
        </p>
      ) : (
        <>
          {status?.hasKey && <p className="small warn-text">{status.message}</p>}
          <h3 className="sub">{t('I have an author key')}</h3>
          <div className="row">
            <input type="password" value={key} placeholder="wh3lmm-author-…" onChange={(e) => setKey(e.target.value)} style={{ width: 340 }} />
            <button disabled={busy || !key.trim()} onClick={() => run(() => window.api.setAuthorKey(key))}>{t('Save key')}</button>
          </div>
          <p className="small muted">{t("You get it from a maintainer. It is stored encrypted on this PC and only sent to the app's relay.")}</p>
          <h3 className="sub">{t('Claim your mods yourself')}</h3>
          {status?.claim ? (
            <>
              <p className="small">
                {t('Your code for {names}:', { names: status.claim.names.join(' / ') })} <code>{status.claim.code}</code>{' '}
                <button onClick={() => navigator.clipboard.writeText(status.claim!.code)}>{t('Copy')}</button>
              </p>
              <ol className="small steps-list">
                <li>{t('Put the code in your Steam profile’s summary or in the description of one of your public Workshop items.')}</li>
                <li>{t('Click “Check now”. The app reads your profile and the pages of your mods in the catalog.')}</li>
                <li>{t('Then you can remove the code again.')}</li>
              </ol>
              <p className="small muted">
                {t('The app cannot read LoversLab, Nexus Mods or adult Workshop pages. If your mods are only there, ask for an invite on the app’s LoversLab page and you get a key.')}
              </p>
              <div className="row">
                <button className="primary" disabled={busy} onClick={() => run(() => window.api.authorClaimCheck())}>{busy ? t('Looking…') : t('Check now')}</button>
                <a className="small" onClick={() => run(() => window.api.authorClaim(status.claim!.names))}>{t('New code')}</a>
              </div>
              {status.message && <p className="small warn-text">{status.message}</p>}
              {status.pages?.length ? <p className="small muted">{t('Looked at: {pages}', { pages: status.pages.join(' · ') })}</p> : null}
            </>
          ) : (
            <>
              <div className="row">
                <select value="" onChange={(e) => e.target.value && pick(e.target.value)} style={{ width: 280 }}>
                  <option value="">{t('Your name in the catalog…')}</option>
                  {all.slice(0, 400).map((n) => <option key={n.name} value={n.name}>{n.name} ({tn(n.mods, '{n} mod', '{n} mods')})</option>)}
                </select>
                {names.map((n) => <button key={n} title={t('Remove')} onClick={() => pick(n)}>{n} ×</button>)}
              </div>
              {suggestions.length > 0 && (
                <p className="small">{t('Also yours?')} {suggestions.map((s) => <a key={s.name} onClick={() => pick(s.name)}>+ {s.name} ({s.mods})</a>)}</p>
              )}
              <div className="row">
                <button disabled={busy || !names.length} onClick={() => run(() => window.api.authorClaim(names))}>{t('Get my code')}</button>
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
    if (!confirm(t('Add "{name}" to the key of {author}? Mods under that name become theirs too. The key stays the same.', { name: n, author: names[0] }))) return
    setBusy(true); setError('')
    try { await window.api.addAuthorNames(issue, [n]); onAdded() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const link = (x: { name: string; mods: number }) => <a key={x.name} className={busy ? 'muted' : ''} onClick={() => !busy && add(x.name)}>+ {x.name} ({x.mods})</a>
  return (
    <div className="small">
      {variants.length > 0 && <div className="warn-text">{t('Also listed as (mods not on their key yet):')} {variants.map(link)}</div>}
      {shared.length > 0 && <div className="muted">{t('Same person? Shares a profile page:')} {shared.map(link)}</div>}
      {error && <div className="warn-text">{error}</div>}
    </div>
  )
}

/**
 * Settings → Maintainer: codes for the supporter look (Astrolabe), for people who supported the app on Ko-fi. A code is
 * shown once to send it on Ko-fi; its issue (label supporter-code) holds only the hash, closing it revokes the code.
 */
export function SupporterCodes() {
  const [made, setMade] = useState<string | null>(null)
  const [codes, setCodes] = useState<{ issue: number; since: string; open: boolean; url: string }[] | null>(null)
  const [error, setError] = useState('')
  // GitHub lists a new issue under its label only a few seconds later: codes made here count at once, and the list is
  // read again a little later (what it does not show yet stays).
  const load = () => window.api.supporterCodes().then((list) => setCodes((prev) => [...list, ...(prev ?? []).filter((c) => !list.some((x) => x.issue === c.issue))]),
    (e) => setError((e as Error).message))
  useEffect(() => { void load() }, [])
  const open = (codes ?? []).filter((c) => c.open).length
  return (
    <div className="invite-authors">
      <h3 className="sub">{t('Supporter codes')}</h3>
      <div className="row">
        <button onClick={async () => {
          setError('')
          try {
            const r = await window.api.makeSupporterCode()
            setMade(r.code)
            setCodes((prev) => [{ issue: r.issue, since: new Date().toISOString().slice(0, 10), open: true, url: '' }, ...(prev ?? [])])
            setTimeout(() => void load(), 8000)
          } catch (e) { setError((e as Error).message) }
        }}>{t('New supporter code')}</button>
        {codes && <span className="small muted">{tn(open, '{n} code handed out', '{n} codes handed out')}</span>}
      </div>
      {made && (
        <p className="small">
          {t('Code, shown only once:')} <code>{made}</code> <button onClick={() => navigator.clipboard.writeText(made)}>{t('Copy')}</button>
          <br /><span className="muted">{t('Send it on Ko-fi. It unlocks Astrolabe on one PC at a time; close its issue on GitHub to revoke it.')}</span>
        </p>
      )}
      {error && <p className="small warn-text">{error}</p>}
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
      <h3 className="sub">{t('Invite a mod author')}</h3>
      <div className="row">
        <select value="" onChange={(e) => e.target.value && pick(e.target.value)} style={{ width: 280 }}>
          <option value="">{t('Author…')}</option>
          {all.slice(0, 400).map((n) => <option key={n.name} value={n.name}>{n.name} ({tn(n.mods, '{n} mod', '{n} mods')})</option>)}
        </select>
        {names.map((n) => <button key={n} title={t('Remove')} onClick={() => pick(n)}>{n} ×</button>)}
        <button disabled={!names.length} onClick={async () => {
          setError('')
          try {
            const r = await window.api.inviteAuthor(names)
            setMade({ key: r.key, names })
            setNames([])
            void load()
          } catch (e) { setError((e as Error).message) }
        }}>{t('Create author key')}</button>
      </div>
      {names.some((n) => also.includes(n)) && (
        <p className="small">{t('Added as the same person: {names}. Take a name off (×) if it is someone else.', { names: names.filter((n) => also.includes(n)).join(', ') })}</p>
      )}
      {suggestions.length > 0 && <p className="small">{t('Same person?')} {suggestions.map((s) => <a key={s.name} onClick={() => pick(s.name)}>+ {s.name} ({s.mods})</a>)}</p>}
      {made && (
        <p className="small">
          {t('Key for {names}, shown only once:', { names: made.names.join(' / ') })} <code>{made.key}</code> <button onClick={() => navigator.clipboard.writeText(made.key)}>{t('Copy')}</button>
          <br /><span className="muted">{t('Send it to them yourself, e.g. on Discord. It covers every mod under these names and mods they add later.')}</span>
        </p>
      )}
      {error && <p className="small warn-text">{error}</p>}
      {keys && keys.length > 0 && (
        <table className="small author-keys">
          <thead><tr className="muted"><td>{t('Author')}</td><td>{t('How')}</td><td>{t('Since')}</td><td></td></tr></thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k.issue} className={k.open ? '' : 'muted'}>
                <td><b>{k.names.join(' / ')}</b>{k.open && <MissingNames issue={k.issue} names={k.names} onAdded={load} />}</td>
                <td>{k.how}</td>
                <td>{k.since}</td>
                <td className="right">
                  <a onClick={() => window.api.openExternal(k.url)}>{t('Issue')}</a>
                  {k.open ? <> · <a onClick={async () => { if (confirm(t('Revoke the key of {name}? Their changes stay, but they cannot make new ones.', { name: k.names[0] }))) { await window.api.revokeAuthor(k.issue); void load() } }}>{t('Revoke')}</a></> : ` · ${t('revoked')}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="small muted">{t("To lock a field against an author's changes, add it to authorLocks in curator/manual.json. To undo a change, close its issue as not planned.")}</p>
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
  if (!me?.ok || !me.author) return <div className="content"><p className="muted">{t('No author key on this PC. Add one under Settings → Mod author.')}</p></div>
  const mods = modsOfAuthor(data.catalog, me.author).filter((m) => !me.mods || me.mods.includes(m.id) || m.makers?.includes(me.author!.id))
  const mine = new Set(mods.map((m) => m.id))
  const questions = mods.flatMap((m) => (m.questions ?? []).map((q) => ({ m, q }))).filter(({ q }) => !answered[q.id]).slice(0, 5)
  const lists = [...data.catalog.presets, ...(data.catalog.collections ?? [])]
  const playsets = lists.filter((p) => p.managedBy?.includes(me.author!.id))
  const others = lists.filter((p) => !p.managedBy?.includes(me.author!.id) && p.entries.some((e) => e.target && 'mod' in e.target && mine.has(e.target.mod)))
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
    const p = templateOf(data.catalog, editingPlayset)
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
        <h2>{t('Your mods')}</h2>
        <span className="muted">{me.author.names.join(' / ')} · {tn(mods.length, '{n} mod', '{n} mods')}</span>
      </div>
      <p className="small muted">{t('Your changes reach every player with the next catalog update. Each one is public on GitHub, and a maintainer can undo it.')}</p>
      {msg && <p className="small callout">{msg}</p>}
      <div className="author-grid">
        <div>
          {questions.length > 0 && (
            <section className="author-box">
              <h3>{t('Quick questions')}</h3>
              <p className="small muted">{t('A yes or no changes the catalog right away. You are never asked twice.')}</p>
              {questions.map(({ m, q }) => (
                <div key={q.id} className="author-row">
                  <div><div>{q.text}</div><div className="small muted">{q.why}</div></div>
                  <div className="nowrap">
                    <button onClick={() => answer(m, q, 'yes')}>{t('Yes')}</button> <button onClick={() => answer(m, q, 'no')}>{t('No')}</button>{' '}
                    <button onClick={() => answer(m, q, 'unknown')}>{t("I don't know")}</button>
                  </div>
                </div>
              ))}
            </section>
          )}
          <WaitingBox items={waiting} onDone={(n, m) => { setMsg(m); setWaiting((w) => (w ?? []).filter((x) => x.issue !== n)) }} />
          <section className="author-box">
            <h3>{t('Your mods')}</h3>
            {mods.map((m) => (
              <div key={m.id} className="author-row">
                <div>
                  <a className="plain" onClick={() => data.openMod(m.id)}>{m.name}</a>
                  <div className="small muted">
                    {m.status ? t(STATUS[m.status]) : t('no status')} · {tn(m.knownIssues?.length ?? 0, '{n} warning', '{n} warnings')} · {tn(data.catalog.presets.filter((p) => p.entries.some((e) => e.target && 'mod' in e.target && e.target.mod === m.id)).length, 'in {n} playset', 'in {n} playsets')}
                    {m.authorUpdate ? ` · ${t('your version {version}', { version: m.authorUpdate.version ?? m.authorUpdate.date })}` : ''}
                  </div>
                </div>
                <div className="nowrap"><button onClick={() => setUpdating(m.id)}>{t('New version…')}</button> <button onClick={() => setEditing(m.id)}>{t('Edit')}</button></div>
              </div>
            ))}
          </section>
        </div>
        <div>
          <ProfileBox />
          <section className="author-box">
            <h3>{t('Playsets managed by you')}</h3>
            <p className="small muted">{t('You can change everything in these lists. Players see your name on them and are asked before their profiles take your changes.')}</p>
            {playsets.length ? playsets.map((p) => (
              <div key={p.id} className="author-row">
                <div>{p.name}<div className="small muted">{tn(p.entries.length, '{n} mod', '{n} mods')}{p.launchTest ? ` · ${t('launch-tested {game}', { game: p.launchTest.game })}` : ''}{p.authorChanges?.length ? ` · ${t('last changed {date}', { date: p.authorChanges.at(-1)!.date })}` : ''}</div></div>
                <div className="nowrap"><button onClick={() => setEditingPlayset(p.id)}>{t('Edit')}</button></div>
              </div>
            )) : <p className="small muted">{t('None yet.')}</p>}
          </section>
          {others.length > 0 && (
            <section className="author-box">
              <h3>{t('Other playsets with your mods')}</h3>
              <p className="small muted">{t('{guides} guides and templates, {shared} shared by players. You can change only your own mods in them: their files, take them out or add a note.', { guides: others.filter((p) => !isShared(p)).length, shared: others.filter(isShared).length })}</p>
              <div className="row"><button onClick={() => setOthersOpen(true)}>{t('Open')}</button></div>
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
      <h3>{t('Waiting for you')} <span className="muted">· {items.length}</span></h3>
      {items.map((i) => (
        <div key={i.issue} className="author-row">
          <div>
            <div><b>{i.kind === 'flag' ? t('Flag') : i.kind === 'hint' ? t('Hint') : t('Fix')}</b> {t('on {mod}', { mod: data.index.mods.get(i.mod)?.name ?? i.mod })}{i.title ? ` · “${i.title}”` : ''}</div>
            <div className="small muted">{i.kind === 'flag' ? `${t('The catalog says: {says}', { says: i.says ?? '' })} · ${tn(i.reports ?? 0, '{n} player thinks it is wrong.', '{n} players think it is wrong.')}` : i.text}</div>
            <div className="small"><a onClick={() => window.api.openExternal(i.url)}>{t('What they wrote')}</a></div>
          </div>
          <div className="nowrap">
            {i.kind === 'flag' ? (
              <>
                <button onClick={() => { setAnswering({ item: i, action: 'keep' }); setText('') }}>{t('Keep')}</button>{' '}
                <button onClick={() => { setAnswering({ item: i, action: 'change' }); setText(i.says ?? '') }}>{t('Change…')}</button>{' '}
                <button onClick={() => decide(i, 'retire')}>{t('Retire')}</button>
              </>
            ) : (
              <><button onClick={() => decide(i, 'accept')}>{i.kind === 'hint' ? t('Confirm') : t('Accept')}</button> <button onClick={() => decide(i, 'hide')}>{i.kind === 'hint' ? t('Hide') : t('Reject')}</button></>
            )}
          </div>
        </div>
      ))}
      {answering && (
        <div className="author-answer">
          <div className="small">{answering.action === 'keep' ? t('Why it is right (players see this):') : t('New wording of the rule:')}</div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={!text.trim()} onClick={async () => { await decide(answering.item, answering.action, text); setAnswering(null) }}>{t('Send')}</button>
            <button onClick={() => setAnswering(null)}>{t('Cancel')}</button>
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
  // Their support pages: as they titled them last, else what the catalog found on their mods' pages.
  const found = [...new Map(own.filter((m) => me.author!.names.some((n) => n.toLowerCase() === m.authors[0]?.toLowerCase())).flatMap((m) => (m.support ?? []).filter((s) => !s.owner).map((s) => [s.url.toLowerCase(), { platform: s.platform, url: s.url }] as const))).values()]
  const [support, setSupport] = useState(page?.support ?? found)
  const [msg, setMsg] = useState('')
  const preview = { name: page?.name ?? me.author!.names[0], picture: picture || undefined, color, images }
  return (
    <section className="author-box">
      <h3>{t('Your page')}</h3>
      <p className="small muted">{t('Your banner, a few words and your links (Patreon, Ko-fi, Discord …). Players open it from “Exalted” next to your name. The same banner and pictures make your Exalted look.')}</p>
      {!open ? (
        <div className="row">
          <button onClick={() => setOpen(true)}>{t('Edit your page')}</button>
          {page && <a className="small" onClick={() => data.openAuthor(page.id)}>{t('See it')}</a>}
        </div>
      ) : (
        <>
          <div className="author-page-edit">
            <ExaltedBanner author={preview} width={150} />
            <div>
              <label className="field">{t('Your picture (a link; empty uses your Steam or LoversLab picture)')}
                <input value={picture} placeholder="https://…" onChange={(e) => setPicture(e.target.value)} />
              </label>
              <div className="small">{t("Your banner's colour")}</div>
              <div className="row">
                {BANNER_COLORS.map((c) => <button key={c} className={`swatch${c === color ? ' on' : ''}`} style={{ background: c }} title={c} onClick={() => setColor(c)} />)}
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title={t('Another colour')} />
              </div>
            </div>
          </div>
          <div className="small" style={{ marginTop: 8 }}>{t('Pictures of your work for the banner and background ({n}/8). None picked: the first picture of each mod.', { n: images.length })}</div>
          <div className="author-picks">
            {pictures.map((u) => (
              <button key={u} className={`pick${images.includes(u) ? ' on' : ''}${data.blurImages ? ' blur' : ''}`} style={{ backgroundImage: `url("${u}")` }}
                onClick={() => setImages(images.includes(u) ? images.filter((x) => x !== u) : [...images, u].slice(0, 8))}>{images.includes(u) ? images.indexOf(u) + 1 : ''}</button>
            ))}
          </div>
          <textarea className="author-bio-edit" value={bio} placeholder={t('Who you are, what you make, where players find you.')}onChange={(e) => setBio(e.target.value)} />
          {links.map((l, i) => (
            <div key={i} className="row">
              <input value={l.label} placeholder="Ko-fi" style={{ width: 120 }} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input value={l.url} placeholder="https://…" style={{ width: 320 }} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
              <a onClick={() => setLinks(links.filter((_, j) => j !== i))}>×</a>
            </div>
          ))}
          <div className="row">
            <a className="small" onClick={() => setLinks([...links, { label: '', url: '' }])}>{t('+ Link')}</a>
          </div>
          <h4>♥ {t('Your support links')}</h4>
          <p className="small muted">{t('Shown under ♥ Support at all your mods, in this order and with your titles. They replace what the app found on your mods’ pages.')}</p>
          {support.map((l, i) => (
            <div key={i} className="row">
              <input value={l.platform} placeholder={t('Title, e.g. Buy me a coffee')} style={{ width: 200 }} maxLength={40} onChange={(e) => setSupport(support.map((x, j) => (j === i ? { ...x, platform: e.target.value } : x)))} />
              <input value={l.url} placeholder="https://…" style={{ width: 320 }} onChange={(e) => setSupport(support.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
              {i > 0 && <a title={t('Move up')} onClick={() => setSupport(support.map((x, j) => (j === i - 1 ? support[i] : j === i ? support[i - 1] : x)))}>↑</a>}
              <a onClick={() => setSupport(support.filter((_, j) => j !== i))}>×</a>
            </div>
          ))}
          <div className="row">
            <a className="small" onClick={() => setSupport([...support, { platform: '', url: '' }])}>{t('+ Link')}</a>
          </div>
          <div className="row">
            <button className="primary" onClick={async () => {
              const r = await window.api.authorProfile({
                support: support.filter((l) => /^https:\/\//.test(l.url.trim())).map((l) => ({ platform: l.platform.trim() || new URL(l.url.trim()).hostname.replace(/^www\./, ''), url: l.url.trim() })),
                bio, links: links.filter((l) => l.label.trim() && l.url.trim()),
                ...(/^https:\/\//.test(picture.trim()) ? { picture: picture.trim() } : {}), color, ...(images.length ? { images } : {})
              })
              setMsg(r.message)
              if (r.ok) setOpen(false)
            }}>{t('Save')}</button>
            <button onClick={() => setOpen(false)}>{t('Cancel')}</button>
          </div>
        </>
      )}
      {msg && <p className="small">{msg}</p>}
    </section>
  )
}

/** A new version: the link, what changed, and whether it works with the current game version. */
export function UpdateDialog({ mod, text, onClose }: { mod: Mod; /** What changed, to start with. */ text?: string; onClose(message?: string): void }) {
  const data = useData()
  useEscape(() => onClose())
  const page = mod.sources.loverslab?.url ?? mod.sources.nexus?.url ?? (mod.sources.steam?.[0] ? `https://steamcommunity.com/sharedfiles/filedetails/?id=${mod.sources.steam[0].id}` : '')
  const [link, setLink] = useState(page)
  const [version, setVersion] = useState('')
  const [note, setNote] = useState(text ?? '')
  const game = data.scan?.gameVersion?.split(' ')[0]
  const [works, setWorks] = useState(!!game)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <div className="modal-backdrop" onClick={() => onClose()}>
      <div className="modal share" onClick={(e) => e.stopPropagation()}>
        <h3>{t('New version of {mod}', { mod: mod.name })}</h3>
        <p className="small muted">{t('Publish it as usual, then tell the app here. Players who have it in a profile get a short note.')}</p>
        <label className="field">{t('Link')}<input value={link} onChange={(e) => setLink(e.target.value)} placeholder={t('Workshop, LoversLab, Nexus or Discord link')} /></label>
        <label className="field">{t('Version (optional)')}<input value={version} onChange={(e) => setVersion(e.target.value)} placeholder="3.2" /></label>
        <label className="field">{t('What changed (optional, players see it)')}<textarea value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {game && <label className="check"><input type="checkbox" checked={works} onChange={(e) => setWorks(e.target.checked)} /> {t('It works with the current game version ({game})', { game })}</label>}
        <p className="small muted">{t('Renamed or added pack files? Change them under Edit → Packs.')}</p>
        {error && <p className="small warn-text">{error}</p>}
        <div className="row">
          <button className="primary" disabled={busy || !/^https:\/\//.test(link.trim())} onClick={async () => {
            setBusy(true)
            const r = await window.api.authorEdit(mod.id, [{ update: { link: link.trim(), ...(version.trim() ? { version: version.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}), ...(works && game ? { works: game } : {}) } }])
            setBusy(false)
            if (r.ok) onClose(r.message)
            else setError(r.message)
          }}>{t('Tell players')}</button>
          <button onClick={() => onClose()}>{t('Cancel')}</button>
        </div>
      </div>
    </div>
  )
}

const TABS = ['About', 'Packs', 'Needs & conflicts', 'Load order', 'Warnings', 'Game settings', 'Who helped'] as const

/** A mod's pictures by their addresses, seen as they are: the first is the cover. */
function PictureList({ urls, onChange }: { urls: string[]; onChange(urls: string[]): void }) {
  const [add, setAdd] = useState('')
  return (
    <div className="field">{t('Pictures (the first is the cover)')}
      <div className="author-pics">
        {urls.map((u, i) => (
          <div key={u} className={i ? '' : 'cover'}>
            <img src={u} referrerPolicy="no-referrer" alt="" />
            <span className="small">{i > 0 && <a onClick={() => onChange([u, ...urls.filter((x) => x !== u)])}>{t('Make it the cover')}</a>} <a onClick={() => onChange(urls.filter((x) => x !== u))}>{t('Remove')}</a></span>
          </div>
        ))}
      </div>
      <div className="row">
        <input value={add} placeholder={t('Address of a picture, https://…')} style={{ width: 360 }} onChange={(e) => setAdd(e.target.value)} />
        <button disabled={!/^https:\/\/\S{4,}$/.test(add.trim()) || urls.includes(add.trim()) || urls.length >= 12} onClick={() => { onChange([...urls, add.trim()]); setAdd('') }}>{t('Add')}</button>
      </div>
    </div>
  )
}

/** Editing one of the author's mods (mocks/a3). */
function ModEditor({ mod, onClose }: { mod: Mod; onClose(): void }) {
  const data = useData()
  const [tab, setTab] = useState<(typeof TABS)[number]>('About')
  const [form, setForm] = useState<ModForm>(() => formOf(mod))
  const [why, setWhy] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const ops = useMemo(() => opsFromForm(mod, form), [mod, form])
  const name = (tg: ModTarget) => ('mod' in tg ? data.index.mods.get(tg.mod)?.name ?? tg.mod : 'external' in tg ? data.catalog.external.find((e) => e.id === tg.external)?.name ?? tg.external : 'steamId' in tg ? t('Workshop item {id}, not in the catalog yet', { id: tg.steamId }) : tg.pack)
  const upd = (f: Partial<ModForm>) => setForm((x) => ({ ...x, ...f }))
  const target = (text: string) => targetOf(data.catalog, data.index, text)
  const [newRel, setNewRel] = useState({ kind: 'requires', mod: '', note: '' })
  const [newLo, setNewLo] = useState({ side: 'below' as 'above' | 'below', mod: '' })
  const src = (tg: ModTarget, kind?: string) => {
    const r = mod.relations.find((x) => (!kind || x.kind === kind) && JSON.stringify(x.target) === JSON.stringify(tg))
    if (!r) return t('new')
    const from = ({ loverslab: mark('from your LoversLab page'), steam: mark('from the Workshop page'), nexus: mark('from your Nexus page'), discord: mark('from Discord'), inferred: mark('worked out from the packs'), community: mark('from a player'), author: mark('from you'), wiki: mark('from the wiki'), user: '' } as Record<string, string>)[r.source.type] ?? ''
    return from ? t(from) : ''
  }
  return (
    <div className="content author-view">
      <div className="small"><a onClick={onClose}>{t('← Your mods')}</a></div>
      <div className="author-head"><h2>{mod.name}</h2><span className="muted">{t('editing as its author')}</span></div>
      <div className="row subtabs">{TABS.map((x) => <button key={x} className={tab === x ? 'primary' : ''} onClick={() => setTab(x)}>{t(x)}</button>)}</div>
      <div className="author-grid">
        <section className="author-box">
          {tab === 'About' && (
            <>
              <label className="field">{t('Status')}
                <select value={form.status} onChange={(e) => upd({ status: e.target.value })}>
                  <option value="">–</option>
                  {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
                </select>
              </label>
              <label className="field">{t('Summary (one to three sentences, shown in lists)')}<textarea value={form.summary} onChange={(e) => upd({ summary: e.target.value })} /></label>
              <label className="field">{t("Description (shown on the mod's page)")}<textarea className="tall" value={form.description} onChange={(e) => upd({ description: e.target.value })} /></label>
              <PictureList urls={form.images} onChange={(images) => upd({ images })} />
              {form.headline && (
                <>
                  <h3>{t('On the start page')}</h3>
                  <p className="small muted">{t('The app leads with this mod until {date}. Its title and text there are yours.', { date: mod.featured!.until })}</p>
                  <label className="field">{t('Title')}<input value={form.headline.title} maxLength={60} onChange={(e) => upd({ headline: { ...form.headline!, title: e.target.value } })} /></label>
                  <label className="field">{t('Text (one or two sentences)')}<textarea value={form.headline.text} maxLength={240} onChange={(e) => upd({ headline: { ...form.headline!, text: e.target.value } })} /></label>
                </>
              )}
            </>
          )}
          {tab === 'Packs' && (
            <>
              <p className="small muted">{t('Your mod’s .pack files. Versions players pick one of share a group name (e.g. “edition”).')}</p>
              {form.packs.map((p, i) => (
                <div key={i} className="row">
                  <input value={p.file} style={{ width: 300 }} onChange={(e) => upd({ packs: form.packs.map((x, j) => (j === i ? { ...x, file: e.target.value } : x)) })} />
                  <label className="check"><input type="checkbox" checked={!!p.optional} onChange={(e) => upd({ packs: form.packs.map((x, j) => (j === i ? { ...x, optional: e.target.checked || undefined } : x)) })} /> {t('optional')}</label>
                  <input value={p.exclusiveGroup ?? ''} placeholder={t('group')} style={{ width: 100 }} onChange={(e) => upd({ packs: form.packs.map((x, j) => (j === i ? { ...x, exclusiveGroup: e.target.value || undefined } : x)) })} />
                  <input value={p.note ?? ''} placeholder={t('note')} style={{ width: 220 }} onChange={(e) => upd({ packs: form.packs.map((x, j) => (j === i ? { ...x, note: e.target.value || undefined } : x)) })} />
                  <a onClick={() => upd({ packs: form.packs.filter((_, j) => j !== i) })}>{t('Remove')}</a>
                </div>
              ))}
              <a className="small" onClick={() => upd({ packs: [...form.packs, { file: '' }] })}>{t('+ Pack file')}</a>
            </>
          )}
          {tab === 'Needs & conflicts' && (
            <>
              {form.relations.map((r, i) => (
                <div key={i} className="author-row">
                  <div>
                    <div><span className="muted">{KINDS[r.kind] ? t(KINDS[r.kind]) : r.kind}</span> {name(r.target)}</div>
                    <input className="note" value={r.note ?? ''} placeholder={t('why (optional)')} onChange={(e) => upd({ relations: form.relations.map((x, j) => (j === i ? { ...x, note: e.target.value || undefined } : x)) })} />
                    <div className="small muted">{src(r.target, r.kind)}</div>
                  </div>
                  <div><a onClick={() => upd({ relations: form.relations.filter((_, j) => j !== i) })}>{t('Remove')}</a></div>
                </div>
              ))}
              <div className="row">
                <select value={newRel.kind} onChange={(e) => setNewRel({ ...newRel, kind: e.target.value })}>
                  {['requires', 'recommends', 'optional', 'incompatible', 'supersedes'].map((k) => <option key={k} value={k}>{t(KINDS[k])}</option>)}
                </select>
                <input list="author-mod-names" value={newRel.mod} placeholder={t('mod name or Workshop link')} style={{ width: 280 }} onChange={(e) => setNewRel({ ...newRel, mod: e.target.value })} />
                <input value={newRel.note} placeholder={t('why (optional)')} style={{ width: 220 }} onChange={(e) => setNewRel({ ...newRel, note: e.target.value })} />
                <button disabled={!target(newRel.mod)} onClick={() => {
                  upd({ relations: [...form.relations, { kind: newRel.kind, target: target(newRel.mod)!, ...(newRel.note ? { note: newRel.note } : {}) }] })
                  setNewRel({ kind: newRel.kind, mod: '', note: '' })
                }}>{t('Add')}</button>
              </div>
            </>
          )}
          {tab === 'Load order' && (
            <>
              <p className="small muted">{t('Higher = loaded later = its files win. “Above X” means your mod wins over X.')}</p>
              {form.loadOrder.map((r, i) => (
                <div key={i} className="author-row">
                  <div><span className="muted">{r.side === 'above' ? t('above') : t('below')}</span> {name(r.target)}</div>
                  <div><a onClick={() => upd({ loadOrder: form.loadOrder.filter((_, j) => j !== i) })}>{t('Remove')}</a></div>
                </div>
              ))}
              <div className="row">
                <select value={newLo.side} onChange={(e) => setNewLo({ ...newLo, side: e.target.value as 'above' | 'below' })}><option value="above">{t('above')}</option><option value="below">{t('below')}</option></select>
                <input list="author-mod-names" value={newLo.mod} placeholder={t('mod name or Workshop link')} style={{ width: 280 }} onChange={(e) => setNewLo({ ...newLo, mod: e.target.value })} />
                <button disabled={!target(newLo.mod)} onClick={() => { upd({ loadOrder: [...form.loadOrder, { side: newLo.side, target: target(newLo.mod)! }] }); setNewLo({ ...newLo, mod: '' }) }}>{t('Add')}</button>
              </div>
            </>
          )}
          {tab === 'Warnings' && (
            <>
              <label className="field">{t('Known issues players should know (one per line)')}
                <textarea className="tall" value={form.knownIssues.join('\n')} onChange={(e) => upd({ knownIssues: e.target.value.split('\n') })} />
              </label>
              <label className="field">{t('Install notes (one per line)')}
                <textarea value={form.installNotes.join('\n')} onChange={(e) => upd({ installNotes: e.target.value.split('\n') })} />
              </label>
              <p className="small muted">{t('Warnings from player reports stay next to yours.')}</p>
              <label className="field">{t('Only for a campaign as (a play-as pack: the character, or several separated by commas)')}
                <input list="onlyfor-characters" value={form.onlyFor.join(', ')} onChange={(e) => upd({ onlyFor: e.target.value.split(',') })} />
                <datalist id="onlyfor-characters">{[...new Set(data.catalog.presets.flatMap((p) => p.playAs))].sort().map((c) => <option key={c} value={c} />)}</datalist>
              </label>
            </>
          )}
          {tab === 'Game settings' && (
            <>
              <p className="small muted">{t('Settings your mod needs. Before a list with your mod is played, the app checks them and offers to set them.')}</p>
              {Object.keys(GAME_SETTINGS).map((key) => {
                const g = form.gameSettings.find((x) => x.key === key)
                const max = GAME_SETTINGS[key as keyof typeof GAME_SETTINGS].levels.length - 1
                return (
                  <div key={key} className="row">
                    <span style={{ width: 140 }}>{t(GAME_SETTINGS[key as keyof typeof GAME_SETTINGS].label)}</span>
                    <select value={g ? String(g.min) : ''} onChange={(e) => {
                      const rest = form.gameSettings.filter((x) => x.key !== key)
                      upd({ gameSettings: e.target.value === '' ? rest : [...rest, { key, min: +e.target.value, reason: g?.reason ?? '' }] })
                    }}>
                      <option value="">{t('not needed')}</option>
                      {Array.from({ length: max + 1 }, (_, i) => <option key={i} value={i}>{t('at least {level}', { level: t(levelLabel(key, i)) })}</option>)}
                    </select>
                    {g && <input value={g.reason} placeholder={t('why')}style={{ width: 320 }} onChange={(e) => upd({ gameSettings: form.gameSettings.map((x) => (x.key === key ? { ...x, reason: e.target.value } : x)) })} />}
                  </div>
                )
              })}
            </>
          )}
          {tab === 'Who helped' && (
            <>
              <p className="small muted">{t('Who made the pictures, wrote the texts or helped in another way. They are named on the mod’s page and under Made by, with their own support link.')}</p>
              {form.credits.map((p, i) => {
                const put = (x: Partial<ModForm['credits'][number]>) => upd({ credits: form.credits.map((y, j) => (j === i ? { ...y, ...x } : y)) })
                return (
                  <div key={i} className="row">
                    <input value={p.name} placeholder={t('Name')} style={{ width: 160 }} onChange={(e) => put({ name: e.target.value })} />
                    <input value={p.role} placeholder={t('What they did, e.g. Art')} style={{ width: 180 }} onChange={(e) => put({ role: e.target.value })} />
                    <input value={p.url ?? ''} placeholder={t('Their support page (optional), https://…')} style={{ width: 300 }} onChange={(e) => put({ url: e.target.value || undefined })} />
                    <a onClick={() => upd({ credits: form.credits.filter((_, j) => j !== i) })}>{t('Remove')}</a>
                  </div>
                )
              })}
              <a className="small" onClick={() => upd({ credits: [...form.credits, { name: '', role: '' }] })}>{t('+ Person')}</a>
              <p className="small muted">{t('Your own support links are on your page (Your mods → Edit your page) and count for all your mods.')}</p>
            </>
          )}
          <datalist id="author-mod-names">{[...data.catalog.mods, ...data.catalog.external].map((m) => <option key={m.id} value={m.name} />)}</datalist>
        </section>
        <section className="author-box">
          <h3>{t('Your changes')}</h3>
          {ops.length ? <p className="small">{tn(ops.length, '{n} change not saved yet', '{n} changes not saved yet')}</p> : <p className="small muted">{t('Nothing changed yet.')}</p>}
          <label className="field">{t('Why (optional, shown with the change)')}<input value={why} onChange={(e) => setWhy(e.target.value)} /></label>
          <p className="small muted">{t('Saved changes reach every player with the next catalog update, usually within an hour. They are public as GitHub issues.')}</p>
          <div className="row">
            <button className="primary" disabled={busy || !ops.length} onClick={async () => {
              setBusy(true)
              const r = await window.api.authorEdit(mod.id, ops, why)
              setBusy(false)
              setMsg(r.message)
            }}>{t('Save changes')}</button>
            <button onClick={() => setForm(formOf(mod))}>{t('Discard')}</button>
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
    <svg className="ex-banner" width={width} height={(width * 124) / 132} viewBox="0 0 132 124" aria-label={t('{name}, Exalted', { name: author.name })}>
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
      <text x="66" y="44" textAnchor="middle" fontFamily="'Segoe UI',sans-serif" fontWeight="700" fontSize="5.6" letterSpacing="2" fill="#f0d996">{t('Exalted').toUpperCase()}</text>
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
      <span className="ex-title-names"><b ref={ref}>{author.name}</b><i>{t('Exalted')} <span>· WH3 Lewd Mod Manager</span></i></span>
    </span>
  )
}

/** Their works, darkened, behind everything. */
export function ExaltedGallery({ images, blur }: { images: string[]; blur: boolean }) {
  // A full 4 × 2 wall or none: fewer than four pictures (the maker's two app icons) would each be blown up to a quarter
  // of the window; four to seven repeat until the wall is full.
  const works = [...new Set(images)]
  if (works.length < 4) return null
  const wall = Array.from({ length: 8 }, (_, i) => works[i % works.length])
  return (
    <>
      <div className={`ex-gallery${blur ? ' blur' : ''}`} aria-hidden="true">{wall.map((u, i) => <div key={i} style={{ backgroundImage: `url("${u}")` }} />)}</div>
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
  const base = templateOf(data.catalog, profile.presetId)
  if (!base) return null
  const { pending } = presetForProfile(base, profile)
  if (!pending.length) return null
  const who = [...new Set(pending.map((c) => data.catalog.authors?.find((a) => a.id === c.by)?.name ?? c.by))]
  return (
    <div className="callout playset-changed">
      <div><b>{t('Updated by its makers')}</b> <span className="muted small">· {who.join(', ')}, {pending.at(-1)!.date}</span></div>
      <ul className="small">{[...new Set(pending.flatMap((c) => c.summary))].map((s) => <li key={s}>{s}</li>)}</ul>
      <div className="small muted">{t('Your profile plays the old list until you decide. In a running campaign, keeping your list is safer.')}</div>
      <div className="row">
        <button className="primary" onClick={() => onChange({ ...takeOver(profile, base), updatedAt: new Date().toISOString() })}>{t('Take the changes over')}</button>
        <button onClick={() => onChange({ ...keepMine(profile, base), updatedAt: new Date().toISOString() })}>{t('Keep my list')}</button>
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
  const [tips, setTips] = useState((preset.tips ?? []).map((x) => ({ target: x.target, text: x.text })))
  const [text, setText] = useState(preset.description ?? '')
  // How it presents itself: name, the line on its size card, its points, its picture.
  const lookOf = (p: Preset) => ({ name: p.name, pitch: p.pitch ?? '', highlights: p.highlights ?? [], picture: p.picture ?? '', asIs: !!p.asIs, recommended: !!p.recommended })
  const [look, setLook] = useState(() => lookOf(preset))
  const [add, setAdd] = useState('')
  const [rec, setRec] = useState({ kind: 'recommends' as 'recommends' | 'avoid', mod: '', note: '' })
  const [tip, setTip] = useState({ mod: '', text: '' })
  const [why, setWhy] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const target = (text: string) => targetOf(data.catalog, data.index, text)
  const modOf = (text: string) => { const tg = target(text); return tg && 'mod' in tg ? data.index.mods.get(tg.mod) : undefined }
  const name = (tg?: ModTarget) => (!tg ? '' : 'mod' in tg ? data.index.mods.get(tg.mod)?.name ?? tg.mod : 'external' in tg ? data.catalog.external.find((e) => e.id === tg.external)?.name ?? tg.external : 'steamId' in tg ? t('Workshop item {id}, not in the catalog yet', { id: tg.steamId }) : tg.pack)
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const ops: object[] = [
    ...(same(entries, preset.entries) ? [] : [{ setEntries: entries }]),
    ...(same(recommends, preset.recommends ?? []) ? [] : [{ setRecommends: recommends }]),
    ...(same(avoid, preset.avoid ?? []) ? [] : [{ setAvoid: avoid }]),
    ...(same(tips, (preset.tips ?? []).map((x) => ({ target: x.target, text: x.text }))) ? [] : [{ setTips: tips }]),
    ...(text.trim() === (preset.description ?? '').trim() ? [] : [{ setDescription: text }]),
    ...(() => {
      const was = lookOf(preset)
      const now = { ...look, name: look.name.trim(), pitch: look.pitch.trim(), picture: look.picture.trim(), highlights: look.highlights.map((x) => x.trim()).filter(Boolean) }
      const changed = Object.fromEntries((Object.keys(now) as (keyof typeof now)[]).filter((k) => !same(now[k], was[k])).map((k) => [k, now[k]]))
      return Object.keys(changed).length ? [{ setLook: changed }] : []
    })()
  ]
  const move = (i: number, by: number) => {
    const j = i + by
    if (j < 0 || j >= entries.length) return
    const next = [...entries]
    ;[next[i], next[j]] = [next[j], next[i]]
    setEntries(next)
  }
  // Its makers' own pictures first, then those of the list's other mods.
  const pictures = useMemo(() => {
    const ms = preset.entries.flatMap((e) => (e.target && 'mod' in e.target ? data.index.mods.get(e.target.mod) ?? [] : []))
    const mine = (m: Mod) => Number(!!m.makers?.some((x) => preset.managedBy?.includes(x)))
    return [...new Set([...ms].sort((a, b) => mine(b) - mine(a)).flatMap((m) => (m.images ?? []).filter((x) => x.kind !== 'loadorder').map((x) => x.url)))]
  }, [preset, data.index])
  const files = (e: Entry) => (e.target && 'mod' in e.target ? data.index.mods.get(e.target.mod)?.packs ?? [] : [])
  return (
    <div className="content author-view">
      <div className="small"><a onClick={onClose}>{t('← Your mods')}</a></div>
      <div className="author-head"><h2>{preset.name}</h2><span className="muted">{preset.source.author ? `${t('by {author}', { author: preset.source.author })} · ` : ''}{tn(entries.length, '{n} mod', '{n} mods')}{preset.launchTest ? ` · ${t('launch-tested {game}', { game: preset.launchTest.game })}` : ''}</span></div>
      <div className="row subtabs">
        {([['order', 'Load order'], ['recommends', 'Recommends & avoid'], ['tips', 'Good to know'], ['text', 'Texts & look']] as const).map(([k, l]) => (
          <button key={k} className={tab === k ? 'primary' : ''} onClick={() => setTab(k)}>{t(l)}</button>
        ))}
      </div>
      <div className="author-grid">
        <section className="author-box">
          {tab === 'order' && (
            <>
              <div className="small muted">{t('Top = loaded last = its files win. Play builds its sizes and choices from this list and your recommendations.')}</div>
              {entries.map((e, i) => (
                <div key={`${e.pack}-${i}`} className={`author-row${same(e, preset.entries[i]) ? '' : ' changed'}`}>
                  <div><span className="muted small">{i + 1}</span> {e.target ? name(e.target) : <span className="muted">{e.pack}</span>}
                    {e.target && <div className="small muted">{files(e).length > 1 ? (
                      <select value={e.pack} onChange={(ev) => setEntries(entries.map((x, j) => (j === i ? { ...x, pack: ev.target.value } : x)))}>
                        {files(e).map((f) => <option key={f.file} value={f.file}>{f.file}</option>)}
                      </select>
                    ) : e.pack}</div>}
                  </div>
                  <div className="nowrap small"><a onClick={() => move(i, -1)}>↑</a> <a onClick={() => move(i, 1)}>↓</a> · <a onClick={() => setEntries(entries.filter((_, j) => j !== i))}>{t('Take out')}</a></div>
                </div>
              ))}
              <div className="row">
                <input list="author-mod-names" value={add} placeholder={t('Add a mod (it goes on top, then move it)')} style={{ width: 360 }} onChange={(ev) => setAdd(ev.target.value)} />
                <button disabled={!modOf(add)} onClick={() => { const m = modOf(add)!; setEntries([...packsToAdd(m), ...entries]); setAdd('') }}>{t('Add')}</button>
              </div>
            </>
          )}
          {tab === 'recommends' && (
            <>
              <h3>{t('Recommended for this playset')}</h3>
              <p className="small muted">{t('Play’s Extended size includes all of these, and the editor offers them first.')}</p>
              {recommends.map((r, i) => <div key={i} className="author-row"><div>{name(r.target)}<div className="small muted">{r.note}</div></div><div><a onClick={() => setRecommends(recommends.filter((_, j) => j !== i))}>{t('Remove')}</a></div></div>)}
              <h3 style={{ marginTop: 14 }}>{t('Leave out')}</h3>
              <p className="small muted">{t('Never suggested and never in a size. Players see your reason.')}</p>
              {avoid.map((r, i) => <div key={i} className="author-row"><div>{name(r.target)}<div className="small muted">{r.note}</div></div><div><a onClick={() => setAvoid(avoid.filter((_, j) => j !== i))}>{t('Remove')}</a></div></div>)}
              <div className="row">
                <select value={rec.kind} onChange={(ev) => setRec({ ...rec, kind: ev.target.value as 'recommends' | 'avoid' })}><option value="recommends">{t('recommend')}</option><option value="avoid">{t('leave out')}</option></select>
                <input list="author-mod-names" value={rec.mod} placeholder={t('mod name or Workshop link')} style={{ width: 260 }} onChange={(ev) => setRec({ ...rec, mod: ev.target.value })} />
                <input value={rec.note} placeholder={rec.kind === 'avoid' ? t('why (needed)') : t('why (optional)')} style={{ width: 240 }} onChange={(ev) => setRec({ ...rec, note: ev.target.value })} />
                <button disabled={!target(rec.mod) || (rec.kind === 'avoid' && !rec.note.trim())} onClick={() => {
                  const item = { target: target(rec.mod)!, ...(rec.note.trim() ? { note: rec.note.trim() } : {}) }
                  if (rec.kind === 'avoid') setAvoid([...avoid, { ...item, note: rec.note.trim() }])
                  else setRecommends([...recommends, item])
                  setRec({ ...rec, mod: '', note: '' })
                }}>{t('Add')}</button>
              </div>
            </>
          )}
          {tab === 'tips' && (
            <>
              <p className="small muted">{t('Shown as “Good to know” on the playset’s page and before a profile with the mod is played.')}</p>
              {tips.map((x, i) => <div key={i} className="author-row"><div>{name(x.target)}<div className="small">{x.text}</div></div><div><a onClick={() => setTips(tips.filter((_, j) => j !== i))}>{t('Remove')}</a></div></div>)}
              <div className="row">
                <input list="author-mod-names" value={tip.mod} placeholder={t('about which mod')} style={{ width: 240 }} onChange={(ev) => setTip({ ...tip, mod: ev.target.value })} />
                <input value={tip.text} placeholder={t('what players should know')} style={{ width: 320 }} onChange={(ev) => setTip({ ...tip, text: ev.target.value })} />
                <button disabled={!target(tip.mod) || !tip.text.trim()} onClick={() => { setTips([...tips, { target: target(tip.mod)!, text: tip.text.trim() }]); setTip({ mod: '', text: '' }) }}>{t('Add')}</button>
              </div>
            </>
          )}
          {tab === 'text' && (
            <>
              <label className="field">{t('Name')}<input value={look.name} maxLength={80} onChange={(ev) => setLook({ ...look, name: ev.target.value })} /></label>
              <label className="field">{t('One line on its card in Play')}<input value={look.pitch} maxLength={160} placeholder={t('What makes this list special')} onChange={(ev) => setLook({ ...look, pitch: ev.target.value })} /></label>
              <label className="field">{t('What the playset is and how to play it (shown on its page)')}<textarea className="tall" value={text} onChange={(ev) => setText(ev.target.value)} /></label>
              <label className="field">{t('Highlights, one per line (up to five)')}<textarea value={look.highlights.join('\n')} onChange={(ev) => setLook({ ...look, highlights: ev.target.value.split('\n').slice(0, 5) })} /></label>
              <div className="field">{t('Picture on its tile and page')}
                <div className="author-pics">
                  {[...new Set([...(look.picture ? [look.picture] : []), ...pictures])].slice(0, 12).map((u) => (
                    <div key={u} className={u === look.picture ? 'cover' : ''} onClick={() => setLook({ ...look, picture: u === look.picture ? '' : u })}><img src={u} referrerPolicy="no-referrer" alt="" /></div>
                  ))}
                </div>
                <input value={look.picture} placeholder={t('Pick one above or give an address, https://…')} onChange={(ev) => setLook({ ...look, picture: ev.target.value })} />
              </div>
              <label className="check"><input type="checkbox" checked={look.asIs} onChange={(ev) => setLook({ ...look, asIs: ev.target.checked })} /> {t('Play it as it is first: nothing is selected in the choices')}</label>
              {preset.official && <label className="check"><input type="checkbox" checked={look.recommended} onChange={(ev) => setLook({ ...look, recommended: ev.target.checked })} /> {t("Recommend it on the character's page, instead of the size the app recommends")}</label>}
            </>
          )}
          <datalist id="author-mod-names">{[...data.catalog.mods, ...data.catalog.external].map((m) => <option key={m.id} value={m.name} />)}</datalist>
        </section>
        <section className="author-box">
          <h3>{t('Before you save')}</h3>
          {ops.length ? <p className="small">{tn(ops.length, '{n} part changed', '{n} parts changed')}</p> : <p className="small muted">{t('Nothing changed yet.')}</p>}
          {preset.launchTest && !same(entries, preset.entries) && <p className="small muted">{t('The launch test was done with the old list. “launch-tested” comes back after the next test.')}</p>}
          <p className="small muted">{t('Existing profiles are asked before they take your changes. New profiles get them right away.')}</p>
          <label className="field">{t('Why (optional, shown with the change)')}<input value={why} onChange={(ev) => setWhy(ev.target.value)} /></label>
          <div className="row">
            <button className="primary" disabled={busy || !ops.length} onClick={async () => {
              setBusy(true)
              const r = await window.api.authorPlayset(preset.id, ops, why)
              setBusy(false)
              setMsg(r.message)
            }}>{t('Save for everyone')}</button>
            <button onClick={() => { setEntries(preset.entries); setRecommends(preset.recommends ?? []); setAvoid(preset.avoid ?? []); setLook(lookOf(preset)); setTips((preset.tips ?? []).map((x) => ({ target: x.target, text: x.text }))); setText(preset.description ?? '') }}>{t('Discard')}</button>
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
      <div className="small"><a onClick={onClose}>{t('← Your mods')}</a></div>
      <div className="author-head"><h2>{t('Other playsets with your mods')}</h2><span className="muted">{t('you can change only your own mods')}</span></div>
      {msg && <p className="small callout">{msg}</p>}
      <div className="author-grid">
        <section className="author-box">
          {presets.map((p) => {
            const own = p.entries.filter((e) => e.target && 'mod' in e.target && mine.has(e.target.mod))
            const ids = [...new Set(own.map((e) => (e.target as { mod: string }).mod))]
            return (
              <div key={p.id} className="own-playset">
                <div><b>{p.name}</b> <span className="small muted">{isShared(p) ? t('shared by a player') : p.source.author ? t('by {author}', { author: p.source.author }) : p.origin} · {tn(p.entries.length, '{n} entry', '{n} entries')}, {t('{n} yours', { n: own.length })}</span></div>
                {ids.map((id) => {
                  const m = data.index.mods.get(id)
                  if (!m) return null
                  const packs = own.filter((e) => (e.target as { mod: string }).mod === id).map((e) => e.pack)
                  const note = p.tips?.find((x) => 'mod' in x.target && x.target.mod === id)?.text ?? ''
                  return (
                    <div key={id} className="author-row">
                      <div>{m.name}<div className="small muted">{packs.join(', ')}</div></div>
                      <div className="nowrap small">
                        {m.packs.length > 1 && (
                          <select value="" onChange={(ev) => ev.target.value && send(p, { own: { mod: id, packs: [ev.target.value] } })}>
                            <option value="">{t('Version ▾')}</option>
                            {m.packs.map((f) => <option key={f.file} value={f.file}>{f.file}</option>)}
                          </select>
                        )}{' '}
                        <a onClick={() => confirm(t('Take {mod} out of “{playset}”?', { mod: m.name, playset: p.name })) && send(p, { own: { mod: id, remove: true } })}>{t('Take out')}</a> ·{' '}
                        <a onClick={() => setNoting({ preset: p.id, mod: id, text: note })}>{t('Note…')}</a>
                      </div>
                      {noting?.preset === p.id && noting.mod === id && (
                        <div className="row" style={{ gridColumn: '1 / -1' }}>
                          <input value={noting.text} placeholder={t('What players of this list should know (empty removes the note)')} style={{ flex: 1 }}
                            onChange={(ev) => setNoting({ ...noting, text: ev.target.value })} />
                          <button className="primary" onClick={async () => { await send(p, { note: { mod: id, text: noting.text } }); setNoting(null) }}>{t('Save')}</button>
                          <button onClick={() => setNoting(null)}>{t('Cancel')}</button>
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
          <h3>{t('Change it in every list at once')}</h3>
          <p className="small muted">{t('Every playset that still loads a file your mod no longer has gets its current files.')}</p>
          <div className="row">
            <select value={bulk} onChange={(ev) => setBulk(ev.target.value)}>
              <option value="">{t('Your mod…')}</option>
              {myMods.map((m) => <option key={m.id} value={m.id}>{m.name}{stale(m).length ? ` (${t('{n} with old files', { n: stale(m).length })})` : ''}</option>)}
            </select>
            <button disabled={!bulk} onClick={async () => { const r = await window.api.authorEdit(bulk, [{ currentPacks: true }]); setMsg(r.message) }}>{t('Use its current files everywhere')}</button>
          </div>
        </section>
      </div>
    </div>
  )
}
