import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { InstalledPack } from '@shared/api'
import { groupsOf, modifiedCopies, tableTitle, toHash, withoutOriginal, type Change, type ChangedFile, type ChangeGroup, type ModifiedReport, type ModifiedSummary, type Whose } from '@shared/modified'
import { steamUrl, useData, type AppData } from './data'
import { usePackHashes } from './Friends'
import { t, tn } from './i18n'
import { modOfPack, othersOf, titleOfPack } from './Recipes'
import { size } from './Versions'

/**
 * Modding → Recipes (mocks/mc1–mc3): the modder's own changed copies of mods next to the originals, and every change to tick or leave
 * (main/modified.ts works them out). Nothing of it leaves the PC until a recipe is shared.
 */

export const day = (ms: number): string => new Date(ms).toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export interface Origin {
  /** When its author last updated the installed version (ms). */
  updated?: number
  /** The catalog knows a newer one than the installed. */
  newer?: number
  by?: string
  page?: { url: string; label: string }
  notes?: string
}
/** Who made a pack, when it was last updated and where its page is – as far as Steam's files and the catalog say. */
export function originOf(data: AppData, p: InstalledPack): Origin {
  const mod = modOfPack(data, p)
  const s = mod?.sources
  const by = mod?.authors?.length ? mod.authors.join(', ') : undefined
  if (p.steamId) {
    const at = data.scan?.workshopVersions?.[p.steamId]?.t
    const listed = Date.parse(s?.steam?.find((x) => x.id === p.steamId)?.updated ?? '')
    const updated = at ? at * 1000 : listed || undefined
    return {
      by, updated, ...(at && listed > at * 1000 + 86_400_000 ? { newer: listed } : {}),
      page: { url: steamUrl(p.steamId), label: t('Steam page') }, notes: `https://steamcommunity.com/sharedfiles/filedetails/changelog/${p.steamId}`
    }
  }
  const page = s?.loverslab?.url ? { url: s.loverslab.url, label: t('LoversLab page') } : s?.nexus?.url ? { url: s.nexus.url, label: t('Nexus page') } : s?.steam?.[0] ? { url: steamUrl(s.steam[0].id), label: t('Steam page') } : s?.discord?.[0]?.messageUrl ? { url: s.discord[0].messageUrl, label: t('Discord post') } : undefined
  return { by, updated: Date.parse(mod?.updated ?? '') || undefined, page }
}
export const Out = ({ url, children }: { url: string; children: ReactNode }) => <a onClick={(e) => { e.stopPropagation(); void window.api.openExternal(url) }}>{children} ↗</a>

// ---- the list on the overview ------------------------------------------------------------------------------------------------

const BIG = 400_000_000 // larger files are read only when the modder opens them
const SHOWN = 6

