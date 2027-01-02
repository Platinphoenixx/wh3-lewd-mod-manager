import type { ModRule } from '@shared/modrules'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Mod } from '@catalog/schema'
import type { InstalledPack, SteamProgress } from '@shared/api'
import {
  compareCopies, friendCandidates, friendProfile, friendStatus, listChanges, normFriendCode,
  type CopyCheck, type FriendEntry, type FriendMember, type FriendPlayset, type ListChange
} from '@shared/friends'
import { templateOf, type Profile } from '@shared/profile'
import { steamWords } from '@shared/workshop'
import { useData } from './data'
import { useEscape } from './escape'
import { BigArt } from './ModCover'
import { coopActivity, CoopResults } from './Coop'
import { COOP_PACKS } from '@shared/coop'
import { t, tn } from './i18n'

/**
 * Play with friends (mocks/mp1–mp3): a playset shared by a code, not published. The host's dialog makes the code and shows
 * who has it; a friend joins with the code; before each start a friend's app takes the host's changes over and makes its
 * copies match (Workshop items it has in an older version are downloaded again).
 */

const NAME_KEY = 'shareName'
const myName = () => localStorage.getItem(NAME_KEY) ?? ''

const ago = (iso: string) => {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000))
  if (min < 1) return t('just now')
  if (min < 60) return tn(min, '{n} minute ago', '{n} minutes ago')
  const h = Math.round(min / 60)
  if (h < 24) return tn(h, '{n} hour ago', '{n} hours ago')
  return tn(Math.round(h / 24), '{n} day ago', '{n} days ago')
}

/** A pack of a list by the name players know it by. */
function useEntryName() {
  const data = useData()
  return (e: FriendEntry) => (e.mod && data.index.mods.get(e.mod)?.name) || (e.steamId && data.workshopDetails[e.steamId]?.title) || e.pack.replace(/\.pack$/i, '')
}

/** Where a friend gets a pack they are missing. */
function sourceOf(e: FriendEntry, mod: Mod | undefined): 'workshop' | 'loverslab' | 'nexus' | 'download' | 'host' {
  if (e.steamId || mod?.sources.steam?.length) return 'workshop'
  if (mod?.sources.loverslab) return 'loverslab'
  if (mod?.sources.nexus) return 'nexus'
  if (mod) return 'download'
  return 'host'
}

/**
 * SHA-256 of installed packs (path → hash), asked from the app's main process, which reads each file once and keeps the
 * hash. `pending` while some are still being read. A file that changes (new size or time) is read again.
 */
