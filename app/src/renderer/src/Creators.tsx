import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ExternalMod, Mod, ModTarget, Preset } from '@catalog/schema'
import { useData, type AppData } from './data'
import { CreatorLink, ExaltedMark } from './Author'
import { t, tn } from './i18n'

/**
 * "Made by": everyone whose mods are in a template or profile, one line each – their mods, what those
 * do, and one ♥ Support button that opens their support pages. The makers of the template's
 * campaign / progression / framework mods come first. Links come from the mods' own pages; the
 * catalog marks links that belong to someone credited on another author's page (`owner`). Who helped with a mod – its pictures, its
 * writing (`Mod.credits`) – has a line of their own too, with what they did and for which mods.
 */
const ROLE: Record<string, string> = { art: 'Art', writing: 'Writing', code: 'Code', translation: 'Translation', testing: 'Testing' }
/** What somebody did for a mod; an author's own words stay as they wrote them. */
export const roleName = (role: string): string => {
  const r = role.trim().toLowerCase()
  return ROLE[r] ? t(ROLE[r]) : role
}

type Work = Pick<Mod, 'id' | 'name' | 'support' | 'authorPages' | 'credits'> & { authors?: string[]; kind?: string; summary?: string; isMod: boolean }

interface Creator {
  name: string
  works: Work[]
  /** Mods of others they helped with, and how. */
  helped: { work: Work; role: string }[]
  support: { platform: string; url: string; owner?: string }[]
  page?: { site: string; url: string }
  lead: boolean
}

export const workOfMod = (m: Mod): Work => ({ ...m, isMod: true })
export const workOfExternal = (e: ExternalMod): Work => ({ ...e, isMod: false })

/** Catalog mods and external mods behind a list of targets (template entries, profile keys). */
export function worksOf(data: AppData, targets: ModTarget[]): Work[] {
  const seen = new Set<string>()
  return targets.flatMap((tg) => {
    const w = 'mod' in tg ? (data.index.mods.get(tg.mod) && workOfMod(data.index.mods.get(tg.mod)!))
      : 'external' in tg ? (() => { const e = data.catalog.external.find((x) => x.id === tg.external); return e && workOfExternal(e) })() : undefined
    if (!w || seen.has(w.id)) return []
    seen.add(w.id)
    return [w]
  })
}

