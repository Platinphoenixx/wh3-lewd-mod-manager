import type { Thing } from '@shared/packdiff'
import { tableHead } from './repair'

/**
 * Tables whose rows Compare versions tells one by one: for every format mods use the fields' types in order and which one is
 * the key (from RPFM's public schema). s text · o text that may be missing · w wide text · b yes/no · h i l whole numbers ·
 * p a number that may be missing · f d fractions · c a colour.
 */
const KEYED: Record<string, Record<number, [types: string, key: number]>> = {
  main_units_tables: { 4: ['oisibsiiioiiiisiooilbssibsoboffbsbsibbibbofb', 14], 6: ['oisibsiiioiiiisiooilbssibsoboffbsbsibbibbofbib', 14], 7: ['oisibsiiioiiiisiooibssibsoboffbsbsibbibbofbib', 14], 33: ['oisibsiiioiiiiioosioobbilbosssibsobboffbsbsibb', 17], 35: ['oisibsiiioiiiiioosioobbilbosssibsobboffbsbsibbibb', 17], 36: ['oisibsiiioiiiiioosioobbilbosssibsobboffbsbsibbibbo', 17] },
  land_units_tables: { 43: ['isisisiissosiiiiooiisoissssbssoobfffoiiibsssffoiiiiiiiisbbb', 9], 44: ['isisisiissosiiiiooiisoissssbssoobfffoiiibsssffoiiiiiiiisbbbb', 9], 50: ['isisisssosiiiioisoissssoobffoiiisssfoiiiiiiiisbbbbsssoo', 7], 53: ['isisisssosiiiioisoissssoobffoiiisssfoiiiiiiiisbbbbsssoooffb', 7], 54: ['isisisssosiiiioisoissssoobffoiiisssfoiiiiiiiisbbbbsssoooffbb', 7] },
  agent_subtypes_tables: { 1: ['sbboosbibbbbooobbsobbi', 0], 2: ['sbboosbibbbbooobbsobbioo', 0], 3: ['sbboosbibbbbooobbsobbioob', 0], 13: ['sbboosbb', 0], 14: ['sbboosbibb', 0], 15: ['sbboosbibbb', 0], 16: ['sbboosbibbbb', 0], 17: ['sbboosbibbbboo', 0], 18: ['sbboosbibbbbooo', 0], 19: ['sbboosbibbbbooob', 0] },
  character_skills_tables: { 4: ['ssssibbbf', 1], 5: ['ssssibbbfi', 1] },
  character_traits_tables: { 1: ['sibiso', 0], 2: ['sibisio', 0], 3: ['sibisiob', 0] },
  ancillaries_tables: { 0: ['sssbbbiiioobbbsiiiibooiiobbbs', 0], 15: ['sssbbbiiioobbbsiiiibooiio', 0], 16: ['sssbbbiiioobbbsiiiibooiiob', 0], 18: ['sssbbbiiioobbbsiiiibooiiobbb', 0] },
  building_levels_tables: { 0: ['ssiiiiobboobobfibiobiioi', 0], 2: ['ssiiiiobboobobfibiobiioioi', 0], 3: ['ssiiiiobboobobfibiobiioioib', 0], 15: ['ssiiiisbiiiibooobobfibiobi', 0], 16: ['ssiiiisbiiiibooobobfibiobii', 0] },
  technologies_tables: { 5: ['ssisiiiibbsibbb', 0], 6: ['ssisbbsibbb', 0], 7: ['ssisbbsibbbb', 0] },
  rituals_tables: { 0: ['sisisiiooioooooiioooso', 0], 2: ['sisisiiooioooooiiooosofi', 0], 3: ['sisisiiooioooooiiooosofii', 0], 4: ['sisisiiooioooooiiooosofiii', 0], 11: ['ibsiisisiiooib', 2], 12: ['bsisisiiooiboo', 1], 14: ['bsisisiiooibooob', 1], 15: ['bsisisiiooibooobo', 1] },
  missions_tables: { 0: ['ssssssbbooiibbfobsb', 0], 6: ['bssssssbooiibfobb', 1] },
  effect_bundles_tables: { 1: ['sssss', 0], 2: ['ssssis', 0], 3: ['ssssisb', 0], 4: ['ssssisbbb', 0] },
  unit_abilities_tables: { 13: ['sobsososbb', 0], 14: ['sobsososbbs', 0], 15: ['sbsososbbso', 0], 16: ['sbsososbbsob', 0], 17: ['sbsososbbsob', 0] },
  factions_tables: { 5: ['slssssobsfffffffffffffffffffffsosssfffsssooobsssosbcccccccbs', 0], 6: ['slssssobsfffffffffffffffffffffsosssfffsssooobsssosbcccccccbss', 0], 28: ['slssssisobbbsooffffffffffffffffffsfffobbiisssbfffibsssoboobbss', 0], 34: ['slssssisobbbsooffffffffffffffffffsfffobbiisssfffisssoboobsss', 0], 35: ['slssssisobbbsooffffffffffffffffffsfffobbiisssfffisssoboobssss', 0], 36: ['slssssisobbbsooffffffffffffffffffsfffobbiisssfffisssoboobssssb', 0] },
}

/** Read by key too, but nothing Compare versions names: which units a group of armies and a faction may have (units.ts). */
const PLAIN: typeof KEYED = {
  units_to_groupings_military_permissions_tables: { 0: ['ss', 0] },
  units_to_exclusive_faction_permissions_tables: { 0: ['ssb', 0] }
}

export const THING_OF: Record<string, Thing> = {
  main_units_tables: 'units', agent_subtypes_tables: 'characters', character_skills_tables: 'skills', character_traits_tables: 'traits', ancillaries_tables: 'items',
  unit_abilities_tables: 'abilities', factions_tables: 'factions', building_levels_tables: 'buildings', technologies_tables: 'technologies', rituals_tables: 'rites',
  missions_tables: 'missions', effect_bundles_tables: 'effects'
}
export const KEYED_TABLES = new Set(Object.keys(KEYED))

/** Each row's key and its bytes as text (only to see whether it changed); null for a format the app does not know. */
export function rowsByKey(table: string, b: Buffer): [string, string][] | null {
  const h = tableHead(b)
  const format = h && (KEYED[table] ?? PLAIN[table])?.[h.version]
  if (!h || !format) return null
  const [types, keyAt] = format
  const out: [string, string][] = []
  let i = h.at
  try {
    for (let r = 0; r < h.rows; r++) {
      const from = i
      let key = ''
      for (let f = 0; f < types.length; f++) {
        const start = i
        switch (types[f]) {
          case 's': i += 2 + b.readUInt16LE(i); break
          case 'w': i += 2 + 2 * b.readUInt16LE(i); break
          case 'o': i += b.readUInt8(i) ? 3 + b.readUInt16LE(i + 1) : 1; break
          case 'p': i += b.readUInt8(i) ? 5 : 1; break
          case 'b': i += 1; break
          case 'h': i += 2; break
          case 'l': case 'd': i += 8; break
          default: i += 4
        }
        if (f === keyAt) key = b.toString('utf8', start + 2, i)
      }
      if (i > b.length) return null
      out.push([key, b.toString('latin1', from, i)])
    }
  } catch {
    return null
  }
  return i === b.length ? out : null
}