const hashMemo = new Map<string, string>()
const memoKey = (p: InstalledPack) => `${p.path}|${p.size}|${p.mtime}`
export function usePackHashes(packs: InstalledPack[]): { hashes: Record<string, string>; pending: boolean } {
  const [round, setRound] = useState(0)
  const all = packs.map(memoKey).join('\n')
  const want = packs.filter((p) => !hashMemo.has(memoKey(p)))
  const wantKey = want.map(memoKey).join('\n')
  useEffect(() => {
    if (!want.length) return
    let live = true
    void window.api.hashPacks(want.map((p) => p.path)).then((r) => {
      for (const p of want) hashMemo.set(memoKey(p), r[p.path] ?? '') // '' – unreadable: compared by size
      if (live) setRound((n) => n + 1)
    })
    return () => { live = false }
  }, [wantKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const hashes = useMemo(() => {
    const out: Record<string, string> = {}
    for (const p of packs) { const h = hashMemo.get(memoKey(p)); if (h) out[p.path] = h }
    return out
  }, [all, round]) // eslint-disable-line react-hooks/exhaustive-deps
  return { hashes, pending: want.length > 0 }
}

// ——— The host ———————————————————————————————————————————————————————————————————————————————————————

export function HostDialog({ profile, list, rules, reading, missing, onChange, onClose }: {
  profile: Profile; list: FriendEntry[]; rules: ModRule[]; reading: boolean; missing: number; onChange(p: Profile): void; onClose(): void
}) {
  useEscape(onClose)
  const data = useData()
  const nameOf = useEntryName()
  const [name, setName] = useState(myName)
  const [state, setState] = useState<FriendPlayset | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [again, setAgain] = useState<Record<string, 'running' | 'done' | 'failed'>>({})
  const code = profile.hosting?.code
  const body = (host = name.trim()) => ({ host, name: profile.name, template: profile.presetId, missing, list, ...(rules.length ? { rules } : {}), ...(profile.hosting?.test ? { test: true } : {}) })

  const make = async (host: string) => {
    setBusy(true)
    setError('')
    localStorage.setItem(NAME_KEY, host)
    const r = await window.api.friends('create', body(host))
    setBusy(false)
    if (!r.ok) return setError(r.message)
    onChange({ ...profile, hosting: { code: r.code as string, rev: r.rev as number, sent: JSON.stringify(body(host)) } })
  }
  // With a name known from an earlier share, the code is there as soon as the files were read (their hashes go along).
  const auto = useRef(false)
  useEffect(() => {
    if (auto.current || code || !myName() || !list.length || reading) return
    auto.current = true
    void make(myName())
  }, [reading, list.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // Who has the code, read again every 30 s while the dialog is open.
  useEffect(() => {
    if (!code) return
    let live = true
    const read = async () => {
      const r = await window.api.friends('get', { code })
      if (!live) return
      if (r.ok) setState(r as unknown as FriendPlayset)
      else if (r.found === false) setError(t('This code does not work any more. Make a new one.'))
    }
    void read()
    const id = setInterval(() => void read(), 30_000)
    return () => { live = false; clearInterval(id) }
  }, [code])

  const renew = async () => {
    if (!code || !confirm(t('Make a new code? The old one stops working, and friends who have it need the new one.'))) return
    const r = await window.api.friends('renew', { code })
    if (!r.ok) return setError(r.message)
    setState(null)
    onChange({ ...profile, hosting: { ...profile.hosting!, code: r.code as string } })
  }
  const stop = async () => {
    if (!code || !confirm(t('Stop sharing? The code stops working; friends keep the playset as it is now.'))) return
    const r = await window.api.friends('stop', { code })
    if (!r.ok && r.found !== false) return setError(r.message)
    const { hosting: _, ...rest } = profile
    onChange(rest)
    onClose()
  }
  const copy = () => {
    if (!code) return
    void navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }
  const downloadAgain = async (steamId: string) => {
    setAgain((a) => ({ ...a, [steamId]: 'running' }))
    const r = await window.api.redownloadWorkshop([steamId])
    const ok = r.ok && r.results.every((x) => x.status === 'installed')
    setAgain((a) => ({ ...a, [steamId]: ok ? 'done' : 'failed' }))
    if (!ok) data.notify({ kind: 'error', text: steamWords(r.message) ?? r.results.map((x) => steamWords(x.error)).filter(Boolean).join(' ') })
    data.rescan()
  }

  const own = list.filter((e) => e.own)
  const members = state?.members ?? []
  const status = (m: FriendMember) => {
    if (m.rev < (state?.rev ?? 0)) return { cls: 'wait', text: t('Has not taken your last change over yet') }
    if (m.missing) return { cls: 'wait', text: tn(m.missing, '{n} file missing', '{n} files missing') }
    if (m.differs.length) return { cls: 'wait', text: tn(m.differs.length, '{n} mod differs', '{n} mods differ') }
    return m.ready ? { cls: 'ok', text: t('Ready') } : { cls: 'wait', text: t('Not ready') }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal friends-dialog" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t('Play with friends')}</h2>
        <p className="lead">{t('Friends enter this code in the app and get exactly this playset: the same mods, the same files, the same load order. Nothing is published.')}</p>
        {!code ? (
          <div className="friends-name">
            <label>
              <span className="small muted">{t('Your name – your friends see it')}</span>
              <input value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) void make(name.trim()) }} />
            </label>
            <button className="primary" disabled={busy || reading || !name.trim() || !list.length} onClick={() => void make(name.trim())}>{busy ? t('Making the code…') : reading ? t('Reading your files…') : t('Make a code')}</button>
            {!list.length && <p className="small muted">{t('Install the playset first: friends get the files you play with.')}</p>}
          </div>
        ) : (
          <>
            <div className="friends-code-row">
              <div className="friends-code">{code}</div>
              <button className="primary" onClick={copy}>{copied ? t('Copied') : t('Copy code')}</button>
            </div>
            <p className="small muted friends-under">{t('When you change the playset, their app takes the change over before they start the game.')}</p>

            {data.maintainer && (profile.hosting?.test || list.some((e) => /^kerb_Alarielle/i.test(e.pack) && COOP_PACKS.test(e.pack))) && (
              <label className="coop-check"><input type="checkbox" checked={!!profile.hosting?.test} onChange={(e) => {
                const { test: _t, ...h } = profile.hosting!
                onChange({ ...profile, hosting: e.target.checked ? { ...h, test: true } : h })
              }} /> {t('Co-op test: whoever joins gets Alarielle’s story for two players and can send you the result')}</label>
            )}
            {profile.hosting?.test && profile.hosting.sent?.includes('"test":true') && <CoopResults code={code} />}

            <h3 className="friends-h">{t('Friends with this code')}</h3>
            {members.length ? (
              <ul className="friends-list">
                {members.map((m) => {
                  const s = status(m)
                  return (
                    <li key={m.name + m.at}>
                      <b>{m.name}</b><span className={`st ${s.cls}`}>{s.text}</span>
                      <span className="why">{m.activity && !m.activity.startsWith('patch:') ? `${m.activity} · ` : ''}{t('checked {when}', { when: ago(m.at) })}</span>
                      {m.differs.map((d) => (
                        <span key={d.pack} className="why">
                          {d.newer === 'friend'
                            ? t('{mod}: {friend} has a newer copy from the Workshop than yours. Yours may be outdated.', { mod: d.name ?? d.pack, friend: m.name })
                            : d.newer === 'host'
                              ? t('{mod}: their copy is older; their app downloads it again before they start.', { mod: d.name ?? d.pack })
                              : d.steamId
                                ? t('{mod}: {friend}’s copy from the Workshop is not the same as yours. Download yours again in case it is outdated.', { mod: d.name ?? d.pack, friend: m.name })
                                : t('{mod}: their file is not the same as yours.', { mod: d.name ?? d.pack })}
                          {d.newer !== 'host' && d.steamId && (
                            <span className="fix">
                              <button className="btn" disabled={again[d.steamId] === 'running'} onClick={() => void downloadAgain(d.steamId!)}>
                                {again[d.steamId] === 'running' ? t('Downloading…') : again[d.steamId] === 'done' ? t('Downloaded again') : t('Download it again here')}
                              </button>
                            </span>
                          )}
                        </span>
                      ))}
                    </li>
                  )
                })}
              </ul>
            ) : <p className="small muted friends-none">{t('Nobody has joined yet. Send them the code – they enter it on the start page under “Join with a code”.')}</p>}

            {own.length > 0 && (
              <div className="friends-own">
                <b>{tn(own.length, '{n} mod only you have.', '{n} mods only you have.')}</b>{' '}
                {own.map((e, i) => <span key={e.pack}>{i ? ', ' : ''}<code>{e.pack}</code></span>)}{' '}
                {tn(own.length, 'is not in the catalog, so the app cannot fetch it for them.', 'are not in the catalog, so the app cannot fetch them for them.')}{' '}
                {t('Send them the file yourself – their app shows where it goes.')}
              </div>
            )}

            <div className="form-actions friends-foot">
              <button className="link" onClick={() => void renew()}>{t('New code')}</button>
              <button className="link" onClick={() => void stop()}>{t('Stop sharing')}</button>
              <span className="spacer" />
              <span className="small muted">{t('Unused codes expire after 60 days.')}</span>
            </div>
          </>
        )}
        {error && <p className="callout warn small">{error}</p>}
      </div>
    </div>
  )
}

/**
 * Keeps a shared playset's code up to date: every change of the list (and of the versions installed) is sent a few seconds
 * after it settles. Once per code, a friend's report that the host's Workshop copy looks outdated becomes a message card.
 */
export function useHostSync(profile: Profile, list: FriendEntry[], rules: ModRule[], missing: number, ready: boolean, latest: () => Profile, onChange: (p: Profile) => void) {
  const data = useData()
  const host = profile.hosting
  const payload = JSON.stringify({ host: myName(), name: profile.name, template: profile.presetId, missing, list, ...(rules.length ? { rules } : {}), ...(host?.test ? { test: true } : {}) })
  useEffect(() => {
    if (!host || !ready || !list.length || payload === host.sent) return
    const id = setTimeout(async () => {
      const r = await window.api.friends('update', { code: host.code, ...JSON.parse(payload) })
      const p = latest()
      if (!p.hosting || p.hosting.code !== host.code) return
      if (r.ok) onChange({ ...p, hosting: { ...p.hosting, rev: r.rev as number, sent: payload } })
      else if (/does not work any more/.test(r.message)) {
        const { hosting: _, ...rest } = p
        onChange(rest)
        data.notify({ kind: 'info', text: t('The code of “{name}” stopped working (unused for 60 days). Make a new one under Play with friends.', { name: p.name }) })
      }
    }, 3000)
    return () => clearTimeout(id)
  }, [host?.code, host?.sent, payload, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  const told = useRef('')
  useEffect(() => {
    if (!host || told.current === host.code) return
    told.current = host.code
    void window.api.friends('get', { code: host.code }).then((r) => {
      const outdated = ((r.members ?? []) as FriendMember[]).flatMap((m) => m.differs.filter((d) => d.newer !== 'host' && d.steamId).map((d) => ({ ...d, friend: m.name })))
      if (!r.ok || !outdated.length) return
      const first = outdated[0]
      data.notify({
        id: `friends-outdated-${host.code}`, kind: 'info', timeout: 0,
        text: outdated.length === 1
          ? t('{friend}’s copy of {mod} is not the same as yours. Yours may be outdated.', { friend: first.friend, mod: first.name ?? first.pack })
          : t('{n} of your Workshop mods may be outdated: friends have other copies of them.', { n: outdated.length }),
        actions: [{
          label: t('Download it again here'),
          run: () => void window.api.redownloadWorkshop([...new Set(outdated.map((d) => d.steamId!))]).then(() => data.rescan())
        }]
      })
    })
  }, [host?.code]) // eslint-disable-line react-hooks/exhaustive-deps
}

// ——— A friend ———————————————————————————————————————————————————————————————————————————————————————

/** "Join with a code" (start page): the host's playset, what it takes on this PC, and the name the host sees. */
export function JoinDialog({ onClose, onCreate }: { onClose(): void; onCreate(p: Profile, existing: boolean): void }) {
  useEscape(onClose)
  const data = useData()
  const [input, setInput] = useState('')
  const [found, setFound] = useState<FriendPlayset | null>(null)
  const [error, setError] = useState('')
  const [looking, setLooking] = useState(false)
  const [me, setMe] = useState(myName)
  const [existing, setExisting] = useState<Profile | null>(null)
  const code = normFriendCode(input)

  useEffect(() => {
    setFound(null)
    setError('')
    setExisting(null)
    if (!code) return
    let live = true
    setLooking(true)
    void Promise.all([window.api.friends('get', { code }), window.api.listProfiles()]).then(([r, profiles]) => {
      if (!live) return
      setLooking(false)
      if (!r.ok) return setError(r.message)
      if (r.isHost) return setError(t('That is your own code. Give it to your friends.'))
      setFound(r as unknown as FriendPlayset)
      setExisting(profiles.find((p) => p.friend?.code === code) ?? null)
    })
    return () => { live = false }
  }, [code])

  const checks = useMemo(() => (found && data.scan ? compareCopies(found.list, data.scan.packs, data.scan.workshopVersions ?? {}) : []), [found, data.scan])
  const need = useMemo(() => {
    const n = { have: 0, workshop: 0, loverslab: 0, nexus: 0, download: 0, host: [] as string[] }
    for (const c of checks) {
      if (c.state !== 'missing') { n.have++; continue }
      const src = sourceOf(c.entry, c.entry.mod ? data.index.mods.get(c.entry.mod) : undefined)
      if (src === 'host') n.host.push(c.entry.pack)
      else n[src]++
    }
    return n
  }, [checks, data.index])
  const template = found?.template ? templateOf(data.catalog, found.template) : undefined
  const cover = template ? template.entries.slice(0, 8).flatMap((e) => (e.target && 'mod' in e.target ? [data.index.mods.get(e.target.mod)] : [])) : []
  const host = found?.host || t('your friend')

  const join = () => {
    if (!found || !code) return
    localStorage.setItem(NAME_KEY, me.trim())
    if (existing) return onCreate(existing, true)
    onCreate(friendProfile(data.catalog, data.index, { ...found, code }, me.trim(), crypto.randomUUID()), false)
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal friends-dialog" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t("Join a friend's playset")}</h2>
        <p className="lead">{t('Enter the code your friend got under “Play with friends”.')}</p>
        <input className="friends-code-in" value={input} autoFocus spellCheck={false} placeholder="XXXX-XXXX" maxLength={12}
          onChange={(e) => setInput(e.target.value.toUpperCase())} />
        {looking && <p className="small muted">{t('Looking for the playset…')}</p>}
        {error && <p className="callout warn small">{error}</p>}
        {found && (
          <>
            <div className="friends-found">
              <div className="art"><BigArt mods={cover} /></div>
              <div>
                <div className="who">{t("{host}'s playset", { host })}</div>
                <h3>{found.name}</h3>
                <div className="meta">
                  {tn(found.list.length, '{n} mod', '{n} mods')} · {t('changed {when}', { when: ago(found.at) })} · {found.missing ? t('{host} is still installing', { host }) : t('{host} is ready', { host })}
                </div>
              </div>
            </div>
            <h4 className="friends-h">{t('What you need')}</h4>
            <ul className="friends-need">
              {need.have > 0 && <li><span className="n ok">{need.have}</span><span>{t('already on this PC')}</span></li>}
              {need.workshop > 0 && <li><span className="n">{need.workshop}</span><span>{t('from the Workshop')}<small>{t('The app subscribes to them for you.')}</small></span></li>}
              {need.loverslab > 0 && <li><span className="n">{need.loverslab}</span><span>{t('from LoversLab')}<small>{t("Downloaded in the app's own window. You need a LoversLab account.")}</small></span></li>}
              {need.nexus > 0 && <li><span className="n">{need.nexus}</span><span>{t('from Nexus Mods')}<small>{t("Downloaded in the app's own window. You need a Nexus Mods account.")}</small></span></li>}
              {need.download > 0 && <li><span className="n">{need.download}</span><span>{t('from their pages')}<small>{t('Discord, Google Drive and the like – the install step shows where.')}</small></span></li>}
              {need.host.length > 0 && <li><span className="n warn">{need.host.length}</span><span>{t('only {host} has it', { host })}<small>{need.host.map((f, i) => <span key={f}>{i ? ', ' : ''}<code>{f}</code></span>)} – {t('ask {host} for the file and drop it into the install step.', { host })}</small></span></li>}
            </ul>
            <label className="friends-me">
              <span className="small muted">{t('Your name – {host} sees it in the list of friends', { host })}</span>
              <input value={me} maxLength={40} onChange={(e) => setMe(e.target.value)} />
            </label>
            {found.test && <p className="callout small">{t('This is a co-op test. You play it with a second player who enters the same code; ▶ Play shows what to do.')}</p>}
            <p className="small muted friends-follows">{t("This playset follows {host}'s: when {host} changes it, your app takes the change over before you start the game. Load order and switches stay as {host} set them – to change them, make a copy.", { host })}</p>
            <div className="form-actions friends-foot">
              <button className="primary" disabled={!me.trim()} onClick={join}>{existing ? t('Open it') : t('Join and install')}</button>
              <span className="small muted">{existing ? t('You joined this playset before.') : t("Nothing of yours is shared except your name and which of the playset's files you have.")}</span>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** A friend's status for the host: sent a few seconds after what is installed settles and its files were read. */
export function useFriendStatus(profile: Profile, hashes: Record<string, string>, reading: boolean) {
  const data = useData()
  const nameOf = useEntryName()
  const f = profile.friend
  const payload = useMemo(() => {
    if (!f || !data.scan || reading) return ''
    return JSON.stringify({ code: f.code, name: f.me, ...friendStatus(compareCopies(f.list, data.scan.packs, data.scan.workshopVersions ?? {}, hashes), nameOf, f.rev) })
  }, [f, data.scan, hashes, reading]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!payload) return
    const id = setTimeout(() => void window.api.friends('status', { ...JSON.parse(payload), ...coopActivity(f!.code, f!.rev) }), 4000)
    return () => clearTimeout(id)
  }, [payload])
}

/** Install step of a friend's playset: the mods the catalog does not know (the host's own Workshop items and files). */
export function FriendNeeds({ profile }: { profile: Profile }) {
  const data = useData()
  const nameOf = useEntryName()
  const [busy, setBusy] = useState(false)
  const f = profile.friend
  if (!f || !data.scan) return null
  const missing = compareCopies(f.list, data.scan.packs, data.scan.workshopVersions ?? {}).filter((c) => c.state === 'missing' && !c.entry.mod)
  if (!missing.length) return null
  const workshop = missing.filter((c) => c.entry.steamId)
  const files = missing.filter((c) => !c.entry.steamId)
  const subscribe = async () => {
    setBusy(true)
    const r = await window.api.subscribeWorkshop(workshop.map((c) => c.entry.steamId!))
    setBusy(false)
    if (!r.ok) data.notify({ kind: 'error', text: steamWords(r.message) ?? '' })
    data.rescan()
  }
  const pick = async () => {
    const r = await window.api.installFromFile()
    if (r.message) data.notify({ kind: r.ok ? 'done' : 'error', text: r.message })
    data.rescan()
  }
  return (
    <div className="callout friends-needs">
      <h3>{t("From {host}'s list", { host: f.host })}</h3>
      {workshop.length > 0 && (
        <p>
          {tn(workshop.length, '{n} Workshop item the catalog does not know:', '{n} Workshop items the catalog does not know:')}{' '}
          {workshop.map((c) => nameOf(c.entry)).join(', ')}.{' '}
          <button className="btn small" disabled={busy} onClick={() => void subscribe()}>{busy ? t('Subscribing…') : t('Subscribe')}</button>
        </p>
      )}
      {files.length > 0 && (
        <p>
          {t('Only {host} has these files:', { host: f.host })} {files.map((c, i) => <span key={c.entry.pack}>{i ? ', ' : ''}<code>{c.entry.pack}</code></span>)}.{' '}
          {t('Ask {host} for them, then add them here.', { host: f.host })}{' '}
          <button className="btn small" onClick={() => void pick()}>{t('Choose the file…')}</button>
        </p>
      )}
    </div>
  )
}

type Row = { key: string; sym: string; name: string; note: string; state: string; cls: 'ok' | 'run' | 'warn' | ''; problem?: boolean }

/**
 * ▶ Play on a friend's playset (mocks/mp3): takes the host's last change over, fetches what is missing from the Workshop,
 * downloads again the Workshop items this PC has in an older version, and starts the game once everything is in place. What
 * it cannot fix (a newer copy here, a file only the host has, a download from another site) is named; the player decides.
 */
export function FriendPlay({ profile, onChange, onStart, onInstall, onClose, fetchOnly = false }: {
  /** Only what is missing is fetched (a co-op test's dialog comes back after it), nothing is started. */
  fetchOnly?: boolean
  profile: Profile; onChange(p: Profile): void; onStart(): void; onInstall(): void; onClose(): void
}) {
  const data = useData()
  const nameOf = useEntryName()
  const f = profile.friend!
  const [phase, setPhase] = useState<'sync' | 'fetch' | 'check' | 'wait' | 'start'>('sync')
  const [list, setList] = useState<FriendEntry[]>(f.list)
  const [changes, setChanges] = useState<ListChange[]>([])
  const [gone, setGone] = useState('')
  const [progress, setProgress] = useState<Record<string, SteamProgress>>({})
  // Workshop items subscribed because they were missing, and items downloaded again because they were older or differed.
  const [fetched, setFetched] = useState<Set<string>>(new Set())
  const [again, setAgain] = useState<Set<string>>(new Set())
  const [scanAt, setScanAt] = useState<unknown>(null)
  const started = useRef(false)
  const host = f.host

  useEffect(() => window.api.onSteamProgress((p) => setProgress((s) => ({ ...s, [p.id]: p }))), [])

  // 1. The host's list as it is now.
  useEffect(() => {
    let live = true
    void window.api.friends('get', { code: f.code }).then((r) => {
      if (!live) return
      let now = f.list
      if (r.ok) {
        const s = r as unknown as FriendPlayset
        now = s.list
        if (s.rev !== f.rev || JSON.stringify(s.list) !== JSON.stringify(f.list) || JSON.stringify(s.rules ?? []) !== JSON.stringify(f.rules ?? []) || s.name !== f.name) {
          const next = friendProfile(data.catalog, data.index, { ...s, code: f.code }, f.me, profile.id, profile)
          onChange({ ...next, name: profile.name === f.name ? s.name : profile.name })
        }
      } else if (r.found === false) setGone(t('{host} stopped sharing this playset; it stays as it was.', { host }))
      else setGone(t('The relay could not be reached; the playset is checked as it was last taken over.'))
      setList(now)
      setChanges(listChanges(f.played ?? f.list, now))
      setPhase('fetch')
    })
    return () => { live = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const copies = usePackHashes(data.scan ? friendCandidates(list, data.scan.packs) : [])
  const checks: CopyCheck[] = useMemo(() => (data.scan ? compareCopies(list, data.scan.packs, data.scan.workshopVersions ?? {}, copies.hashes) : []), [list, data.scan, copies.hashes])

  // 2. What the Workshop can fix: missing items are subscribed, older ones downloaded again (once each). The files' hashes first.
  useEffect(() => {
    if (phase !== 'fetch' || !data.scan || copies.pending) return
    const subscribe = [...new Set(checks.filter((c) => c.state === 'missing' && c.entry.steamId).map((c) => c.entry.steamId!))]
    // An older copy here, or another one from the same day: Steam is asked for it again (a newer one here would not change).
    const again = [...new Set(checks.filter((c) => (c.state === 'older' || c.state === 'differs') && c.have?.source === 'workshop' && c.entry.steamId).map((c) => c.entry.steamId!))]
    if (!subscribe.length && !again.length) { setPhase('check'); return }
    setFetched(new Set(subscribe))
    setAgain(new Set(again))
    void (async () => {
      if (subscribe.length) await window.api.subscribeWorkshop(subscribe)
      if (again.length) await window.api.redownloadWorkshop(again)
      setScanAt(data.scan)
      data.rescan()
      setPhase('check')
    })()
  }, [phase, data.scan, copies.pending]) // eslint-disable-line react-hooks/exhaustive-deps

  // 3. Once the folders were read again: start when everything is in place, else wait for the player.
  const waitingForScan = phase === 'check' && scanAt !== null && data.scan === scanAt
  const blocking = checks.filter((c) => c.state === 'missing')
  const differing = checks.filter((c) => c.state !== 'ok' && c.state !== 'missing')
  useEffect(() => {
    if (phase !== 'check' || waitingForScan || !data.scan || copies.pending) return
    const s = friendStatus(checks, nameOf, profile.friend?.rev ?? f.rev)
    void window.api.friends('status', { code: f.code, name: f.me, ...s, ...coopActivity(f.code, s.rev) })
    if (!blocking.length && !differing.length) start()
    else setPhase('wait')
  }, [phase, waitingForScan, data.scan, copies.pending]) // eslint-disable-line react-hooks/exhaustive-deps

  const start = () => {
    if (started.current) return
    started.current = true
    setPhase('start')
    onChange({ ...profile, friend: { ...(profile.friend ?? f), played: list } })
    onStart()
    setTimeout(onClose, changes.length ? 2500 : 0)
  }

  const checkOf = new Map(checks.map((c) => [c.entry.pack.toLowerCase(), c]))
  const stateOf = (e: FriendEntry): Pick<Row, 'state' | 'cls' | 'problem'> => {
    const c = checkOf.get(e.pack.toLowerCase())
    const p = e.steamId ? progress[e.steamId] : undefined
    if (p && phase === 'fetch') {
      if (p.status === 'removing') return { state: t('Removing the old copy'), cls: 'run' }
      if (p.status === 'downloading') return { state: p.total ? t('Downloading {pct} %', { pct: Math.round((100 * (p.current ?? 0)) / p.total) }) : t('Downloading'), cls: 'run' }
      if (p.status === 'subscribed') return { state: t('Subscribed'), cls: 'run' }
      if (p.status === 'failed') return { state: t('Failed'), cls: 'warn', problem: true }
      // Done downloading a mod that was not here: the check still has the copy from before until the folder is read again.
      // (A copy downloaded again only counts once the check says so: Steam may have kept the old files.)
      if (p.status === 'installed' && !(e.steamId && again.has(e.steamId))) return { state: t('Installed'), cls: 'ok' }
    }
    if (!c || c.state === 'ok') return { state: e.steamId && again.has(e.steamId) ? t("Same as {host}'s", { host }) : t('Done'), cls: 'ok' }
    if (c.state === 'missing') {
      const src = sourceOf(e, e.mod ? data.index.mods.get(e.mod) : undefined)
      return { state: src === 'host' ? t('Only {host} has it', { host }) : src === 'workshop' ? (phase === 'fetch' ? t('Waiting') : t('Not downloaded')) : t('Needs a download'), cls: 'warn', problem: true }
    }
    if (c.state === 'older') return { state: phase === 'fetch' ? t('Waiting') : t('Still older'), cls: phase === 'fetch' ? 'run' : 'warn', problem: phase !== 'fetch' }
    return { state: t('Differs'), cls: 'warn', problem: true }
  }
  const src = (e: FriendEntry) => {
    const s = sourceOf(e, e.mod ? data.index.mods.get(e.mod) : undefined)
    return { workshop: 'Workshop', loverslab: 'LoversLab', nexus: 'Nexus Mods', download: t('download'), host: t('only {host} has it', { host }) }[s]
  }
  const rows: Row[] = []
  const named = new Set<string>()
  for (const c of changes) {
    const e = c.entry
    named.add(e.pack.toLowerCase())
    if (c.kind === 'added') rows.push({ key: `a${e.pack}`, sym: '+', name: nameOf(e), note: `${t('added')} · ${src(e)}`, ...stateOf(e) })
    if (c.kind === 'removed') rows.push({ key: `r${e.pack}`, sym: '−', name: nameOf(e), note: t('taken out – not loaded here either'), state: t('Done'), cls: 'ok' })
    if (c.kind === 'moved') rows.push({ key: `m${e.pack}`, sym: '↕', name: nameOf(e), note: c.above ? t('moved above {name}', { name: nameOf(c.above) }) : t('moved to the bottom'), state: t('Done'), cls: 'ok' })
    if (c.kind === 'version') rows.push({ key: `v${e.pack}`, sym: '⟳', name: nameOf(e), note: t('{host} has a new version', { host }), ...stateOf(e) })
  }
  for (const c of checks) {
    const retried = !!c.entry.steamId && again.has(c.entry.steamId)
    const subscribed = !!c.entry.steamId && fetched.has(c.entry.steamId)
    if (c.state === 'ok' && !retried && !subscribed) continue
    if (named.has(c.entry.pack.toLowerCase())) continue
    const e = c.entry
    const note = c.state === 'missing' ? `${t('not on this PC')} · ${src(e)}`
      : c.state === 'ok' && subscribed ? `${t('was not on this PC')} · ${t('subscribed')}`
      : c.state === 'ok' ? t("your copy was older than {host}'s – downloaded again", { host })
      : c.state === 'older' && retried ? t("Still older than {host}'s after downloading it again. Steam may not have the new version yet – try again in a few minutes.", { host })
      : c.state === 'older' ? t("Your copy is older than {host}'s.", { host })
      : c.state === 'newer' ? t("Your copy is newer than {host}'s. {host}'s copy may be outdated – {host}'s app now suggests downloading it again.", { host })
      : retried ? t("Still differs after downloading it again. {host}'s copy may be outdated – {host}'s app now suggests downloading it again.", { host })
      : t("Your file is not the same as {host}'s.", { host })
    rows.push({ key: `c${e.pack}`, sym: c.state === 'missing' || (c.state === 'ok' && subscribed) ? '+' : c.state === 'newer' || c.state === 'differs' ? '!' : '⟳', name: nameOf(e), note, ...stateOf(e) })
  }
  const tried = [...fetched, ...again]
  const total = Math.max(1, tried.length)
  const doneCount = tried.filter((id) => progress[id]?.status === 'installed').length
  const pct = phase === 'sync' ? 5 : phase === 'fetch' ? 10 + (80 * doneCount) / total : phase === 'start' ? 100 : 90
  const title = changes.length ? t('{host} changed the playset', { host }) : t('Getting ready to play with {host}', { host })

  return (
    <div className="modal-backdrop">
      <div className="modal friends-dialog">
        <h2>{title}</h2>
        <p className="lead">
          {changes.length ? `${profile.name} · ${fetchOnly ? t('Your app takes it over.') : t('Your app takes it over, then the game starts.')}` : `${profile.name} · ${t('Checking your copies against {host}’s.', { host })}`}
        </p>
        {gone && <p className="callout small">{gone}</p>}
        {rows.length > 0 && (
          <ul className="friends-changes">
            {rows.map((r) => (
              <li key={r.key} className={r.problem ? 'problem' : ''}>
                <span className={`sym${r.sym === '+' ? ' add' : ''}`}>{r.sym}</span>
                <span><b>{r.name}</b><small>{r.note}</small></span>
                <span className={`st ${r.cls}`}>{r.state}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="friends-bar"><i style={{ width: `${pct}%` }} /></div>
        <p className="small muted friends-under">
          {fetchOnly && phase !== 'wait' ? (phase === 'start' ? t('Done') : t('Fetching what is missing…'))
            : phase === 'start' ? t('The game is starting.')
            : phase === 'wait' ? (blocking.length ? t('Some files are still missing. Install them, or play without them.') : t("If one copy still differs, the game's lobby may not let you in together."))
            : t('The game starts once everything is in place.')}
        </p>
        <div className="form-actions friends-foot">
          <button className="btn" onClick={onClose}>{phase === 'start' || fetchOnly ? t('Close') : t('Cancel the start')}</button>
          <span className="spacer" />
          {phase === 'wait' && blocking.length > 0 && <button className="btn" onClick={() => { onClose(); onInstall() }}>{t('Go to the install step')}</button>}
          {phase !== 'start' && !fetchOnly && <button className="btn" disabled={phase === 'sync'} onClick={start}>{t('Play anyway')}</button>}
        </div>
      </div>
    </div>
  )
}
