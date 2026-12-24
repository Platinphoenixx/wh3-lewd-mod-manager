import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { CommunityRecipe, RecipeKinds } from '@catalog/schema'
import type { EventPack, InstalledPack } from '@shared/api'
import type { ContributionStatus } from '@shared/community'
import { targetFor, targetKey } from '@shared/match'
import { isEmpty, ruleVoteId, type MyRule } from '@shared/modrules'
import { byRating, offered, rating, recipeVoteId, type MyRecipe, type RecipeInside } from '@shared/recipes'
import { useData, type AppData } from './data'
import { t, tn } from './i18n'
import { useNavState } from './nav'
import { mayMakeRules, ruleLine, takesLine } from './ModRules'
import { ModifiedCopies } from './Modified'
import { RecipeMaker } from './RecipeMaker'
import { Changes, size } from './Versions'

/**
 * Modding → Recipes (mocks/rc1–rc4): community fixes for broken mods. A modder turns their repaired version into a recipe, tries it in the
 * game and shares it (RecipeMaker.tsx); everyone can look into the fixes on their PC. Players only see "Community fix, submitted by …" where
 * the app offers a repair (Repair.tsx).
 */

/** What main and the relay answer. */
export const RECIPE_TEXTS = [
  'Both packs hold the same files: nothing is repaired.', 'Nothing is ticked.', 'The game of the last test still runs. Close it first.', 'Too many files changed for a recipe.', 'The recipe does not give your files back.',
  'Too much is new in it for a recipe: it holds only small changes, no models, pictures or whole mods.', 'This recipe could not be loaded. Try again when you are online.',
  'The mod is not on this PC in the version the recipe is for.', 'Choose another name: this is an installed mod.', 'Test it in the game first.',
  'Thank you – every player with this mod can use your fix in a few minutes.', 'Thank you – it changes scripts or the user interface, so a maintainer looks at it first.',
  'Taken back – it goes from the app within a few hours.'
]

/** Such an answer in the player's language; anything else (a message of the system) as it is. */
export const answered = (m: string): string => {
  const i = RECIPE_TEXTS.indexOf(m)
  return i < 0 ? m : t(RECIPE_TEXTS[i])
}

/** How a rule works for this player: like a fix, counted once per player. */
export async function rateRule(notify: AppData['notify'], id: string, worked: boolean, reason?: 'start' | 'campaign' | 'content' | 'other'): Promise<void> {
  const r = await window.api.sendVote({ setup: ruleVoteId(id), worked, reason })
  if (r.ok) try { localStorage.setItem(`ruleVote:${id}`, worked ? 'up' : 'down') } catch { /* only for this session */ }
  notify({ kind: r.ok ? 'done' : 'error', text: r.message })
}
export const ruleVoteOf = (id: string): string | null => { try { return localStorage.getItem(`ruleVote:${id}`) } catch { return null } }
export const voteOf = (id: string): 'up' | 'down' | null => { try { return localStorage.getItem(`recipeVote:${id}`) as 'up' | 'down' | null } catch { return null } }
/** How a fix works for this player: counted once per player, the last answer. */
export async function rateRecipe(notify: AppData['notify'], id: string, worked: boolean, reason?: 'start' | 'campaign' | 'content' | 'other'): Promise<void> {
  const r = await window.api.sendVote({ setup: recipeVoteId(id), worked, reason })
  if (r.ok) try { localStorage.setItem(`recipeVote:${id}`, worked ? 'up' : 'down') } catch { /* only for this session */ }
  notify({ kind: r.ok ? 'done' : 'error', text: r.message })
}

export const communityLine = (by: string): string => t('Community fix, submitted by {name}', { name: by })
export function ratingLine(r?: Pick<CommunityRecipe, 'votes'>): string {
  const v = r?.votes
  const n = (v?.up ?? 0) + (v?.down ?? 0)
  return n ? t('{up} of {n} players said it works', { up: v!.up, n }) : t('Nobody has rated it yet')
}
/** "3 tables, 1 script" – what a recipe changes. */
export function kindsLine(k: RecipeKinds): string {
  return [
    k.tables && tn(k.tables, '{n} table', '{n} tables'), k.texts && tn(k.texts, '{n} text file', '{n} text files'), k.scripts && tn(k.scripts, '{n} script', '{n} scripts'),
    k.ui && tn(k.ui, '{n} interface file', '{n} interface files'), k.other && tn(k.other, '{n} other file', '{n} other files')
  ].filter(Boolean).join(', ')
}
export const kilobytes = (n: number): string => `${Math.max(1, Math.round(n / 1024))} KB`
export const modSize = (r: Pick<RecipeInside, 'packs'>): string => size(r.packs.reduce((n, p) => n + p.size, 0))

