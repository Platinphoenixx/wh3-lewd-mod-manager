import { describe, expect, it } from 'vitest'
import { bugDetails, lastCrash, osName, type BugContext } from './bugreport'

const c: BugContext = {
  app: '0.9.1', kind: 'installed', os: 'Windows 11 (build 26300)', game: '9.0.6', catalog: '2026-12-17', language: 'Deutsch', look: 'look bronze',
  window: { width: 1440, height: 900, scale: 1.25 }, place: ['Playsets', 'Load order'],
  playset: { builtOn: 'readman-alarielle-early', mods: 64, added: 8, off: 1, moved: 0 }, errors: []
}

describe('bug reports', () => {
  it('say what is needed to find the bug again', () => {
    expect(bugDetails(c).split('\n')).toEqual([
      'App 0.9.1 (installed) · Windows 11 (build 26300) · game 9.0.6 · catalog 2026-12-17',
      'Deutsch · look bronze · window 1440 × 900 at 125 %',
      'Open: Playsets → Load order',
      'Playset: built on readman-alarielle-early, 64 mods, 8 added, 1 switched off',
      'Last errors in the app: none'
    ])
  })
  it('name no user, folder or playset', () => {
    const out = bugDetails({
      ...c, crash: '2026-12-17T01:00:00Z uncaught: Error: EPERM C:\\Users\\Somebody\\AppData\\Roaming\\x',
      errors: [{ at: 0, text: 'Cannot save “My secret list” | at f (file:///C:/Users/Somebody/AppData/Local/Programs/app/index-1.js:2:3)' }, { at: 0, text: 'no file E:\\Steam\\workshop\\a.pack' }]
    }, { home: 'C:\\Users\\Somebody', workshopPaths: ['E:\\Steam\\workshop'], playsets: ['My secret list', 'x'] })
    expect(out).not.toMatch(/Somebody|secret|E:/)
    expect(out).toContain('Cannot save “<playset>” | at f (index-1.js:2:3)')
    expect(out).toContain('<workshop>')
  })
  it('name the mods with script errors of the last start (#145)', () => {
    const out = bugDetails({
      ...c, lastStart: { at: Date.parse('2026-12-31T09:20:00Z'), minutes: 11, end: 'crash', scriptErrors: [
        { packs: ['kerb_Alarielle_Temptations_Bloom_steam.pack'], line: 'script/campaign/mod/x.lua:12: attempt to index a nil value' },
        { packs: [], line: 'C:\\Users\\Somebody\\y.lua: oops' }] }
    }, { home: 'C:\\Users\\Somebody' }).split('\n')
    expect(out.slice(-4)).toEqual([
      'Last game start: 2026-12-31 09:20 UTC, 11 min, crashed',
      '  Script errors in 2 mods:',
      '    kerb_Alarielle_Temptations_Bloom_steam.pack: script/campaign/mod/x.lua:12: attempt to index a nil value',
      '    (no pack found): <user folder>\\y.lua: oops'
    ])
  })
  it('know Windows 11 by its build', () => {
    expect([osName('win32', '10.0.26300'), osName('win32', '10.0.19045'), osName('linux', '6.8.0')]).toEqual(['Windows 11 (build 26300)', 'Windows 10 (build 19045)', 'Linux 6.8.0'])
  })
  it('mention a crash of the last days only', () => {
    const log = '2026-12-16T10:00:00.000Z queue: page opened\n2026-12-16T10:01:00.000Z renderer gone: crashed (5)\n2026-12-16T10:02:00.000Z app quits\n'
    expect(lastCrash(log, Date.parse('2026-12-17'))).toContain('renderer gone')
    expect(lastCrash(log, Date.parse('2026-12-25'))).toBeUndefined()
    expect(lastCrash('')).toBeUndefined()
  })
})
