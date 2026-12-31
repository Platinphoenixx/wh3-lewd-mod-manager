import { describe, expect, it } from 'vitest'
import { areaOf, bestOf, lineFor, scriptLang, linesToShare, mergeLines, modLang, originShares, progressOf, sceneOf, soundsMachine, sourceHash, takesFor, tokenProblem, type ModTextInfo, type SourceText, type TextLines } from './modtexts'

const src: SourceText[] = [
  { pack: 'atb.pack', file: 'text/db/alar_dilemmas.loc', key: 'dilemmas_localised_title_wh2_main_hef_treeman_selection', text: 'Rite of Awakening' },
  { pack: 'atb.pack', file: 'text/db/alar_dilemmas.loc', key: 'cdir_events_dilemma_choice_details_localised_choice_label_wh2_main_hef_treeman_selectionSECOND', text: 'Malevolent Ancient Treeman (Shadows)' },
  { pack: 'atb.pack', file: 'text/db/alar_missions.loc', key: 'missions_localised_title_kerb_alar_m_0', text: '[[col:green]]Recapture Evershale' },
  { pack: 'atb.pack', file: 'text/db/alar_mechanics.loc', key: 'effects_description_x', text: 'Armour: %+n for Treeman units' }
]
const lines: TextLines = {
  'atb.pack': {
    [src[0].key]: ['Ritus des Erwachens', 1, sourceHash(src[0].text)],
    [src[1].key]: ['Bösartiger uralter Baummensch (Schatten)', 2, sourceHash(src[1].text)],
    [src[2].key]: ['[[col:green]]Erobert Evershale zurück', 1, sourceHash('[[col:green]]Retake Evershale')]
  }
}

describe('the Translation Hub', () => {
  it('knows which original a text was made from', () => {
    expect(sourceHash('Rite of Awakening')).toMatch(/^[0-9a-f]{8}$/)
    expect(sourceHash('a')).not.toBe(sourceHash('b'))
    expect(progressOf(lines, src)).toMatchObject({ done: 2, outdated: 1, missing: 1, total: 4, origin: { 1: 1, 2: 1 } })
  })
  it('gives the game only texts whose original is still the same, in the file the mod has them in now', () => {
    const take = takesFor(lines, src)
    expect(take).toEqual([{ pack: 'atb.pack', set: [
      { file: 'text/db/alar_dilemmas.loc', key: src[0].key, values: { text: 'Ritus des Erwachens' } },
      { file: 'text/db/alar_dilemmas.loc', key: src[1].key, values: { text: 'Bösartiger uralter Baummensch (Schatten)' } }
    ] }])
  })
  it('finds a text by its key in any case of the pack\'s name, or in another pack of the mod, and leaves out lost markup', () => {
    const l: TextLines = { 'ATB.PACK': { a: ['A', 1, '00000000'] }, 'light.pack': { b: ['B', 1, '00000000'] } }
    expect(lineFor(l, 'atb.pack', 'a')?.[0]).toBe('A')
    expect(lineFor(l, 'atb.pack', 'b')?.[0]).toBe('B')
    expect(lineFor(l, 'atb.pack', 'constructor')).toBeUndefined()
    expect(mergeLines({ 'ATB.pack': { a: ['A', 1, 'x'] } }, { 'atb.pack': { b: ['B', 2, 'y'] } })).toEqual({ 'ATB.pack': { a: ['A', 1, 'x'], b: ['B', 2, 'y'] } })
    const m = src[2]
    expect(takesFor({ 'atb.pack': { [m.key]: ['Erobert Evershale zurück', 1, sourceHash(m.text)] } }, [m])).toEqual([]) // the colour tag is gone
    expect([modLang(['units', 'chinese']), modLang(['english', 'translation']), modLang([])]).toEqual(['zh-CN', 'en', 'en'])
  })
  it('tells the language of a mod by its texts', () => {
    const five = (x: string) => [x, x, x, x, x]
    expect(scriptLang(five('罪孽身姿'))).toBe('zh-CN')
    expect(scriptLang(five('[[col:green]]Recapture Evershale'))).toBe('en')
    expect(scriptLang(five('Перевод'))).toBe('ru')
    expect(scriptLang([...five('罪孽身姿'), ...five('Rite of Awakening')])).toBeUndefined() // half and half
    expect(scriptLang(['罪孽身姿'])).toBeUndefined() // too little
  })
  it('finds markup a translation lost', () => {
    expect(tokenProblem('Rescue the [[col:red]]Legendary Handmaiden:[[/col]] Vaeri', 'Rettet die legendäre Zofe: Vaeri')).toEqual({ missing: ['[[/col]]', '[[col:red]]'], extra: [] })
    expect(tokenProblem('Armour: %+n for Treeman units', 'Rüstung: %+n für Baummenschen')).toEqual({ missing: [], extra: [] })
    expect(tokenProblem('{{tr:x}} a', 'b')).toEqual({ missing: ['{{tr:x}}'], extra: [] })
  })
  it('puts the texts of one event together', () => {
    expect(sceneOf(src[0].key)).toEqual({ scene: 'wh2_main_hef_treeman_selection', part: 'Title', order: 0 })
    expect(sceneOf(src[1].key)).toEqual({ scene: 'wh2_main_hef_treeman_selection', part: 'Choice 2', order: 32 })
    expect(sceneOf('land_units_onscreen_name_x').scene).toBe('')
    expect([areaOf(src[0].key), areaOf(src[2].key), areaOf(src[3].key), areaOf('building_culture_variants_name_x'), areaOf('land_units_onscreen_name_x'), areaOf('ui_text_replacements_x', 'text/db/alar_dilemmas.loc')])
      .toEqual(['events', 'missions', 'effects', 'buildings', 'units', 'events'])
  })
  it('shares only texts that say how they were made', () => {
    const draft: TextLines = { 'atb.pack': { a: ['A', 0, '00000000'], b: ['B', 2, '00000000'], c: ['  ', 0, '00000000'] } }
    expect(linesToShare(draft, null)).toBeNull()
    expect(linesToShare(draft, 1)).toEqual({ 'atb.pack': { a: ['A', 1, '00000000'], b: ['B', 2, '00000000'] } })
    expect(originShares({ person: 7, checked: 2, machine: 1 })).toEqual({ person: 70, checked: 20, machine: 10 })
  })
  it('picks what players liked, then the most complete', () => {
    const x = (id: string, lines: number, votes: Partial<ModTextInfo['votes']> = {}, origin = { person: lines, checked: 0, machine: 0 }): ModTextInfo =>
      ({ id, mod: 'mod:a', modName: 'A', lang: 'de', by: 'x', at: '2026-12-31', lines, total: 100, origin, packs: ['a.pack'], votes: { good: 0, mistakes: 0, machine: 0, ...votes } })
    expect(bestOf([x('half', 50), x('full', 100)])?.id).toBe('full')
    expect(bestOf([x('full', 100, { machine: 4 }), x('liked', 90, { good: 5 })])?.id).toBe('liked')
    expect(soundsMachine(x('m', 100, { machine: 3, good: 1 }))).toBe(true)
    expect(soundsMachine(x('m', 100, { machine: 3 }, { person: 0, checked: 0, machine: 100 }))).toBe(false)
  })
})