export const modOfPack = (data: AppData, p?: InstalledPack) => {
  const target = p && targetFor(data.index, p)
  return target && 'mod' in target ? data.index.mods.get(target.mod) : undefined
}
export const titleOfPack = (data: AppData, p: InstalledPack): string => modOfPack(data, p)?.name ?? ((p.steamId && data.workshopDetails[p.steamId]?.title) || p.file)
export const installedFor = (data: AppData, modId: string): InstalledPack[] => (data.scan?.packs ?? []).filter((p) => modOfPack(data, p)?.id === modId)
/** The mod's other packs: from the same Workshop item, or packs the catalog knows as the same mod. */
export function othersOf(data: AppData, path: string): string[] {
  const all = data.scan?.packs ?? []
  const own = all.find((p) => p.path === path)
  if (!own) return []
  const key = (p: InstalledPack) => { const x = targetFor(data.index, p); return x ? targetKey(x) : '' }
  return all.filter((p) => p !== own && ((own.steamId && p.steamId === own.steamId) || (key(own) && key(p) === key(own)))).map((p) => p.path)
}

/** '' for the overview, "new", "new:<mod id>" or "copy:<path of the modder's copy>" while a recipe is made, "r:<id>" while one is looked at. */
export const useRecipePlace = () => useNavState<string>('modding.recipe', '')

export function Recipes({ place, setPlace, picked }: { place: string; setPlace(p: string): void; /** Packs opened from a folder. */ picked: EventPack[] }) {
  if (place.startsWith('new')) return <RecipeMaker key={place} modId={place.slice(4) || undefined} picked={picked} onDone={() => setPlace('')} onRule={() => setPlace('rule')} />
  if (place.startsWith('copy:')) return <RecipeMaker key={place} copy={place.slice(5)} picked={picked} onDone={() => setPlace('')} onRule={() => setPlace('rule')} />
  if (place.startsWith('r:')) return <Inside key={place} id={place.slice(2)} onBack={() => setPlace('')} />
  return <Overview open={setPlace} />
}

function Row({ name, sub, state, tone, note, children }: { name: string; sub: string; state: string; tone?: 'ok-text' | 'warn-text'; note?: string; children?: ReactNode }) {
  return (
    <div className="rc-row">
      <span><b>{name}</b><small>{sub}</small></span>
      <span className="st"><span className={tone}>{state}</span>{note && <small>{note}</small>}</span>
      <span className="act">{children}</span>
    </div>
  )
}

/** The recipes that come with the app (main/recipe.ts). */
const BUNDLED: Record<string, string> = { 'miao-alchemy': 'Platinphoenixx' }

