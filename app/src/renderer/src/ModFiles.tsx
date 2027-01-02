import { useMemo, useState, type ReactNode } from 'react'
import type { Mod, PackRef } from '@catalog/schema'
import { cleanFiles, fileChoices, fileClash, fileElsewhere, fileNeeds, startPick, type FileChoice, type FilePick } from '@shared/modfiles'
import type { Story } from '@shared/story'
import { useData } from './data'
import { useEscape } from './escape'
import { t, tn } from './i18n'

/**
 * Which files of a mod the player wants (shared/modfiles.ts, mocks/ve1–ve3): asked when they add a mod that comes in versions, and
 * changed later in the load order's side column.
 */

const labelOf = (p: PackRef) => p.label ?? p.note ?? p.file
/** "Total Warmaidens III (Resource Pack and Total Conversion)" → "Total Warmaidens III". */
export const shortName = (mod: Mod) => mod.name.replace(/\s*\([^()]*\)\s*$/, '').replace(/\.$/, '') || mod.name
const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase()

interface Place {
  /** The playset's loaded mods and whom it plays: what a file would break there. */
  keys: string[]
  characters: string[]
  /** The mod's files on this PC. */
  installed: string[]
}

/** Says why a file does not go here, what it brings along and what is known about it. */
function useFacts(mod: Mod, { keys, characters, installed }: Place) {
  const data = useData()
  const some = (names: string[]) => (names.length > 2 ? t('{names} and {n} more', { names: names.slice(0, 2).join(', '), n: names.length - 2 }) : names.join(', '))
  return {
    here: (p: PackRef) => installed.some((f) => same(f, p.file)),
    clash: (p: PackRef): string => {
      const c = fileClash(data.index, mod, p.file, keys, characters)
      const other = fileElsewhere(data.index, mod, p.file, keys)
      if (!c && other) return t('{mod} brings it already.', { mod: other })
      return !c ? '' : c.mods.length ? t('Not with {mods} in this playset.', { mods: some(c.mods) }) : t('Not when you play {character}.', { character: c.character! })
    },
    brings: (p: PackRef): string => {
      const needs = fileNeeds(data.index, mod, p.file, keys)
      return needs.length ? t('Brings {mods} along.', { mods: some(needs) }) : ''
    }
  }
}

/** The pick with one file switched: what it excludes goes, and what only works with a file that went. */
function toggled(mod: Mod, pick: FilePick, file: string, on: boolean): FilePick {
  const rest = pick.files.filter((f) => !same(f, file))
  return { ...pick, files: cleanFiles(mod, on ? [...rest, file] : rest, pick.variants) }
}
function versioned(mod: Mod, pick: FilePick, g: FileChoice, file: string): FilePick {
  if (g.required) { const variants = { ...pick.variants, [g.group]: file }; return { variants, files: cleanFiles(mod, pick.files, variants) } }
  const rest = pick.files.filter((f) => !g.options.some((p) => same(f, p.file)))
  return { ...pick, files: cleanFiles(mod, file ? [...rest, file] : rest, pick.variants) }
}
const chosenOf = (pick: FilePick, g: FileChoice) => g.options.find((p) => (g.required ? same(pick.variants[g.group], p.file) : pick.files.some((f) => same(f, p.file))))?.file ?? ''
/** Files it could go with are all left out: a patch for a version that is not picked. */
const alone = (mod: Mod, pick: FilePick, p: PackRef) => !!p.onlyWith && !cleanFiles(mod, [...pick.files, p.file], pick.variants).some((f) => same(f, p.file))

