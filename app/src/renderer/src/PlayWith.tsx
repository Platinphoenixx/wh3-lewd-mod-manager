import { useMemo, useState } from 'react'
import { CreatorLink } from './Author'
import type { CommunityFix, Mod } from '@catalog/schema'
import { playWith, playWithLine, searchMods, type PlayWithOption, type SubjectFacts } from '@shared/playwith'
import type { Subject, TierId } from '@shared/setups'
import { useData } from './data'
import { ModCover } from './ModCover'
import { SupportButton, creatorOfMod } from './Creators'
import { goneText, goneWhy } from '@shared/gone'
import { t, tn } from './i18n'
import { communityLine } from './Recipes'
import { CommunityFixNote } from './Repair'

/** A mod the player starts from; with a community fix (its id) when the mod does not work as published. */
export interface Pin {
  mod: string
  fix?: string
}

/** A character or theme card (Play home, "Play with" page). */
export function SubjectCard({ s, extra, dim, rec, onClick }: { s: Subject; extra?: React.ReactNode; dim?: boolean; rec?: string; onClick?(): void }) {
  const data = useData()
  return (
    <div className={`play-card${dim ? ' dim' : ''}${rec ? ' best' : ''}`} onClick={dim ? undefined : onClick}>
      <div className="ph"><ModCover mods={s.coverMods.map((id) => data.index.mods.get(id))} placeholder={s.name} /></div>
      <div className="body">
        {rec && <div className="rec">{rec}</div>}
        <div className="name">{s.name}</div>
        {s.kind === 'theme' && <div className="small muted">{s.characters.slice(0, 4).join(', ')}{s.characters.length > 4 ? ' …' : ''}</div>}
        {s.alsoAs && <div className="small muted">{t('Also as {names}', { names: s.alsoAs.join(', ') })}</div>}
        {s.vanilla ? (
          <>
            <div className="small muted">{t("{factions} · the game's own campaign", { factions: s.factions?.join(', ') ?? '' })}</div>
            <div className="small muted">{dlcLine(s.presets.find((p) => p.origin === 'vanilla')?.dlc)}</div>
          </>
        ) : (
          <div className="small muted">
            {tn(s.presets.length, '{n} ready-made playset', '{n} ready-made playsets')}
            {s.presets.some((p) => p.launchTest?.result === 'main menu') ? ' · ' + t('launch-tested') : ''}
          </div>
        )}
        {extra}
      </div>
    </div>
  )
}

/** What a lord in the game's own campaign needs: "DLC: The Twisted & The Twilight", "Base game", "Free lord". */
export function dlcLine(dlc?: string): string {
  if (!dlc) return ''
  if (/^base game/i.test(dlc)) return t('Base game')
  if (/^free/i.test(dlc)) return t('Free lord')
  return t('DLC: {name}', { name: dlc })
}

/** "Play with a mod…": a search over the catalog by name or link; each result says what the player gets with it. */
export function ModSearch({ facts, onFocus, onPick, compact, onQuery }: {
  facts: SubjectFacts[] | null; onFocus(): void; onPick(id: string): void
  /** The search field on top of the Campaigns list: it also filters the list (onQuery); mods show below it. */
  compact?: boolean; onQuery?(q: string): void
}) {
  const data = useData()
  const [q, setQ] = useState('')
  const results = useMemo(() => searchMods(data.catalog, q), [data.catalog, q])
  const count = data.catalog.mods.filter((m) => m.kind !== 'collection' && m.kind !== 'translation').length
  return (
    <div className={`play-with${compact ? ' compact' : ''}`}>
      <div className="play-with-bar">
        {!compact && <span className="label">{t('Play with a mod…')}</span>}
        <input
          value={q} onFocus={onFocus} onChange={(e) => { setQ(e.target.value); onQuery?.(e.target.value); if (!facts) onFocus() }}
          onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) onPick(results[0].id); if (e.key === 'Escape') { setQ(''); onQuery?.('') } }}
          placeholder={compact ? t('Lord, theme or mod…') : t('Name of a mod, or paste its Steam / LoversLab / Nexus link')}
        />
        {!compact && <span className="small muted">{t('{n} mods', { n: count })}</span>}
      </div>
      {q.trim() && (
        <div className="play-with-results">
          {results.map((m) => {
            const line = facts ? playWithLine(playWith(data.catalog, data.index, facts, m)) : null
            return (
              <div key={m.id} className="res" onClick={() => onPick(m.id)}>
                <div className="ph"><ModCover mods={[m]} placeholder={m.name} /></div>
                <div className="txt">
                  <div className="n">{m.name}</div>
                  <div className={`w ${line?.tone ?? ''}`}>{line?.text ?? t('Looking for setups…')}</div>
                </div>
              </div>
            )
          })}
          {!results.length && <div className="res muted">{t('No mod of that name in the catalog.')} <a onClick={() => data.contribute({ type: 'new-mod', prefill: { name: q.trim() } })}>{t('Suggest it')}</a></div>}
        </div>
      )}
    </div>
  )
}