function Overview({ open }: { open(place: string): void }) {
  const data = useData()
  const { catalog, index, scan } = data
  const [mine, setMine] = useState<MyRecipe[]>([])
  const [states, setStates] = useState<Record<string, ContributionStatus>>({})
  useEffect(() => {
    void window.api.myRecipes().then((l) => {
      setMine(l)
      void window.api.contributionStatus(l.flatMap((x) => (x.url ? [x.url] : []))).then(setStates).catch(() => {})
    })
  }, [])
  const [rules, setRules] = useState<MyRule[]>([])
  useEffect(() => void window.api.myRules().then(setRules), [])
  const inApp = catalog.rules ?? []
  const othersRules = inApp.filter((r) => !rules.some((m) => m.shared === r.id))
  const removeRule = async (r: MyRule) => {
    if (!confirm(r.shared ? t('Take this rule back? Players no longer get it, and it stays here for you.') : t('Delete this rule?'))) return
    if (!r.shared) { setRules(await window.api.dropMyRule(r.id)); return }
    const x = await window.api.withdrawRule(r.id)
    data.notify({ kind: x.ok ? 'done' : 'error', text: answered(x.message) })
    setRules(await window.api.myRules())
  }
  const shared = catalog.recipes ?? []
  // One line per fix: the packs it repairs stand together.
  const here = useMemo(() => {
    const out = new Map<string, InstalledPack[]>()
    for (const p of scan?.packs ?? []) if (p.recipe) out.set(p.recipe.id, [...(out.get(p.recipe.id) ?? []), p])
    return out
  }, [scan])
  const examples = catalog.mods.filter((m) => m.recipe && BUNDLED[m.recipe] && !here.has(m.recipe))
  const others = shared.filter((r) => offered(r) && !here.has(r.id) && !mine.some((m) => m.id === r.id)).sort(byRating)
  const replaced = useMemo(() => new Set(catalog.mods.flatMap((m) => m.relations.flatMap((r) => (r.kind === 'supersedes' && 'mod' in r.target ? [r.target.mod] : [])))), [catalog])
  const broken = catalog.mods.filter((m) => m.stopsGame && !/^Steam mod \d+/.test(m.name) && !m.repair && !m.recipe && !m.fixes?.length && !replaced.has(m.id) && !shared.some((r) => r.mod === m.id && offered(r)))
    .map((m) => ({ m, installed: installedFor(data, m.id).length > 0 }))
    .sort((a, b) => Number(b.installed) - Number(a.installed) || a.m.name.localeCompare(b.m.name))
  const by = (id?: string) => { const a = id && index.mods.get(id)?.authors; return a && a.length ? t('by {name}', { name: a.join(', ') }) : '' }
  const line = (...parts: (string | false | undefined | 0)[]) => parts.filter(Boolean).join(' · ')
  const stateOf = (m: MyRecipe): { state: string; tone?: 'ok-text' | 'warn-text'; note?: string; again?: boolean } => {
    const r = shared.find((x) => x.id === m.id)
    if (r?.ended) return { state: t('Ended: the mod was updated'), tone: 'warn-text', note: t('Check whether the new version still needs it'), again: true }
    if (r && rating(r.votes) === 'bad') return { state: t('No longer offered'), tone: 'warn-text', note: tn(r.votes!.down, '{n} player said it does not work', '{n} players said it does not work'), again: true }
    if (r) return { state: t('In the app'), tone: 'ok-text', note: line(r.uses && tn(r.uses, '{n} player uses it', '{n} players use it'), ratingLine(r)) }
    const s = m.url ? states[m.url] : undefined
    if (s && s.state !== 'waiting') return { state: t('Not offered'), tone: 'warn-text', note: s.reason }
    return m.waiting ? { state: t('Waiting for review'), note: t('It changes more than tables and texts, so somebody looks at it first') } : { state: t('On its way'), note: t('In the app within a few hours') }
  }
  return (
    <div className="mdg-packs rc">
      <h2 className="fd">{t('Fix a mod for everyone')}</h2>
      <p className="muted rc-intro">{t('Got a broken mod running again? Turn your repair into a recipe. It holds only what you changed; each player’s app puts the repair together from their own copy of the mod. When the mod gets an update, the recipe ends by itself.')}</p>
      <ModifiedCopies open={(c) => open(`copy:${c.path}`)} />
      {(rules.length > 0 || mayMakeRules(data)) && <><h3 className="fd">{t('Your rules')}</h3>
        {!rules.length ? <p className="muted">{t('A rule leaves single files or rows of a mod out when certain mods are loaded together, so that they go together after all.')} <a onClick={() => open('rule')}>{t('Make one…')}</a></p> : <div className="rc-rows">
          {rules.map((r) => {
            const s = inApp.find((x) => x.id === r.shared)
            return <Row key={r.id} name={r.when.mods.map((m) => m.name).join(' + ') || t('No mods chosen yet')} sub={line(r.what, isEmpty(r.take) ? t('nothing marked yet') : takesLine(r.take))}
              state={s ? t('In the app') : r.shared ? t('On its way') : r.tested ? t('Only for you') : t('Not finished')} tone={s ? 'ok-text' : undefined}
              note={line(s && ratingLine(s), s?.uses && tn(s.uses, '{n} player uses it', '{n} players use it'), !s && (r.use ? t('used in your playsets') : t('not used in your playsets')))}>
              {mayMakeRules(data) && <button onClick={() => open(`rule:${r.id}`)}>{t('Open')}</button>}
              <button className="link" onClick={() => void removeRule(r)}>{r.shared ? t('Take it back…') : t('Delete…')}</button>
            </Row>
          })}
        </div>}</>}
      {othersRules.length > 0 && <><h3 className="fd">{t('Rules in the app')}</h3><div className="rc-rows">
        {othersRules.map((r) => <Row key={r.id} name={r.when.mods.map((m) => m.name).join(' + ')} sub={line(r.what, takesLine(r.take))} state={ruleLine(r.by)} note={line(ratingLine(r), r.uses && tn(r.uses, '{n} player uses it', '{n} players use it'))} />)}
      </div></>}
      {mine.length > 0 && <><h3 className="fd">{t('Your recipes')}</h3><div className="rc-rows">
        {mine.map((m) => {
          const { again, ...s } = stateOf(m)
          return <Row key={m.id} name={(m.mod && index.mods.get(m.mod)?.name) || m.modName} sub={line(by(m.mod), kindsLine(m.kinds))} {...s}>
            {again && <button onClick={() => open(m.mod ? `new:${m.mod}` : 'new')}>{t('Make it again…')}</button>}
            <button onClick={() => open(`r:${m.id}`)}>{t('Open')}</button>
          </Row>
        })}
      </div></>}
      {here.size > 0 && <><h3 className="fd">{t('On your PC')}</h3><div className="rc-rows">
        {[...here].map(([id, packs]) => {
          const r = shared.find((x) => x.id === id)
          const mod = modOfPack(data, packs[0])
          return <Row key={id} name={mod?.name ?? r?.modName ?? titleOfPack(data, packs[0])} sub={line(by(mod?.id), r && kindsLine(r.kinds))}
            state={r ? communityLine(r.by) : t('Fixed by {name}', { name: BUNDLED[id] ?? '' })}
            note={line(packs.every((p) => p.repaired) ? t('In use') : t('Not in use'), r ? ratingLine(r) : t('comes with the app'))}>
            <button onClick={() => open(`r:${id}`)}>{t('Look inside')}</button>
          </Row>
        })}
      </div></>}
      {others.length > 0 && <><h3 className="fd">{t('From the community')}</h3><div className="rc-rows">
        {others.map((r) => <Row key={r.id} name={r.modName} sub={line(by(r.mod), kindsLine(r.kinds))} state={communityLine(r.by)} note={ratingLine(r)}>
          {r.mod && <button onClick={() => data.openMod(r.mod!)}>{t('See the mod')}</button>}
          <button onClick={() => open(`r:${r.id}`)}>{t('Look inside')}</button>
        </Row>)}
      </div></>}
      {broken.length > 0 && <>
        <h3 className="fd">{t('These stop the game and nobody has fixed them yet')}</h3>
        <div className="mdg-rows rc-open">{broken.map(({ m, installed }) => (
          <button key={m.id} onClick={() => open(`new:${m.id}`)}><span><b>{m.name}</b><small>{line(by(m.id), installed && t('installed'))}</small></span><em>{t('Fix it')} ›</em></button>
        ))}</div>
      </>}
      {examples.length > 0 && <><h3 className="fd">{t('An example to look into')}</h3><div className="rc-rows">
        {examples.map((m) => <Row key={m.id} name={m.name} sub={by(m.id)} state={t('Fixed by {name}', { name: BUNDLED[m.recipe!] })} note={t('comes with the app')}><button onClick={() => open(`r:${m.recipe}`)}>{t('Look inside')}</button></Row>)}
      </div></>}
    </div>
  )
}