/** What is different, counted one file after the other in the background. */
function useSummaries(copies: { copy: InstalledPack; original: InstalledPack }[]): Record<string, ModifiedSummary | { error: string }> {
  const data = useData()
  const [out, setOut] = useState<Record<string, ModifiedSummary | { error: string }>>({})
  const key = copies.map((c) => `${c.copy.path}:${c.copy.mtime}:${c.original.mtime}`).join('|')
  useEffect(() => {
    let live = true
    void (async () => {
      for (const { copy, original } of copies) {
        if (!live) return
        if (copy.size > BIG) continue
        const r = await window.api.modifiedSummary([original.path, ...othersOf(data, original.path).filter((p) => p !== copy.path)], copy.path, originOf(data, original).updated).catch((e) => ({ error: String(e) }))
        if (live) setOut((o) => ({ ...o, [copy.path]: r }))
      }
    })()
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return out
}

export function ModifiedCopies({ open }: { open(copy: InstalledPack): void }) {
  const data = useData()
  const packs = data.scan?.packs
  const { hashes } = usePackHashes(useMemo(() => toHash(packs ?? []), [packs]))
  const copies = useMemo(() => modifiedCopies(packs ?? [], hashes), [packs, hashes])
  const [all, setAll] = useState(false)
  const shown = all ? copies : copies.slice(0, SHOWN)
  const said = useSummaries(shown)
  const alone = useMemo(() => withoutOriginal(packs ?? [], (p) => !!modOfPack(data, p)), [packs, data.index]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!copies.length && !alone.length) return null
  const line = (s: ModifiedSummary | { error: string } | undefined, big: boolean): ReactNode => {
    if (!s) return <span className="muted">{big ? t('Large file: compare to see') : t('Comparing…')}</span>
    if ('error' in s) return <span className="muted">{t('Could not be compared')}</span>
    const own = s.yours + s.both
    const rest = [s.theirs > 0 && t('plus {n} from the update', { n: s.theirs }), s.lacks > 0 && tn(s.lacks, 'The original has {n} file more', 'The original has {n} files more')].filter(Boolean).join(' · ')
    return <>{own ? tn(own, '{n} change', '{n} changes') : t('No changes of yours')}{rest && <small>{rest}</small>}</>
  }
  return (
    <>
      <h3 className="fd">{t('Your modified copies')}</h3>
      <p className="muted rc-intro">{t('Files in the game’s data folder that differ from the Workshop’s: changed by you, or simply an older version. Only you see this list.')}</p>
      {copies.length > 0 && <div className="mc-list">
        <div className="mc-row h"><span>{t('Mod')}</span><span>{t('Your copy')}</span><span>{t('Original')}</span><span>{t('Differences')}</span><span /></div>
        {shown.map(({ copy, original }) => {
          const o = originOf(data, original)
          return (
            <div key={copy.path} className="mc-row">
              <span><b>{titleOfPack(data, original)}</b><small>{[o.by && t('by {name}', { name: o.by }), copy.file].filter(Boolean).join(' · ')}</small></span>
              <span>{day(copy.mtime)}</span>
              <span>{o.updated ? day(o.updated) : t('unknown')}{o.updated && o.updated > copy.mtime ? <small className="warn-text">{t('newer than your copy')}</small> : null}{o.page && <small><Out url={o.page.url}>{o.page.label}</Out></small>}</span>
              <span>{line(said[copy.path], copy.size > BIG)}</span>
              <span className="act"><button onClick={() => open(copy)}>{t('Compare')}</button></span>
            </div>
          )
        })}
      </div>}
      {shown.length < copies.length && <p><a onClick={() => setAll(true)}>{t('Show all {n}', { n: copies.length })}</a></p>}
      {alone.length > 0 && <details className="mc-alone">
        <summary>{tn(alone.length, '{n} pack from Nexus, LoversLab or Discord: the app has no original here to compare it with', '{n} packs from Nexus, LoversLab or Discord: the app has no originals here to compare them with')}</summary>
        <p className="muted">{t('Changed one of them? Choose it, then the file as its author published it.')}</p>
        <ul>{alone.map((p) => <li key={p.path}><a onClick={() => open(p)}>{p.file}</a> <small>{titleOfPack(data, p)} · {day(p.mtime)}</small></li>)}</ul>
      </details>}
    </>
  )
}

// ---- every change, to tick or leave ------------------------------------------------------------------------------------------

const FEW = 12 // of more changes in one file only the first are shown
const MANY = 60 // and of more files

function Tick({ ids, picked, onPick, label }: { ids: string[]; picked: Set<string>; onPick(ids: string[], on: boolean): void; label?: string }) {
  const n = ids.filter((i) => picked.has(i)).length
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = n > 0 && n < ids.length }, [n, ids.length])
  return <input ref={ref} type="checkbox" aria-label={label} checked={n === ids.length} onChange={(e) => onPick(ids, e.target.checked)} />
}

const WHOLE: Record<NonNullable<ChangedFile['whole']>, () => string> = {
  new: () => t('new file'), format: () => t('whole table'), other: () => t('whole file'), many: () => t('whole file: too many changes to show one by one'), ends: () => t('only its line ends differ')
}

