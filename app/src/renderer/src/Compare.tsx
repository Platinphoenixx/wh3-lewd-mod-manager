import { useEffect, useMemo, useState } from 'react'
import type { Preset } from '@catalog/schema'
import { presetForProfile } from '@shared/authors'
import { compareLists, compareOrder } from '@shared/compare'
import { activeProfile, onlyPart, resolveProfile, templateOf, type Profile, type ResolvedEntry } from '@shared/profile'
import type { Tier } from '@shared/setups'
import { useData } from './data'
import { useEscape } from './escape'
import { t, tn } from './i18n'
import { ModCover } from './ModCover'

/**
 * Compare (a character's page, mocks/co5–co7): two of the character's lists side by side – the app's sizes, the setups players shared, the
 * player's own playsets – each with what only it has (shared/compare.ts). A mod's name opens its page.
 */

const PART = '#part'
interface Choice { id: string; group: 'sizes' | 'community' | 'yours'; name: string; entries(): { key: string; name: string }[] }

export function CompareDialog({ tiers, shared, presetIds, first, onClose }: { tiers: Tier[]; shared: Preset[]; presetIds: string[]; first?: Tier; onClose(): void }) {
  useEscape(onClose)
  const data = useData()
  const [profiles, setProfiles] = useState<Profile[]>([])
  useEffect(() => void window.api.listProfiles().then(setProfiles, () => {}), [])
  // A mod of which a list has only files is another entry than all of it (ATB's campaign, or only Kerberos' assets).
  const listed = (l: ResolvedEntry[]) => l.map((e) => (onlyPart(data.index, e.key, e.packs) ? { key: `${e.key}${PART}`, name: t('{mod} (only some of its files)', { mod: e.name }) } : { key: e.key, name: e.name }))
  const of = (preset: Preset, extras: string[] = [], removed: string[] = []) => listed(resolveProfile(data.catalog, data.index, preset, { extras, removed }).entries)
  const choices = useMemo<Choice[]>(() => [
    ...tiers.map((ti) => ({ id: `size:${ti.id}:${ti.preset.id}`, group: 'sizes' as const, name: ti.name, entries: () => of(ti.preset, ti.extras) })),
    ...shared.map((p) => ({ id: `setup:${p.id}`, group: 'community' as const, name: p.name, entries: () => of(p) })),
    ...profiles.filter((p) => presetIds.includes(p.presetId)).flatMap((p) => {
      const base = templateOf(data.catalog, p.presetId)
      return base ? [{ id: `mine:${p.id}`, group: 'yours' as const, name: p.name, entries: () => listed(resolveProfile(data.catalog, data.index, presetForProfile(base, p).preset, activeProfile(p)).entries) }] : []
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [tiers, shared, profiles, presetIds, data.catalog, data.index])
  // At first: the size the player has chosen, next to the next larger one (or the one before it).
  const start = choices.findIndex((c) => first && c.id === `size:${first.id}:${first.preset.id}`)
  const [a, setA] = useState(() => choices[Math.max(0, start)]?.id ?? '')
  const [b, setB] = useState(() => choices[start >= 0 && start + 1 < tiers.length ? start + 1 : start > 0 ? start - 1 : 1]?.id ?? '')
  const A = choices.find((c) => c.id === a), B = choices.find((c) => c.id === b)
  const lists = useMemo(() => (A && B ? { a: A.entries(), b: B.entries() } : null), [A, B])
  const names = new Map([...(lists?.a ?? []), ...(lists?.b ?? [])].map((e) => [e.key, e.name]))
  const modOf = (k: string) => (k.startsWith('mod:') ? data.index.mods.get(k.slice(4).replace(PART, '')) : undefined)
  const order = compareOrder(modOf, (k) => names.get(k) ?? k)
  const cmp = lists && compareLists(lists.a.map((e) => e.key), lists.b.map((e) => e.key))

  const GROUPS = { sizes: t('Sizes'), community: t('From the community'), yours: t('Your playsets') }
  const pick = (value: string, set: (v: string) => void) => (
    <select className="cmp-sel" value={value} onChange={(e) => set(e.target.value)}>
      {(['sizes', 'community', 'yours'] as const).filter((g) => choices.some((c) => c.group === g)).map((g) => (
        <optgroup key={g} label={GROUPS[g]}>{choices.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
      ))}
    </select>
  )
  const col = (value: string, set: (v: string) => void, side: { only: string[]; n: number } | undefined, other: Choice | undefined) => (
    <div className="cmp-col">
      {pick(value, set)}
      {side && <div className="cmp-n">{tn(side.n, '{n} mod', '{n} mods')} · {side.only.length ? <><b>{side.only.length}</b> {t('only in here')}</> : t('nothing that {name} lacks', { name: other?.name ?? '' })}</div>}
      <ul>
        {[...(side?.only ?? [])].sort(order).map((k) => {
          const m = modOf(k)
          return (
            <li key={k} className={m ? '' : 'own'} onClick={() => m && data.openMod(m.id)} title={m ? t('Open its page') : undefined}>
              <span className="ph">{m ? <ModCover mods={[m]} /> : null}</span>
              <span className="nm">{names.get(k) ?? k}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal cmp" onClick={(e) => e.stopPropagation()}>
        <div className="cmp-head">
          <h2 className="fd">{t('Compare')}</h2>
          {cmp && <span className="muted">{tn(cmp.both, '{n} mod is in both', '{n} mods are in both')}</span>}
          <button className="close" title={t('Close (Esc)')} onClick={onClose}>×</button>
        </div>
        <div className="cmp-cols">
          {col(a, setA, cmp?.a, B)}
          {col(b, setB, cmp?.b, A)}
        </div>
      </div>
    </div>
  )
}