/** What a recipe changes: tables with their format, what has a name in the game, scripts line by line. */
export function WhatChanges({ r }: { r: RecipeInside }) {
  const [all, setAll] = useState(false)
  const [shown, setShown] = useState<string | null>(null)
  const isNew = new Set(r.files.filter((f) => f.isNew).map((f) => f.path))
  const tables: RecipeInside['tables'] = r.tables.length ? r.tables : r.files.filter((f) => f.kind === 'tables').map((f) => ({ table: f.path.split('/')[1].replace(/_tables$/, ''), file: f.path.split('/')[2], ...(f.isNew ? { isNew: true } : {}) }))
  const rest = r.files.filter((f) => (f.kind === 'texts' && !r.diff) || f.kind === 'other' || ((f.kind === 'scripts' || f.kind === 'ui') && !r.here))
  const count = (list: { isNew?: boolean }[]) => {
    const fresh = list.filter((x) => x.isNew).length
    return [list.length > fresh && t('{n} changed', { n: list.length - fresh }), fresh > 0 && t('{n} new', { n: fresh })].filter(Boolean).join(', ')
  }
  const list = all || tables.length <= 8 ? tables : tables.slice(0, 6)
  const row = (key: string, added: boolean | undefined, body: ReactNode) => <div key={key} className={`ln ${added ? 'added' : 'changed'}`}><i>{added ? '+' : '~'}</i><div>{body}</div></div>
  const lines = (kind: 'scripts' | 'ui', title: string) => {
    const own = r.here ? r.scripts.filter((s) => r.files.some((f) => f.path === s.path && f.kind === kind)) : []
    return own.length > 0 && (
      <section className="df"><h3>{title} <small>{count(own.map((s) => ({ isNew: isNew.has(s.path) })))}</small></h3>
        {own.map((s) => row(s.path, isNew.has(s.path), <>
          <span title={s.path}>{s.path.split('/').pop()}</span> <a onClick={() => setShown(shown === s.path ? null : s.path)}>{shown === s.path ? t('hide the lines') : tn(s.hunks.length, 'show {n} place', 'show {n} places')}</a>
          {shown === s.path && <pre className="rc-lines">{s.hunks.slice(0, 120).map((h, i) => (
            <span key={i}><small>{t('line {n}', { n: h.at })}</small>{h.removed.slice(0, 60).map((l, k) => <del key={`d${k}`}>{l || ' '}</del>)}{h.added.slice(0, 60).map((l, k) => <ins key={`i${k}`}>{l || ' '}</ins>)}</span>
          ))}</pre>}
        </>))}
      </section>
    )
  }
  const none = { added: [], removed: [], changed: [] }
  return (
    <>
      {tables.length > 0 && (
        <section className="df"><h3>{t('Tables')} <small>{count(tables)}</small></h3>
          {list.map((x) => row(`${x.table}/${x.file}`, x.isNew, <>{x.table} <small>{[x.file, x.from !== undefined && t('format {from} → {to}', { from: x.from, to: x.to! }), x.rows !== undefined && tn(x.rows, '{n} row', '{n} rows')].filter(Boolean).join(' · ')}</small></>))}
          {list.length < tables.length && row('more', false, <a onClick={() => setAll(true)}>{t('{n} more', { n: tables.length - list.length })}</a>)}
        </section>
      )}
      {r.diff && <Changes d={{ ...r.diff, tables: [], scripts: none, other: none }} />}
      {lines('scripts', t('Scripts'))}
      {lines('ui', t('User interface'))}
      {rest.length > 0 && <section className="df"><h3>{t('Files')} <small>{count(rest)}</small></h3>{rest.slice(0, 80).map((f) => row(f.path, f.isNew, f.path))}</section>}
    </>
  )
}