export function FilesDialog({ mod, action, playset, onPick, onClose, ...place }: Place & {
  mod: Mod; action: string; onPick(pick: FilePick): void; onClose(): void
  /** It goes into a playset (not only downloaded). */
  playset?: boolean
}) {
  useEscape(onClose)
  const facts = useFacts(mod, place)
  const { groups, extras } = useMemo(() => fileChoices(mod), [mod])
  const [pick, setPick] = useState<FilePick>(() => {
    // What would break the playset is not picked for the player.
    const start = startPick(mod, place.installed, place.characters)
    return { ...start, files: start.files.filter((f) => { const p = mod.packs.find((x) => same(f, x.file)); return !p || !facts.clash(p) }) }
  })
  const loose = mod.packs.every((p) => p.optional)
  const detail = (p: PackRef): ReactNode => {
    const clash = facts.clash(p)
    return <>
      {p.about && <p>{p.about}</p>}
      {clash ? <p className="warn-text">{clash}</p> : p.warn && <p className="warn-text">{p.warn}</p>}
      {!clash && facts.brings(p) && <p>{facts.brings(p)}</p>}
    </>
  }
  const card = (g: FileChoice, file: string, name: string, more: ReactNode, off: boolean, here: boolean) => {
    const on = chosenOf(pick, g) === file
    return (
      <button key={file || 'none'} type="button" role="radio" aria-checked={on} disabled={off} className={`file-card${on ? ' on' : ''}`} onClick={() => setPick(versioned(mod, pick, g, file))}>
        <i /><span className="tx"><b>{name}</b>{more}</span>{here && <small>{t('installed')}</small>}
      </button>
    )
  }
  return (
    <div className="modal-backdrop" onClick={(e) => { e.stopPropagation(); onClose() }}>
      <div className="modal files-dialog" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{shortName(mod)}</h2>
        <p className="lead">{groups.length ? t('Choose your variant') : t('Choose your files')}</p>
        {groups.map((g) => {
          // Versions with something to say are cards, a row of colours or outfits is a row of buttons.
          const cards = !!g.noneAbout || g.options.some((p) => p.about || p.warn || facts.clash(p) || facts.brings(p))
          const heading = <h3>{g.label || t('Version')}</h3>
          const none = g.none ?? t('None')
          if (cards) return (
            <div key={g.group} role="radiogroup" className="file-cards">
              {heading}
              {!g.required && card(g, '', none, g.noneAbout && <p>{g.noneAbout}</p>, false, false)}
              {g.options.map((p) => card(g, p.file, labelOf(p), detail(p), !!facts.clash(p), facts.here(p)))}
            </div>
          )
          return (
            <div key={g.group} className="file-row">
              {heading}
              <div role="radiogroup">
                {[...(g.required ? [] : [{ file: '', label: none }]), ...g.options.map((p) => ({ file: p.file, label: labelOf(p) }))].map((x) => (
                  <button key={x.file || 'none'} type="button" role="radio" aria-checked={chosenOf(pick, g) === x.file} className={`btn${chosenOf(pick, g) === x.file ? ' on' : ''}`} onClick={() => setPick(versioned(mod, pick, g, x.file))}>{x.label}</button>
                ))}
              </div>
            </div>
          )
        })}
        {extras.length > 0 && (
          <div className="file-extras">
            {groups.length > 0 && <h3>{t('Extras')}</h3>}
            {extras.map((p) => {
              const clash = facts.clash(p)
              const off = !!clash || alone(mod, pick, p)
              const words = [p.about, clash ? '' : facts.brings(p)].filter(Boolean).join(' · ')
              return (
                <label key={p.file} className={off ? 'off' : ''}>
                  <input type="checkbox" disabled={off} checked={pick.files.some((f) => same(f, p.file))} onChange={(e) => setPick(toggled(mod, pick, p.file, e.target.checked))} />
                  <span>{labelOf(p)}{words && <small> · {words}</small>}{(clash || p.warn) && <em className="warn-text">{clash || p.warn}</em>}</span>
                  {facts.here(p) && <small>{t('installed')}</small>}
                </label>
              )
            })}
          </div>
        )}
        <div className="files-foot">
          <button className="primary big" disabled={loose && !pick.files.length} onClick={() => onPick(pick)}>{action}</button>
          {playset && <span className="small muted">{t('You can change this later in the load order.')}</span>}
        </div>
      </div>
    </div>
  )
}

/** The same column for a mod that is only here because others need some of its files: all of it, or just those (`Profile.filesOnly`). */
export function SideWhole({ only, by, whole, character, ask, onPick, onAsk }: {
  only: boolean
  /** Who needs only some files of it, and which loaded mods need it all (then there is nothing to choose). */
  by: string[]; whole: string[]
  /** The playset plays someone all of it is for. */
  character?: string
  /** Nobody said whom the playset plays, and it could be one of those: that comes first. */
  ask: boolean
  onPick(only: boolean): void
  onAsk(): void
}) {
  const some = (names: string[]) => (names.length > 2 ? t('{names} and {n} more', { names: names.slice(0, 2).join(', '), n: names.length - 2 }) : names.join(', '))
  return (
    <div className="side-files">
      <div className="kicker">{t('What loads')}</div>
      <select value={only ? 'only' : ''} disabled={!!whole.length || ask} aria-label={t('What loads')} onChange={(e) => onPick(!!e.target.value)}>
        <option value="">{t('The whole mod')}</option>
        <option value="only">{t('Only what {mod} needs', { mod: some(by) })}</option>
      </select>
      {whole.length ? <p className="small muted">{t('Needed by {name}', { name: some(whole) })}</p>
        : ask ? <p className="small"><a onClick={onAsk}>{t('Say whom you play first')}</a></p>
        : only && character ? <p className="small warn-text">{t('Not when you play {character}.', { character })}</p>
          : <p className="small muted">{t('Change it only for a new campaign.')}</p>}
    </div>
  )
}

