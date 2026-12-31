import { describe, expect, it } from 'vitest'
import { crashReport, freshSince, runEnd, runMods, type LastRun, type RunMod } from './crash'

const at = new Date(2026, 11, 23, 11, 2).getTime()
const mods: RunMod[] = [{ key: 'mod:a', name: 'Audio', source: 'LoversLab 39349', size: 5 }, { key: 'mod:b', name: 'Base', size: 7, at: new Date(2026, 11, 21, 9).getTime() }, { key: 'mod:c', name: 'Same', size: 1 }]

describe('how a game ended', () => {
  it('tells a crash from a normal end and from one closed from outside', () => {
    expect(runEnd(0, 100, [])).toBeUndefined()
    expect(runEnd(0, 100, [99])).toBeUndefined() // a dump of an earlier start
    expect(runEnd(null, 100, [])).toBeUndefined()
    expect(runEnd(3221226505, 100, [])).toBe('crash')
    expect(runEnd(-1073741819, 100, [])).toBe('crash') // the same kind of code, read as a signed number
    expect(runEnd(1, 100, [])).toBe('ended')
    expect(runEnd(1, 100, [101])).toBe('crash')
  })
})

describe('what is new since the last good run', () => {
  it('names added and updated mods, added ones first', () => {
    const good = { at: 1, mods: [{ key: 'mod:b', name: 'Base', size: 6 }, { key: 'mod:c', name: 'Same', size: 1, at: 5 }, { key: 'mod:gone', name: 'Gone' }] }
    expect(freshSince([...mods].reverse(), good).map((f) => [f.key, f.what])).toEqual([['mod:a', 'added'], ['mod:b', 'updated']])
  })
  it('claims no update without both sizes', () => {
    expect(freshSince([mods[1]], { at: 1, mods: [{ key: 'mod:b', name: 'Base' }] })).toEqual([])
  })
  it('takes size and time from the packs that were started', () => {
    const e = (key: string, ...paths: string[]) => ({ key, name: key, origin: 'base' as const, paths })
    expect(runMods([e('x', 'p1', 'p2'), e('nothing'), e('gone', 'p9')], [{ path: 'p1', size: 2, mtime: 10.4 }, { path: 'p2', size: 3, mtime: 8 }]))
      .toEqual([{ key: 'x', name: 'x', at: 10, size: 5 }, { key: 'gone', name: 'gone' }])
  })
})

describe('the crash report', () => {
  const run: LastRun = { at: at - 24 * 60000, ranMs: 24 * 60000, end: 'crash', profile: { id: 'p', name: 'Miao' }, game: { version: '9.0.6' }, mods, since: new Date(2026, 11, 20).getTime(), fresh: freshSince(mods, { at: 1, mods: [{ key: 'mod:b', name: 'Base', size: 6 }, { key: 'mod:c', name: 'Same', size: 1 }] }) }
  it('has what helpers ask for', () => {
    expect(crashReport(run, { app: '1.3.3', catalog: '2026-12-23', where: 'Battle', detail: ' selected her ' })).toBe([
      '## Crash report', 'Game: Total War: WARHAMMER III 9.0.6', 'App: WH3 Lewd Mod Manager 1.3.3 · catalog 2026-12-23', 'Crashed: 2026-12-23 11:02, after 24 minutes',
      'Where: Battle', 'What I did: selected her', 'Playset: Miao · 3 mods', '', '### New since it last ran without a crash (2026-12-20)', '+ added    Audio (LoversLab 39349)', '~ updated  Base, 2026-12-21',
      '', '### Load order (top = highest priority)', '1. Audio (LoversLab 39349)', '2. Base', '3. Same'
    ].join('\n'))
  })
  it('names the mods with script errors, without folders', () => {
    const text = crashReport({ ...run, scriptErrors: 2, scriptMods: [
      { packs: ['kerb_Alarielle_Temptations_Bloom_steam.pack'], line: 'script/campaign/mod/x.lua:12: attempt to index a nil value' },
      { packs: [], line: 'Failed to load C:\\Users\\Somebody\\AppData\\y.lua: oops' }] }, { app: '1', catalog: 'c', versions: false, order: false, fresh: false })
    expect(text.split('\n').slice(2, 5)).toEqual([
      'Script log: errors in 2 mods',
      '  kerb_Alarielle_Temptations_Bloom_steam.pack: script/campaign/mod/x.lua:12: attempt to index a nil value',
      '  (no pack found): Failed to load y.lua: oops'
    ])
    expect(text).not.toMatch(/Somebody/)
  })
  it('leaves out what is unticked or not known', () => {
    const text = crashReport({ ...run, since: undefined, fresh: undefined, end: 'ended', ranMs: 20000 }, { app: '1', catalog: 'c', versions: false, order: false })
    expect(text).toBe(['## Crash report', 'Did not close normally: 2026-12-23 10:38, after less than a minute', 'Playset: Miao · 3 mods'].join('\n'))
  })
})
