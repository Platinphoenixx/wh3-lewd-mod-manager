import { useEffect, useMemo, useState } from 'react'
import type { CommunityFix, Mod } from '@catalog/schema'
import type { LoversLabJob, LoversLabProgress, SteamProgress } from '@shared/api'
import { archivesFor, discordServerOf, downloadHints, installSourceFor, neededParts, packHints, packsToFetch, type InstallSource } from '@shared/install'
import type { ResolvedEntry } from '@shared/profile'
import { useData } from './data'
import { ModCover, withParents } from './ModCover'
import { skaven } from './look'
import { WarpPipe } from './Vermin'
import { t as tr, tn } from './i18n'
import { findLocal, type LocalMatch, type LocalScan } from '@shared/localfiles'
import { steamWords } from '@shared/workshop'

interface Missing {
  entry: ResolvedEntry
  source: InstallSource
  modId?: string
}

/** Everything a profile still needs, grouped by where it comes from, with one action per group/entry. */
/** characters = the profile's characters: for mods with one version per character, theirs is taken. */
/** A community fix the profile uses, and whether its files are installed. */
export interface UsedFix {
  mod: Mod
  fix: CommunityFix
  installed: boolean
}

export function InstallPanel({ missing, characters = [], fixes = [] }: { missing: ResolvedEntry[]; characters?: string[]; fixes?: UsedFix[] }) {
  const data = useData()
  const wanted = (i: Missing) => {
    const mod = i.modId ? data.index.mods.get(i.modId) : undefined
    return mod ? packsToFetch(mod, i.entry.pack, i.entry.need, characters) : undefined
  }
  const [busy, setBusy] = useState<string | null>(null)
  const [log, setLog] = useState<string[]>([])
  const [progress, setProgress] = useState<Record<string, SteamProgress>>({})

  useEffect(() => window.api.onSteamProgress((p) => setProgress((s) => ({ ...s, [p.id]: p }))), [])

  const items: Missing[] = useMemo(
    () =>
      missing.map((entry) => {
        const t = entry.key.startsWith('mod:') ? entry.key.slice(4) : undefined
        return { entry, source: installSourceFor(data.catalog, data.index, entry), modId: t }
      }),
    [missing, data.catalog, data.index]
  )
  const steam = items.filter((i) => i.source.kind === 'steam')
  const others = items.filter((i) => i.source.kind !== 'steam')
  const note = (m: string) => m && setLog((l) => [m, ...l].slice(0, 12))

  // Files the player already has in their folders (Settings → Files you already have) stand in for downloads.
  const [local, setLocal] = useState<LocalScan | null>(null)
  const [looking, setLooking] = useState<'idle' | 'looking' | 'failed'>('idle')
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const [useOlder, setUseOlder] = useState<Set<string>>(new Set())
  const lookLocal = async (force?: boolean) => {
    setLooking('looking')
    try { setLocal(await window.api.localFiles(force)); setLooking('idle') } catch { setLooking('failed') }
  }
  useEffect(() => { if (others.length) void lookLocal() }, [others.length])
  const needs = others.map((i) => {
    const packs = wanted(i) ?? i.entry.need ?? (i.entry.pack ? [i.entry.pack] : [])
    // A mod made only of versions to pick from: any of its download packs that is on the PC.
    const mod = i.modId ? data.index.mods.get(i.modId) : undefined
    return packs.length ? { key: i.entry.key, modId: i.modId, name: i.entry.name, packs }
      : { key: i.entry.key, modId: i.modId, name: i.entry.name, packs: (mod?.packs ?? []).filter((x) => x.from === 'download').map((x) => x.file), anyOf: true }
  })
  const needed = needs.reduce((s, n) => s + (n.anyOf ? 1 : n.packs.length), 0)
  const found = local ? findLocal(data.index, local.files, needs) : []
  const id = (m: LocalMatch) => `${m.key}|${m.pack}`
  const preferNewer = data.settings.preferNewer !== false
  const chosen = found.filter((m) => !skip.has(id(m)) && (!m.newer || !preferNewer || useOlder.has(id(m))))
  const useLocal = async () => {
    setBusy('local')
    const r = await window.api.installLocal(chosen)
    note(r.ok ? (data.settings.sourceMove ? tr('{message} (moved from your folders)', { message: r.message }) : tr('{message} (copied from your folders)', { message: r.message })) : r.message)
    setBusy(null)
    setSkip(new Set())
    data.rescan()
    await lookLocal()
  }
  const toggle = (set: (f: (s: Set<string>) => Set<string>) => void, k: string) =>
    set((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const [allFound, setAllFound] = useState(false)
  // Said when the look found nothing or could not read a folder, so a file the player has is never passed over silently.
  const unread = (local?.folders ?? []).filter((f) => f.error)
  const lookLine = needed > 0 && found.length < needed && (looking !== 'idle' || !local || unread.length > 0 || found.length === 0) && (
    <p className="small muted local-look">
      {looking === 'looking' ? tr('Looking in your folders…')
        : looking === 'failed' || !local ? tr('Could not look in your folders (Settings → Files you already have).')
        : !local.folders.length ? tr('No folders to look in (Settings → Files you already have).')
        : unread.length ? tr('Could not read: {folders}.', { folders: unread.map((f) => `${f.path} (${f.error})`).join(', ') })
        : tr('Not found in {folders}.', { folders: local.folders.map((f) => f.path).join(', ') })}
      {local && looking === 'idle' && <> {tr('Looked {time}.', { time: new Date(local.scannedAt).toLocaleTimeString() })}</>}{' '}
      {looking !== 'looking' && <button className="link" onClick={() => void lookLocal(true)}>{tr('Look again')}</button>}
    </p>
  )
  const foundGroup = found.length > 0 && (
    <div className="install-group local-found">
      <div className="local-head">
        <h4>{needed === 1 ? tr('Found the missing file on your PC') : tr('Found {found} of {n} missing files on your PC', { found: found.length, n: needed })}</h4>
        <button className="primary" disabled={!!busy || !chosen.length} onClick={() => void useLocal()}>{chosen.length === found.length
          ? tn(chosen.length, 'Use the file', 'Use all {n} files')
          : tn(chosen.length, 'Use {n} file', 'Use {n} files')}</button>
      </div>
      <p className="small muted">{data.settings.sourceMove ? tr('They are moved into the game’s data folder.') : tr('They are copied into the game’s data folder.')}</p>
      <table className="local-files small">
        <tbody>
          {(allFound ? found : found.slice(0, 8)).map((m) => {
            const off = skip.has(id(m)) || (!!m.newer && preferNewer && !useOlder.has(id(m)))
            return (
              <tr key={id(m)} className={off ? 'off' : ''}>
                <td className="name">{m.name}{needs.find((n) => n.key === m.key)!.packs.length > 1 && <span className="muted"> · {m.pack}</span>}</td>
                <td className="path">{m.file.path}{m.file.inArchive ? ` → ${m.file.name}` : ''}{m.file.name.toLowerCase() !== m.pack.toLowerCase() && <span> {tr('(installed as {pack})', { pack: m.pack })}</span>}</td>
                <td className={m.newer ? 'warn-text' : 'ok-text'}>{m.newer ? tr('from {date} · the mod’s page has one from {newer}', { date: m.file.date, newer: m.newer }) : tr('from {date}', { date: m.file.date })}</td>
                <td className="act">
                  {m.newer && preferNewer
                    ? <button className="link" onClick={() => toggle(setUseOlder, id(m))}>{useOlder.has(id(m)) ? tr('Download the new one instead') : tr('Use mine anyway')}</button>
                    : <button className="link" onClick={() => toggle(setSkip, id(m))}>{skip.has(id(m)) ? tr('Use this one') : tr('Not this one')}</button>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {found.length > 8 && <button className="link small" onClick={() => setAllFound(!allFound)}>{allFound ? tr('Show fewer') : tr('Show {n} more', { n: found.length - 8 })}</button>}
    </div>
  )

  const subscribeAll = async () => {
    setBusy('steam')
    const ids = [...new Set(steam.map((i) => (i.source as { id: string }).id))]
    const r = await window.api.subscribeWorkshop(ids)
    note(r.ok ? tr('Steam: {done} of {n} installed.', { done: r.results.filter((x) => x.status === 'installed').length, n: ids.length }) : steamWords(r.message) ?? tr('Steam failed.'))
    r.results.filter((x) => x.error).forEach((x) => note(tr('Workshop {id}: {error}', { id: x.id, error: x.error ?? '' })))
    // An item the Workshop no longer has: the catalog's source is broken (anonymous statistics, if on).
    r.results.filter((x) => x.status === 'failed' && /not on the Workshop any more/.test(x.error ?? '')).forEach((x) => {
      const mod = steam.find((i) => (i.source as { id: string }).id === x.id)?.modId
      if (mod) void window.api.statsNote({ download: { mod, source: 'steam', kind: 'item-gone' } })
    })
    setBusy(null)
    data.rescan()
  }

  const fromNexus = async (i: Missing) => {
    setBusy(i.entry.key)
    const mod = i.modId ? data.index.mods.get(i.modId) : undefined
    const hints = mod ? packHints(mod, wanted(i)) : []
    const r = await window.api.installFromNexus((i.source as { url: string }).url, i.modId, hints)
    note(r.message)
    setBusy(null)
    if (r.ok) data.rescan()
  }

  const fromLL = async (i: Missing) => {
    setBusy(i.entry.key)
    // The window marks the file this profile uses and says what the other files are.
    const mod = i.modId ? data.index.mods.get(i.modId) : undefined
    const hints = mod ? downloadHints(mod, wanted(i)) : []
    const r = await window.api.installFromLoversLab((i.source as { url: string }).url, i.modId, hints)
    note(r.message)
    setBusy(null)
    if (r.ok) data.rescan()
  }

  // All LoversLab mods in one go (setting): one window works through the list.
  const fromLLs = others.filter((i) => i.source.kind === 'loverslab')
  const [queue, setQueue] = useState<Record<string, LoversLabProgress>>({})
  useEffect(() => window.api.onQueueProgress((p) => setQueue((s) => ({ ...s, [p.modId]: p }))), [])
  const queueAll = async () => {
    setBusy('queue')
    setQueue({})
    const jobs: LoversLabJob[] = fromLLs.map((i) => {
      const mod = i.modId ? data.index.mods.get(i.modId) : undefined
      return {
        modId: i.modId ?? i.entry.key,
        name: i.entry.name,
        url: (i.source as { url: string }).url,
        archives: mod ? archivesFor(mod, wanted(i)) : undefined,
        hints: mod ? downloadHints(mod, wanted(i)) : undefined
      }
    })
    const r = await window.api.installQueueFromLoversLab(jobs)
    note(tr('LoversLab: {done} of {n} installed.', { done: r.filter((x) => x.ok).length, n: jobs.length }))
    r.filter((x) => !x.ok).forEach((x) => note(`${data.index.mods.get(x.modId)?.name ?? x.modId}: ${x.message}`))
    setBusy(null)
    data.rescan()
  }
  const QUEUE_LABEL: Record<LoversLabProgress['status'], string> = {
    downloading: tr('downloading…'), choose: tr('choose the file in the LoversLab window'), installed: tr('installed'), failed: tr('failed'), skipped: tr('skipped')
  }

  const fromFile = async (i?: Missing) => {
    setBusy(i?.entry.key ?? 'file')
    const r = await window.api.installFromFile(i?.modId)
    note(r.message)
    setBusy(null)
    if (r.ok) data.rescan()
  }

  // Files from a community fix stand in for the published ones; they come from the links the player shared.
  const fixFile = async (u: UsedFix) => {
    setBusy(`fix:${u.fix.id}`)
    const r = await window.api.installFromFile(u.mod.id, u.fix.id)
    note(r.message)
    setBusy(null)
    if (r.ok) data.rescan()
  }
  const fixGroup = fixes.length > 0 && (
    <div className="install-group install-fixes">
      <h4>{tr('Community fixes in this playset')}</h4>
      <ul className="small">
        {fixes.map((u) => (
          <li key={u.fix.id}>
            <b>{u.mod.name}</b>: {u.installed ? <span className="ok-text">{tr('fix installed')}</span> : <span>{u.fix.steps}</span>}
            <div className="row-actions">
              {u.fix.links.map((l) => <button key={l} onClick={() => window.api.openExternal(l)}>{tr('Open {site}', { site: new URL(l).hostname.replace(/^www\./, '') })}</button>)}
              <button disabled={!!busy} onClick={() => void fixFile(u)}>{tr("Add the fix's file…")}</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )

  // Without the game nothing can be told apart: every mod would look missing, also those the player has.
  if (data.scan && !data.scan.gamePath) return (
    <div className="callout warn">
      <p>{tr('The app did not find your game, so it cannot see which mods you have.')}</p>
      <p><button className="primary" onClick={() => void data.chooseGame()}>{tr('Choose the game folder…')}</button></p>
    </div>
  )

  if (!items.length) return fixes.length && fixes.some((u) => !u.installed)
    ? <div className="install-panel callout">{fixGroup}{log.length > 0 && <ul className="small install-log">{log.map((l, n) => <li key={n}>{l}</li>)}</ul>}</div>
    : <p className="inst-done">✓ {skaven(tr('Everything in this playset is installed.'), tr('All here, yes-yes! Everything in this playset is installed.'))}</p>

  const thumb = (i: (typeof items)[number]) => {
    const m = i.modId ? data.index.mods.get(i.modId) : undefined
    return <span className="ph"><ModCover mods={m ? withParents(data.index.mods, m) : []} placeholder={i.entry.name.slice(0, 1)} /></span>
  }
  const rowKey = (i: (typeof items)[number]) => `${i.entry.key}:${i.entry.pack ?? ''}:${i.entry.steamId ?? ''}`
  const partOf = (i: (typeof items)[number]) => (items.filter((x) => x.entry.key === i.entry.key).length > 1 && i.entry.pack ? i.entry.pack : '')
  const by = (kind: string) => others.filter((i) => i.source.kind === kind)
  const ll = by('loverslab'), nx = by('nexus'), pages = others.filter((i) => i.source.kind === 'discord' || i.source.kind === 'manual')
  const otherRow = (i: (typeof items)[number]) => {
    const needs = neededParts(i.modId ? data.index.mods.get(i.modId) : undefined, i.entry.need, i.entry.picked)
    const q = i.modId ? queue[i.modId] : undefined
    const server = i.source.kind === 'discord' ? discordServerOf(i.source.url) : null
    return (
      <div key={rowKey(i)} className="inst-row">
        {thumb(i)}
        <div className="tx">
          <b>{i.entry.name}</b>
          <small>{[partOf(i), needs.length ? tr('needs {parts}', { parts: needs.join(', ') }) : ''].filter(Boolean).join(' · ')}</small>
          {server && <small className="muted">{tr('Discord shows the post only to members of {server}: join it first, then open the post.', { server: server.name })}</small>}
        </div>
        <span className={`st${q ? ' go' : ''}`}>{q ? (q.status === 'installed' ? tr('partly installed') : QUEUE_LABEL[q.status]) : ''}</span>
        <span className="acts">
          {i.source.kind === 'loverslab' && <button className="btn" disabled={!!busy} onClick={() => fromLL(i)}>{tr('Download')}</button>}
          {i.source.kind === 'nexus' && <><button className="btn" disabled={!!busy} onClick={() => fromNexus(i)}>{tr('Download')}</button><a onClick={() => window.api.openExternal((i.source as { url: string }).url)}>{tr('browser')}</a></>}
          {server && <a onClick={() => window.api.openExternal(server.invite)}>{tr('Join {server}', { server: server.name })}</a>}
          {i.source.kind === 'discord' && <button className="btn" onClick={() => window.api.openExternal((i.source as { url: string }).url)}>{tr('Open the post')}</button>}
          {i.source.kind === 'manual' && i.source.url && <button className="btn" onClick={() => window.api.openExternal((i.source as { url: string }).url)}>{tr('Open the page')}</button>}
          <a onClick={() => !busy && fromFile(i)}>{tr('Add file…')}</a>
        </span>
      </div>
    )
  }
  const n = new Set(items.map((i) => i.entry.key)).size
  // One row per Workshop item (a mod's entry and its pack's entry name the same item).
  const steamRows = steam.filter((i, k) => steam.findIndex((x) => (x.source as { id: string }).id === (i.source as { id: string }).id) === k)
  return (
    <div className="install-panel">
      {fixGroup}
      {foundGroup}
      {lookLine}
      <h2 className="inst-title">{tn(n, '{n} mod to get', '{n} mods to get')}</h2>
      {steam.length > 0 && (
        <section className="inst-group">
          <div className="gh"><h3>Steam Workshop</h3><small>{tn(steamRows.length, '{n} item · one click', '{n} items · one click')}</small>
            <button className="btn primary" disabled={!!busy} onClick={subscribeAll}>{tr('Subscribe to all')}</button></div>
          {steamRows.map((i) => {
            const pr = progress[(i.source as { id: string }).id]
            return (
              <div key={rowKey(i)} className="inst-row">
                {thumb(i)}
                <div className="tx"><b>{i.entry.name}</b>{partOf(i) && <small>{partOf(i)}</small>}</div>
                <span className={`st${pr ? ' go' : ''}`}>{pr ? `${pr.status}${pr.status === 'downloading' && pr.total ? ` ${Math.round(((pr.current ?? 0) / pr.total) * 100)} %` : ''}` : tr('Waiting')}</span>
                <span className="acts" />
                {pr?.status === 'downloading' && <WarpPipe part={pr.total ? (pr.current ?? 0) / pr.total : undefined} />}
              </div>
            )
          })}
          <p className="hint">{tr('Steam must be running; big downloads go on in Steam.')}</p>
        </section>
      )}
      {ll.length > 0 && (
        <section className="inst-group">
          <div className="gh"><h3>LoversLab</h3><small>{tn(ll.length, '{n} mod · your account', '{n} mods · your account')}</small>
            {data.settings.autoLoversLab !== false && ll.length > 1 && <button className="btn primary" disabled={!!busy} onClick={queueAll}>{tr('Download all')}</button>}</div>
          {ll.map(otherRow)}
          <p className="hint">{tr('Opens in its own window; sign in once. The window shows which file to take.')}</p>
        </section>
      )}
      {nx.length > 0 && (
        <section className="inst-group">
          <div className="gh"><h3>Nexus Mods</h3><small>{tn(nx.length, '{n} mod · your account', '{n} mods · your account')}</small></div>
          {nx.map(otherRow)}
          <p className="hint">{tr('Opens in its own window: sign in once, then “Manual download”. If it will not let you in, use your browser and drop the file here.')}</p>
        </section>
      )}
      {pages.length > 0 && (
        <section className="inst-group">
          <div className="gh"><h3>{tr('Discord and other pages')}</h3><small>{tn(pages.length, '{n} mod · in your browser', '{n} mods · in your browser')}</small></div>
          {pages.map(otherRow)}
          <p className="hint">{tr('Download the file there, then add it here or drop it onto this window.')}</p>
        </section>
      )}
      {log.length > 0 && <ul className="small install-log">{log.map((l, k) => <li key={k}>{l}</li>)}</ul>}
    </div>
  )
}