/** Whose the campaign and its patch are: "ATB by Kerberos", "by MrDustV". */
export const StoryBy = ({ story }: { story: Story }) => (
  <div className="story-by">
    <span>{t('Campaign')}</span><b>{t('{mod} by {name}', { mod: story.mod.story!.short, name: story.of.authors[0] ?? '' })}</b>
    <span>{t('Patch for {character}', { character: story.plays })}</span><b>{t('by {name}', { name: story.mod.authors[0] ?? '' })}</b>
  </div>
)

/** At the mod whose files the list has: another character's story with it, or not (shared/story.ts). `patch`: only its patch is in the list. */
export function SideStory({ story, now, onPick }: { story: Story; now: 'with' | 'without' | 'patch'; onPick(on: boolean): void }) {
  const title = t("{name}'s story", { name: story.character })
  return (
    <div className="side-files">
      <div className="kicker">{title}</div>
      <select value={now} aria-label={title} onChange={(e) => e.target.value !== 'patch' && onPick(e.target.value === 'with')}>
        <option value="without">{t('Without it')}</option>
        {now === 'patch' && <option value="patch">{t('Only its patch, without the campaign')}</option>}
        <option value="with">{t('With it, played as {character}', { character: story.plays })}</option>
      </select>
      <StoryBy story={story} />
      {story.mod.story!.warn && <p className="small muted">{story.mod.story!.warn}</p>}
      <p className="small muted">{t('Change it only for a new campaign.')}</p>
    </div>
  )
}

/** The load order's side column: the version and the extras of the selected mod, what loads now and what can be fetched. */
export function SideFiles({ mod, pick, loaded, fixed, held, onPick, ...place }: Place & {
  mod: Mod; pick: FilePick; loaded: string[]
  /** Files another mod needs exactly, and which: nothing else can be picked in their place. */
  held?: { files: string[]; by: string }
  /** The list it comes from names its main files: only the optional ones are the player's to change. */
  fixed?: boolean
  /** `get`: a file that is not on this PC was picked, so it has to be fetched. */
  onPick(pick: FilePick, get: boolean): void
}) {
  const facts = useFacts(mod, place)
  const { groups, extras } = fileChoices(mod, [...loaded, ...pick.files])
  const shown = groups.filter((g) => !g.required || !fixed)
  if (!shown.length && !extras.length) return null
  const lacks = (file: string) => { const p = mod.packs.find((x) => same(file, x.file)); return !!p && !facts.here(p) }
  const set = (next: FilePick, file: string) => onPick(next, !!file && lacks(file))
  return (
    <div className="side-files">
      {shown.map((g) => {
        const now = chosenOf(pick, g)
        const p = g.options.find((x) => x.file === now)
        const clash = p ? facts.clash(p) : ''
        const kept = !!held && g.options.some((x) => held.files.some((f) => same(f, x.file)))
        return (
          <div key={g.group}>
            <div className="kicker">{g.label || t('Version')}</div>
            <select value={now} disabled={kept} aria-label={g.label || t('Version')} onChange={(e) => set(versioned(mod, pick, g, e.target.value), e.target.value)}>
              {!g.required && <option value="">{g.none ?? t('None')}</option>}
              {g.options.map((x) => {
                const not = x.file !== now && facts.clash(x)
                return <option key={x.file} value={x.file} disabled={!!not}>{[labelOf(x), not ? t('does not go with this playset') : lacks(x.file) ? t('not installed') : ''].filter(Boolean).join(' · ')}</option>
              })}
            </select>
            {kept && <p className="small muted">{t('Needed by {name}', { name: held!.by })}</p>}
            {p && lacks(p.file) && <p className="small"><a onClick={() => onPick(pick, true)}>{t('Get it')}</a></p>}
            {(clash || p?.warn) && <p className="small warn-text">{clash || p!.warn}</p>}
          </div>
        )
      })}
      {extras.length > 0 && <div className="kicker">{tn(extras.length, 'Extra', 'Extras')}</div>}
      {extras.map((p) => {
        const on = pick.files.some((f) => same(f, p.file))
        const clash = facts.clash(p)
        const off = !on && (!!clash || alone(mod, pick, p))
        const words = [p.about, off ? '' : facts.brings(p)].filter(Boolean).join(' · ')
        return (
          <div key={p.file} className={`side-file${off ? ' off' : ''}`}>
            <span>{labelOf(p)}{words && <small>{words}</small>}{(on || off) && (clash || p.warn) && <small className="warn-text">{clash || p.warn}</small>}{!on && !off && p.warn && <small className="warn-text">{p.warn}</small>}</span>
            {off ? null : lacks(p.file)
              ? <span className="get"><a onClick={() => onPick(on ? pick : toggled(mod, pick, p.file, true), true)}>{t('Get it')}</a>{on && <a onClick={() => onPick(toggled(mod, pick, p.file, false), false)}>{t('Leave it out')}</a>}</span>
              : <button className={`switch${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-label={labelOf(p)} onClick={() => onPick(toggled(mod, pick, p.file, !on), false)} />}
          </div>
        )
      })}
    </div>
  )
}