/** What a recipe that waits for review changes (ReviewView). */
export function RecipeDetails({ id }: { id: string }) {
  const [r, setR] = useState<RecipeInside | { error: string } | null>(null)
  useEffect(() => { setR(null); void window.api.recipeInside(id).then(setR) }, [id])
  if (!r) return <p className="muted">{t('Loading…')}</p>
  if ('error' in r) return <p className="warn-text">{answered(r.error)}</p>
  return <div className="mdg-vs rc-review"><div className="m">
    {!r.here && <p className="warn-text">{t('Install {pack} in the version it is for to see the rows and lines it changes.', { pack: r.packs.map((p) => `${p.file} (${size(p.size)})`).join(', ') })}</p>}
    <WhatChanges r={r} />
  </div></div>
}

function Inside({ id, onBack }: { id: string; onBack(): void }) {
  const data = useData()
  const [r, setR] = useState<RecipeInside | null>(null)
  const [error, setError] = useState('')
  const [vote, setVote] = useState(() => voteOf(id))
  const [mine, setMine] = useState<MyRecipe | undefined>()
  useEffect(() => {
    void window.api.recipeInside(id).then((x) => ('error' in x ? setError(x.error) : setR(x)))
    void window.api.myRecipes().then((l) => setMine(l.find((m) => m.id === id)))
  }, [id, data.scan])
  const info = data.catalog.recipes?.find((x) => x.id === id)
  const packs = (data.scan?.packs ?? []).filter((p) => r?.packs.some((x) => x.file.toLowerCase() === p.file.toLowerCase() && x.size === p.size))
  const inUse = packs.length > 0 && packs.every((p) => p.repaired && p.recipe?.id === id)
  const modId = info?.mod ?? mine?.mod
  const mod = (modId && data.index.mods.get(modId)) || modOfPack(data, packs[0]) || data.catalog.mods.find((m) => m.recipe === id)
  const name = mod?.name ?? info?.modName ?? mine?.modName ?? (packs[0] ? titleOfPack(data, packs[0]) : id)
  const use = async (on: boolean) => {
    await window.api.repairPacks(packs.map((p) => p.path), on, id)
    data.rescan()
  }
  const rate = (worked: boolean) => void rateRecipe(data.notify, id, worked).then(() => setVote(voteOf(id)))
  const withdraw = async () => {
    const x = await window.api.withdrawRecipe(id)
    data.notify({ kind: x.ok ? 'done' : 'error', text: answered(x.message) })
    if (x.ok) onBack()
  }
  const takeOut = () => window.api.reviewReject(info!.issue!, 'Taken out of the app').then(
    () => { data.notify({ kind: 'done', text: t('Taken out. It is gone from the app in a few hours.') }); onBack() }, (e) => data.notify({ kind: 'error', text: String((e as Error).message) }))
  const save = async () => {
    const x = await window.api.saveRepaired(id, `${name.replace(/[^\p{L}\p{N} _-]/gu, '').trim()} repaired.pack`)
    if (x) data.notify({ kind: x.error ? 'error' : 'done', text: x.error ? answered(x.error) : t('Saved: {path}', { path: x.path! }) })
  }
  const authors = mod?.authors?.join(', ')
  return (
    <div className="mdg-vs two rc">
      <div className="m">
        <a className="rc-back" onClick={onBack}>← {t('Recipes')}</a>
        <h2 className="fd">{name}</h2>
        <p className="muted rc-by">{[authors && t('Mod by {name}', { name: authors }), info ? communityLine(info.by) : BUNDLED[id] && t('Fixed by {name}', { name: BUNDLED[id] })].filter(Boolean).join(' · ')}</p>
        {error && <p className="warn-text">{answered(error)}</p>}
        {!r && !error && <p className="muted">{t('Loading…')}</p>}
        {r && !r.here && <p className="muted hint">{t('The mod is not on this PC in the version this fix is for, so only the files are listed.')}</p>}
        {r && <WhatChanges r={r} />}
      </div>
      <aside className="r">
        {r && <>
          <h3>{t('The recipe')}</h3>
          <p className="rc-size"><b>{kilobytes(r.size)}</b> {t('for a mod of {size}. Put together on your PC from your own copy.', { size: modSize(r) })}</p>
          {(info?.what ?? mine?.what) && <><h3>{t('What it fixes')}</h3><p>{info?.what ?? mine?.what}</p></>}
          <h3>{t('On your PC')}</h3>
          <ul className="ck">
            {r.here ? <li>{t('Fits your version of the mod')}</li> : <li className="p">{mod && installedFor(data, mod.id).length ? t('Not for your version of the mod') : t('The mod is not installed')}</li>}
            {inUse && <li>{t('In use: loaded with the mod at every start')}</li>}
            {r.game && <li>{t('Tested with game {version}', { version: r.game })}</li>}
            {info && <li className="p">{[ratingLine(info), info.uses && tn(info.uses, '{n} player uses it', '{n} players use it')].filter(Boolean).join(' · ')}</li>}
          </ul>
          {r.here && (inUse ? <div className="row"><button onClick={() => void use(false)}>{t('Stop using it')}</button></div>
            : (BUNDLED[id] || (info && offered(info))) && <div className="row"><button className="primary" onClick={() => void use(true)}>{t('Use this fix')}</button></div>)}
        </>}
        {info && inUse && <>
          <h3>{t('Does it work for you?')}</h3>
          <div className="row rc-rate"><button className={vote === 'up' ? 'on' : ''} onClick={() => rate(true)}>▲ {t('It works')}</button><button className={vote === 'down' ? 'on' : ''} onClick={() => rate(false)}>▼ {t('It doesn’t')}</button></div>
          <p className="foot">{t('Counted once per player; you can change it any time. The best rated fix is offered first.')}</p>
        </>}
        {r?.here && <><h3>{t('For modders')}</h3><div className="row"><button onClick={() => void save()}>{t('Save the repaired files as a pack…')}</button></div><p className="foot">{t('To look at them in RPFM or to build on them.')}</p></>}
        {mine && <><h3>{t('Your fix')}</h3><div className="row"><button onClick={() => void withdraw()}>{t('Take it back')}</button></div><p className="foot">{t('No longer offered to anyone.')}</p></>}
        {!mine && data.maintainer && info?.issue && <><h3>{t('Maintainer')}</h3><div className="row"><button onClick={() => void takeOut()}>{t('Take this fix out')}</button></div></>}
      </aside>
    </div>
  )
}