const LEAD_KINDS = ['campaign', 'framework', 'progression']
const leadRank = (c: Creator) => Math.min(...c.works.map((w) => (LEAD_KINDS.includes(w.kind ?? '') ? LEAD_KINDS.indexOf(w.kind!) : 9)))
const firstSentence = (s?: string) => (s ?? '').split(/(?<=[.!?])\s/)[0].replace(/\.$/, '')
/** Short mod name for the list: without bracketed notes and the author's own prefix. */
const shortName = (w: Work, all: Work[]) => {
  const s = w.name.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+-\s+.*$/, '').replace(/^(Readman|Lazy's)\s+/, '').trim()
  // Two mods that shorten to the same name keep their full names.
  return all.filter((x) => x !== w).some((x) => x.name.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+-\s+.*$/, '').replace(/^(Readman|Lazy's)\s+/, '').trim() === s)
    ? w.name.replace(/\s*\(.*?\)\s*/g, ' ').trim() : s || w.name
}

export function creatorsOf(works: Work[], mainIds = new Set<string>()): Creator[] {
  const byName = new Map<string, Creator>()
  const get = (name: string) => {
    const key = name.toLowerCase()
    if (!byName.has(key)) byName.set(key, { name, works: [], helped: [], support: [], lead: false })
    return byName.get(key)!
  }
  for (const w of works) {
    const name = w.authors?.[0] ?? w.authorPages?.[0]?.name
    if (!name) continue
    const c = get(name)
    c.works.push(w)
    if (mainIds.has(w.id) && LEAD_KINDS.includes(w.kind ?? '')) c.lead = true
    c.page ??= w.authorPages?.find((p) => p.site === 'loverslab') ?? w.authorPages?.[0]
    for (const s of w.support ?? []) {
      // A link that belongs to someone else in the list goes to them; otherwise it stays here, named.
      const target = s.owner && works.some((x) => x.authors?.[0] === s.owner || x.credits?.some((p) => p.name === s.owner)) ? get(s.owner) : c
      if (!target.support.some((x) => x.url.toLowerCase() === s.url.toLowerCase())) target.support.push(target === c ? s : { ...s, owner: undefined })
    }
  }
  for (const w of works) for (const p of w.credits ?? []) if (p.name.toLowerCase() !== w.authors?.[0]?.toLowerCase()) get(p.name).helped.push({ work: w, role: p.role })
  const list = [...byName.values()].filter((c) => c.works.length || c.helped.length)
  for (const c of list) c.works.sort((a, b) => Number(LEAD_KINDS.includes(b.kind ?? '')) - Number(LEAD_KINDS.includes(a.kind ?? '')))
  return list.sort((a, b) => Number(b.lead) - Number(a.lead) || (a.lead ? leadRank(a) - leadRank(b) : 0) || b.works.length - a.works.length || a.name.localeCompare(b.name))
}

/**
 * The creator of a mod with the support links found on any of their mods' pages (a link is often only on the main
 * mod's page); links that name someone else as their owner stay with that person.
 */
export function creatorOfMod(data: AppData, mod: Mod): Creator | undefined {
  const name = mod.authors[0]
  if (!name) return creatorsOf([workOfMod(mod)])[0]
  const theirs = data.catalog.mods.filter((m) => m.authors[0]?.toLowerCase() === name.toLowerCase())
    .map((m) => workOfMod({ ...m, support: (m.support ?? []).filter((s) => !s.owner || s.owner.toLowerCase() === name.toLowerCase()) }))
  const c = creatorsOf(theirs).find((x) => x.name.toLowerCase() === name.toLowerCase())
  return c && { ...c, works: c.works.filter((w) => w.id === mod.id), helped: [] }
}

/** ♥ Support: the creator's support pages as a small menu. */
export function SupportButton({ c }: { c: Creator }) {
  const [open, setOpen] = useState(false)
  // The menu opens to the left under the button; where that would leave the drawer or column it sits in (which cut it
  // off), it opens to the right.
  const pop = useRef<HTMLSpanElement>(null)
  const [right, setRight] = useState(false)
  useLayoutEffect(() => {
    if (!open || !pop.current) { setRight(false); return }
    const box = pop.current.closest('.drawer, .side, .pad, main')?.getBoundingClientRect()
    if (box && pop.current.getBoundingClientRect().left < box.left + 4) setRight(true)
  }, [open])
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [open])
  if (!c.support.length) return null
  return (
    <span className="support-menu">
      <button className="support-link" onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>♥ {t('Support')}</button>
      {open && (
        <span ref={pop} className={`support-pop${right ? ' to-right' : ''}`} onClick={(e) => e.stopPropagation()}>
          {c.support.map((s) => (
            <a key={s.url} onClick={() => { window.api.openExternal(s.url); setOpen(false) }}>
              {s.platform}{s.owner ? ` · ${s.owner}` : ''}
              <span className="muted">{s.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</span>
            </a>
          ))}
        </span>
      )}
    </span>
  )
}

/** The creator's name opens their page in the app; their profiles and support pages are buttons there. */
function CreatorName({ c }: { c: Creator }) {
  return <><CreatorLink name={c.name} /> <ExaltedMark name={c.name} /></>
}

/** Everyone behind a list, with their support links: the makers of its main mods first, then those who take donations. */
function makersOf(data: AppData, works: Work[], preset: Preset): Creator[] {
  const mainIds = new Set(preset.entries.flatMap((e) => (e.target && 'mod' in e.target ? [e.target.mod] : [])))
  // A creator's support links may be on a mod of theirs that is not in this list: they count too.
  const creators = creatorsOf(works, mainIds).map((c) => {
    const more = creatorOfMod(data, { ...(c.works.find((w) => w.isMod) as Mod | undefined ?? ({ authors: [c.name] } as Mod)), authors: [c.name] })?.support ?? []
    return { ...c, support: [...c.support, ...more.filter((s) => !c.support.some((x) => x.url.toLowerCase() === s.url.toLowerCase()))] }
  })
  return creators.sort((a, b) => Number(b.lead) - Number(a.lead) || (a.lead ? 0 : Number(!!b.support.length) - Number(!!a.support.length)))
}

/** In a playset's header: who made its mods and how many of them take donations; a click opens "Made by" (mocks/dn1_playset.png). */
export function MakersLine({ works, preset, onOpen }: { works: Work[]; preset: Preset; onOpen(): void }) {
  const data = useData()
  const makers = useMemo(() => makersOf(data, works, preset), [data, works, preset])
  const take = makers.filter((c) => c.support.length).length
  if (!take) return null
  const names = makers.slice(0, 3).map((c) => c.name).join(', ')
  return (
    <button className="ps-makers" title={t('See who made these mods and support them')} onClick={onOpen}>
      <span className="heart">♥</span>
      <span className="who">{makers.length > 3 ? t('Made by {names} and {n} more', { names, n: makers.length - 3 }) : t('Made by {names}', { names })}</span>
      <span className="go">{tn(take, '{n} takes donations', '{n} take donations')} ›</span>
    </button>
  )
}

/** Made by: one line per creator with their mods and what those do. */
export function MadeBy({ works, preset, title }: { works: Work[]; preset: Preset; title?: string }) {
  const data = useData()
  const [all, setAll] = useState(false)
  const creators = makersOf(data, works, preset)
  if (!creators.length) return null
  const shown = all ? creators : creators.slice(0, 12)
  return (
    <section className="made-by callout">
      <h3>{title ?? t('Made by')}</h3>
      <div className="muted small">
        {tn(creators.length, '{n} creator made these mods.', '{n} creators made these mods.')}
        {preset.source.author ? ' ' + t('Put together by {name}.', { name: preset.source.author }) : ''}
      </div>
      <table className="made-by-list">
        <tbody>
          {shown.map((c) => {
            const visible = c.works.slice(0, 3)
            const what = visible.map((w) => firstSentence(w.summary)).filter(Boolean)
            const roles = [...new Set(c.helped.map((h) => h.role))]
            return (
              <tr key={c.name} className={c.lead ? 'lead' : ''}>
                <td className="who"><CreatorName c={c} />{c.lead && <span className="main">{t('main mods')}</span>}</td>
                <td>
                  <div>
                    {visible.map((w, i) => (
                      <span key={w.id}>{i ? ' · ' : ''}{w.isMod ? <a className="plain" title={w.summary} onClick={() => data.openMod(w.id)}>{shortName(w, c.works)}</a> : <span title={w.summary}>{shortName(w, c.works)}</span>}</span>
                    ))}
                    {c.works.length > 3 && <span className="muted"> {t('+{n} more', { n: c.works.length - 3 })}</span>}
                  </div>
                  {roles.map((r) => (
                    <div key={r} className={c.works.length ? 'what small' : undefined}>
                      {t('{role} for', { role: roleName(r) })} {c.helped.filter((h) => h.role === r).map((h, i) => <span key={h.work.id}>{i ? ' · ' : ''}<a className="plain" onClick={() => data.openMod(h.work.id)}>{shortName(h.work, c.helped.map((x) => x.work))}</a></span>)}
                    </div>
                  ))}
                  {what.length > 0 && <div className="what muted small">{what.join(' · ')}</div>}
                </td>
                <td className="support"><SupportButton c={c} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {creators.length > 12 && (
        <p className="small" style={{ margin: '8px 0 0' }}>
          <a onClick={() => setAll(!all)}>{all ? t('Show fewer') : t('Show all {n}', { n: creators.length })}</a>
        </p>
      )}
    </section>
  )
}

/** Creator line in a mod's detail view: name, support, and more mods by them. */
export function CreatorSection({ mod }: { mod: Mod }) {
  const data = useData()
  const c = creatorOfMod(data, mod)
  const more = mod.authors.length
    ? data.catalog.mods.filter((m) => m.id !== mod.id && m.authors.some((a) => mod.authors.includes(a)) && !['superseded', 'abandoned'].includes(m.status ?? ''))
    : []
  if (!c && !more.length) return null
  return (
    <section className="creators">
      <h3>{t('Creator')}</h3>
      {c && <p><strong><CreatorName c={c} /></strong> <SupportButton c={c} /></p>}
      {(mod.credits ?? []).map((p) => {
        const own = creatorsOf([workOfMod(mod)]).find((x) => x.name.toLowerCase() === p.name.toLowerCase())
        return <p key={`${p.name}|${p.role}`}>{roleName(p.role)}: <strong><CreatorLink name={p.name} /></strong> {own && <SupportButton c={own} />}</p>
      })}
      {more.length > 0 && (
        <p className="small">
          {t('More by {name}:', { name: mod.authors[0] })}{' '}
          {more.slice(0, 12).map((m, i) => <span key={m.id}>{i ? ', ' : ''}<a onClick={() => data.openMod(m.id)}>{m.name}</a></span>)}
          {more.length > 12 ? ' ' + t('and {n} more', { n: more.length - 12 }) : ''}
        </p>
      )}
    </section>
  )
}