const FROM: Record<TierId, string> = {
  essentials: 'every size from Essentials', full: 'Full campaign and larger', extended: 'Extended and Everything', everything: 'Everything',
  community: 'the community favourite', official: 'the official list'
}

/** Where a mod stands: the setups it is in or fits, or why it is not offered (with fixes players shared). */
export function PlayWithPage({ modId, facts, onBack, onStart, onOpen }: {
  modId: string; facts: SubjectFacts[]; onBack(): void; onStart(subjectKey: string, pin?: Pin): void; onOpen(modId: string): void
}) {
  const data = useData()
  const mod = data.index.mods.get(modId)!
  const pw = useMemo(() => playWith(data.catalog, data.index, facts, mod), [data.catalog, data.index, facts, mod])
  const usable = pw.options.filter((o) => !o.conflicts.length)
  const subjectsBy = (how: PlayWithOption['how']) => new Set(usable.filter((o) => o.how === how).map((o) => o.subject.key)).size
  const role = usable.find((o) => o.role)?.role
  const best = usable[0]
  const creator = creatorOfMod(data, mod)

  const answer = pw.blocked === 'stops-game' ? null
    : pw.blocked === 'outdated' || pw.blocked === 'gone' ? null
    : subjectsBy('in') ? tn(subjectsBy('in'), 'In the setups of {n} character. Who do you want to play?', 'In the setups of {n} characters. Who do you want to play?')
    : subjectsBy('fits') ? (role ? t('No setup has it yet, but it fits as {role}. Which setup do you want it in?', { role })
      : tn(subjectsBy('fits'), 'No setup has it yet, but it fits {n} setup. Which one do you want it in?', 'No setup has it yet, but it fits {n} setups. Which one do you want it in?'))
    : usable.length ? t('No setup has it yet. Which setup do you want it in?')
    : t('It works with none of the setups.')
  const where = (o: PlayWithOption) => {
    if (o.conflicts.length) return <div className="where no">{t('Does not work with {names}', { names: o.conflicts.slice(0, 2).join(', ') + (o.conflicts.length > 2 ? ' …' : '') })}</div>
    if (pw.blocked) return <div className="where no">{t('Without it')}</div>
    if (o.how === 'in') return <div className="where">✓ {t('In {sizes}', { sizes: t(FROM[o.from!]) })}</div>
    if (o.avoid !== undefined) return <div className="where no">{t('This setup avoids it: {why}', { why: o.avoid })}</div>
    const who = o.who
    if (o.how === 'fits') return <div className="where add">{o.role ? (o.own ? t('{role}, playing {who}', { role: o.role, who: who ?? '' }) : t('{role}, when you meet {who}', { role: o.role, who: who ?? '' })) : t('Offered as an add-on')}</div>
    return <div className="where add">{t('Added to the full campaign with what it needs')}</div>
  }

  return (
    <div className="content play">
      <div className="play-crumbs"><a onClick={onBack}>{t('Start')}</a> › {t('Play with {mod}', { mod: mod.name })}</div>
      <div className="play-hero">
        <div className="ph"><ModCover mods={[mod]} placeholder={mod.name} /></div>
        <div>
          <div className="play-head">
            <h2>{mod.name}</h2>
            <a className="play-advanced" onClick={() => data.openMod(mod.id)}>{t('Details')}</a>
          </div>
          {creator && <div className="play-by">{t('by')} <CreatorLink name={creator.name} /> <SupportButton c={creator} /></div>}
          <p className="play-lead">{mod.summary}</p>
          {!pw.blocked && mod.stopsGame && mod.repair && <RepairBox mod={mod} tested />}
          {answer && <div className={`play-answer${usable.length ? ' ok' : ' warn'}`}>{answer}</div>}
          {!pw.blocked && pw.options.some((o) => o.how === 'add' && !o.conflicts.length) && !subjectsBy('in') && (
            <div className="small muted">{t("It loads above the setup's mods of the same kind, so it shows in the game.")}</div>
          )}
          {pw.blocked === 'gone' && pw.gone && (
            <div className="play-answer warn">
              {pw.gone[0] === mod ? t('Nobody can get this mod any more: {why}.', { why: goneWhy(mod) }) : goneText(pw.gone)}
            </div>
          )}
          {pw.blocked === 'outdated' && (
            <>
              <div className="play-answer warn">{pw.successor ? t('This mod is outdated. {mod} replaces it.', { mod: pw.successor.name }) : t('This mod is outdated.')}</div>
              {pw.successor && <div className="play-foot"><button className="primary" onClick={() => onOpen(pw.successor!.id)}>{t('Play with {mod} instead', { mod: pw.successor.name })} →</button></div>}
            </>
          )}
          {pw.blocked === 'stops-game' && pw.blockedBy && pw.blockedBy !== mod && (
            <>
              <div className="play-answer warn">{t('It needs {mod}, which stops the game since the last big game update.', { mod: pw.blockedBy.name })}</div>
              <div className="play-foot"><button onClick={() => onOpen(pw.blockedBy!.id)}>{t('About {mod}', { mod: pw.blockedBy.name })} →</button></div>
            </>
          )}
          {pw.blocked === 'stops-game' && pw.blockedBy === mod && <Blocked mod={mod} onUseFix={(fix) => best && onStart(best.subject.key, { mod: mod.id, fix: fix.id })} withFixFor={best?.subject.name} />}
        </div>
      </div>
      {(pw.blocked === 'stops-game' || pw.blocked === 'gone') && usable.length > 0 && <h3 className="play-section">{t('{who} without it', { who: pw.characters.join(', ') || t('The setups') })}</h3>}
      <div className="play-grid">
        {pw.options.map((o) => (
          <SubjectCard
            key={o.subject.key} s={o.subject} extra={where(o)} dim={!!o.conflicts.length}
            rec={o === best && o.own && !pw.blocked ? t('Recommended') : undefined}
            onClick={() => onStart(o.subject.key, pw.blocked ? undefined : { mod: mod.id })}
          />
        ))}
      </div>
    </div>
  )
}