function Row({ c, file, repeat, tick }: { c: Change; file: ChangedFile; repeat: boolean; tick: ReactNode }) {
  if (c.what === 'lines') return (
    <div className="mc-lines">
      {tick}
      <pre className="rc-lines">
        {c.before!.map((l, i) => <span key={`b${i}`}><em>{c.at! - c.before!.length + i}</em>{l || ' '}</span>)}
        {c.removed!.slice(0, 60).map((l, i) => <del key={`d${i}`}><em>{c.at! + i}</em>{l || ' '}</del>)}
        {c.added!.slice(0, 60).map((l, i) => <ins key={`i${i}`}><em>{c.at! + i}</em>{l || ' '}</ins>)}
        {(c.after!.some((l) => l.trim()) ? c.after! : []).map((l, i) => <span key={`a${i}`}><em>{c.at! + c.added!.length + i}</em>{l || ' '}</span>)}
      </pre>
    </div>
  )
  if (c.what === 'file') return (
    <div className="mc-t">{tick}<span><b>{file.path.split('/').pop()}</b><small>{file.path}</small></span>
      <span className="f">{WHOLE[file.whole ?? 'other']()}</span><span className="v">{file.from !== undefined ? t('format {from} → {to}', { from: file.from, to: file.to! }) : size(file.size)}</span></div>
  )
  const text = file.kind === 'texts'
  const what = c.what === 'value' ? (text ? t('text') : c.field) : c.what === 'added' ? (text ? t('new text') : t('new row')) : c.whose === 'theirs' ? t('not in your copy') : text ? t('text taken out') : t('row taken out')
  return (
    <div className={`mc-t${repeat ? ' again' : ''}`}>
      {tick}
      <span>{!repeat && <>{c.name && <b>{c.name}</b>}<small className={c.name ? undefined : 'key'}>{c.row}</small></>}</span>
      <span className="f">{what}</span>
      <span className="v">{c.was !== undefined && <s>{c.was || t('(empty)')}</s>}{c.was !== undefined && c.now !== undefined && <i>→</i>}{c.now !== undefined && <b>{c.now || t('(empty)')}</b>}</span>
    </div>
  )
}

function FileChanges({ file, changes, folded, picked, onPick }: { file: ChangedFile; changes: Change[]; folded: boolean; picked: Set<string>; onPick(ids: string[], on: boolean): void }) {
  const [open, setOpen] = useState(!folded)
  const [all, setAll] = useState(false)
  const alone = changes.length === 1 && changes[0].what === 'file'
  const shown = !open ? [] : all || changes.length <= FEW + 3 ? changes : changes.slice(0, FEW)
  const title = file.kind === 'tables' ? tableTitle(file.path) : file.kind === 'texts' ? t('Texts') : file.path.split('/').pop()!
  const row = (c: Change, i: number) => <Row key={c.id} c={c} file={file} repeat={i > 0 && c.what === 'value' && shown[i - 1].what === 'value' && shown[i - 1].row === c.row} tick={<Tick ids={[c.id]} picked={picked} onPick={onPick} label={[c.name ?? c.row, c.field].filter(Boolean).join(', ')} />} />
  if (alone) return <div className="mc-file">{row(changes[0], 0)}</div>
  return (
    <div className="mc-file">
      <header><Tick ids={changes.map((c) => c.id)} picked={picked} onPick={onPick} label={title} /><b>{title}</b><small title={file.path}>{file.kind === 'tables' ? file.path.split('/').pop() : file.path}</small>
        <a onClick={() => setOpen(!open)}>{open ? t('hide') : tn(changes.length, 'show {n} change', 'show {n} changes')}</a></header>
      {shown.map(row)}
      {open && shown.length < changes.length && <p className="more"><a onClick={() => setAll(true)}>{t('{n} more', { n: changes.length - shown.length })}</a></p>}
    </div>
  )
}

const HEAD: Record<Whose, (certain: boolean) => [title: string, says: string]> = {
  yours: () => [t('Your changes'), ''],
  both: () => [t('Changed by you and by the update'), t('Ticked, yours replaces what the author made of it.')],
  theirs: (certain) => [certain ? t('From the update') : t('Probably from the update'), t('The original has these since your copy was made. Leave them unticked, or your recipe undoes the update.')]
}

export function ChangeGroups({ r, picked, onPick }: { r: ModifiedReport; picked: Set<string>; onPick(ids: string[], on: boolean): void }) {
  const groups = useMemo(() => groupsOf(r), [r])
  const [more, setMore] = useState(1)
  return (
    <>
      {groups.map((g: ChangeGroup) => {
        const ids = g.files.flatMap((f) => f.changes.map((c) => c.id))
        const [title, says] = HEAD[g.whose](r.certain)
        return (
          <section key={g.whose} className={`mc-g ${g.whose}`}>
            <header><Tick ids={ids} picked={picked} onPick={onPick} label={title} /><h3>{title}</h3><small>{t('{n} of {all} ticked', { n: ids.filter((i) => picked.has(i)).length, all: ids.length })}</small></header>
            {says && <p>{says}</p>}
            {g.files.slice(0, more * MANY).map((f) => <Fragment key={f.file.path}><FileChanges {...f} folded={g.whose === 'theirs' || g.files.length > 12} picked={picked} onPick={onPick} /></Fragment>)}
            {g.files.length > more * MANY && <p><a onClick={() => setMore(more + 1)}>{t('{n} more', { n: g.files.length - more * MANY })}</a></p>}
          </section>
        )
      })}
    </>
  )
}
