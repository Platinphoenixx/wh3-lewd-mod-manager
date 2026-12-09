import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compareVersions, newSince, parseReleaseNotes } from '@shared/changelog'

const real = parseReleaseNotes(readFileSync(resolve(import.meta.dirname, '../../../RELEASE.md'), 'utf8'), { '0.5.1': '2026-12-09' })
const version = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8')).version as string

describe('changelog from RELEASE.md', () => {
  it('has notes for the version being built, with a headline and at least one change', () => {
    const now = real.find((e) => e.version === version)
    expect(now, `RELEASE.md needs "## Notes for ${version}"`).toBeDefined()
    expect(now!.title).not.toBe('')
    expect(now!.items.length + now!.fixes.length).toBeGreaterThan(0)
  })

  it('reads every version back to the first release, items whole, download paragraphs left out', () => {
    expect(real.at(-1)?.version).toBe('0.1.0')
    expect(real.every((e) => e.title && !/18\+|WH3 Lewd Mod Manager \d/.test(e.title))).toBe(true)
    const v050 = real.find((e) => e.version === '0.5.0')!
    expect(v050.title).toBe('A new look, a start page, and updates that install themselves')
    expect(v050.items[0]).toMatch(/^\*\*The last version you download by hand:\*\* .* download page\.$/)
    expect(v050.items.join(' ')).not.toMatch(/SmartScreen|chmod/)
    expect(real.find((e) => e.version === '0.5.1')!.date).toBe('2026-12-09')
  })

  it('puts the items under "Bugfixes:" apart', () => {
    const [e] = parseReleaseNotes('## Notes for 1.2.0\n\n**WH3 Lewd Mod Manager 1.2.0 – more. 18+ only.**\n\n- A big thing,\n  over two lines.\n\nBugfixes:\n- One fix.\n- Another.\n\nWindows: a paragraph.\n')
    expect(e).toEqual({ version: '1.2.0', title: 'More', items: ['A big thing, over two lines.'], fixes: ['One fix.', 'Another.'] })
  })

  it('names every version a player skipped, newest first', () => {
    const log = ['0.6.0', '0.5.3', '0.5.2', '0.5.1', '0.5.0', '0.4.10', '0.4.9'].map((v) => ({ version: v, title: v, items: [], fixes: [] }))
    expect(newSince(log, '0.5.0', '0.5.3').map((e) => e.version)).toEqual(['0.5.3', '0.5.2', '0.5.1'])
    expect(newSince(log, '0.4.9', '0.5.0').map((e) => e.version)).toEqual(['0.5.0', '0.4.10'])
    expect(newSince(log, '0.5.3', '0.5.3')).toEqual([])
    expect(compareVersions('0.4.10', '0.4.9')).toBeGreaterThan(0)
  })
})