/**
 * A mod from before game 9.0 whose old table the app can write again (mocks/r1_mod_page.png): the launch test says it helps
 * (`tested`), or the player's own copy has that table and nothing else the app knows to stop the game.
 */
function RepairBox({ mod, tested }: { mod: Mod; tested?: boolean }) {
  const data = useData()
  const names = new Set(mod.packs.map((p) => p.file.toLowerCase()))
  const here = (data.scan?.packs ?? []).filter((p) => p.old && names.has(p.file.toLowerCase()) && (p.source === 'data' || mod.packs.some((x) => x.steamId === p.steamId)))
  const open = here.filter((p) => !p.repaired && p.old === 'repairable')
  const done = here.length > 0 && here.every((p) => p.repaired)
  if (!tested && !open.length && !done) return null
  if (here.some((p) => p.old === 'broken')) return null
  return (
    <>
      {tested && !done && <div className="play-answer warn">{t('The game does not start with it since 9.0. The app can repair it.')}</div>}
      <div className={`play-fix repair${done ? ' found' : ''}`}>
        {done ? <><b>{here.find((p) => p.recipe?.by) ? `${t('Repaired')} · ${communityLine(here.find((p) => p.recipe?.by)!.recipe!.by!)}` : t('Repaired for 9.0')}</b> {t('The repair goes away by itself once its author updates the mod.')}</> : (
          <>
            <b>{t('Repair for 9.0')}</b>
            <span>{open.length
              ? open.some((p) => p.recipe?.by) ? '' : open.some((p) => p.recipe) ? t('The app has a tested repair for it and puts it together from your own copy.')
                : `${t('One of its data tables has the old format. The app can write it again from your own copy.')}${tested ? '' : ` ${t('Not tried with this mod yet.')}`}`
              : t('One of its data tables has the old format. Once it is installed, ▶ Play repairs it from your own copy.')}</span>
            {open.find((p) => p.recipe?.by) && <CommunityFixNote id={open.find((p) => p.recipe?.by)!.recipe!.id} by={open.find((p) => p.recipe?.by)!.recipe!.by!} />}
            {open.length > 0 && <button className="primary" onClick={() => void window.api.repairPacks(open.map((p) => p.path), true).then(() => data.rescan())}>{t('Repair it')}</button>}
          </>
        )}
      </div>
    </>
  )
}

/** The game does not start with the mod as published: why, the fixes players shared, and a way to share one. */
function Blocked({ mod, onUseFix, withFixFor }: { mod: Mod; onUseFix(f: CommunityFix): void; withFixFor?: string }) {
  const data = useData()
  const fixes = mod.fixes ?? []
  return (
    <>
      <div className="play-answer warn">{fixes.length ? t('The published version does not start since the last big game update. Players found a fix.') : t('The game does not start with it since the last big game update.')}</div>
      <p className="small muted">{mod.stopsGame}</p>
      <RepairBox mod={mod} />
      {fixes.map((f) => (
        <div key={f.id} className="play-fix found">
          <b>{t('Fix from the community')}</b> · {t('shared {date}', { date: f.date })}{f.far ? ` · ${f.far.toLowerCase()}` : ''}{f.game ? ' · ' + t('game {v}', { v: f.game }) : ''} · {t('checked by a maintainer')}
          <div className="links">{f.links.map((u) => <a key={u} onClick={() => window.api.openExternal(u)}>{u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 90)}</a>)}</div>
          <div>{f.steps}</div>
          {f.votes && <div className="small muted">{t('▲ {up} players say it worked · ▼ {down}', { up: f.votes.up, down: f.votes.down })}</div>}
          {withFixFor && <div className="play-foot"><button className="primary" onClick={() => onUseFix(f)}>{t('Play {name} with this fix', { name: withFixFor })} →</button></div>}
        </div>
      ))}
      <div className="play-fix">
        <b>{t('Got it working?')}</b> {t('Share the link to your fix or patched version. Once a maintainer checks it, everyone sees it here.')}
        <button onClick={() => data.contribute({ type: 'fix', modId: mod.id })}>{fixes.length ? t('Share another fix…') : t('Share a fix…')}</button>
      </div>
    </>
  )
}
