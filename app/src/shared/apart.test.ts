import { describe, expect, it } from 'vitest'
import { apartOf, endsOf, filesAbove, listedFiles, placeApart } from './apart'

const items = (s: string) => s.split(' ').map((x) => { const [key, file] = x.split(':'); return { key, file } })
const files = (l: { file: string }[]) => l.map((x) => x.file).join(' ')

describe('packs of one mod that stand apart in a list', () => {
  // The list as played: ATB's assets on top, MrDustV's override in the middle, ATB below it.
  const listed = ['mct', 'assets', 'azr', 'dust', 'soil', 'atb', 'reskin']
  const rows = 'MCT:mct ATB:assets ATB:atb AZR:azr DUST:dust SOIL:soil RES:reskin'

  it('go to their own places', () => {
    expect(files(placeApart(items(rows), listed))).toBe('mct assets azr dust soil atb reskin')
  })

  it('leave a list alone that has them together, and packs it does not name', () => {
    const l = items('A:a1 A:a2 B:b X:new')
    expect(placeApart(l, ['a1', 'a2', 'b'])).toBe(l)
    expect(files(placeApart(items('MCT:mct NEW:mine ATB:assets ATB:atb AZR:azr NEW2:own DUST:dust SOIL:soil RES:reskin'), listed))).toBe('mct mine assets azr own dust soil atb reskin')
  })

  it('stay together where the player moved the mod', () => {
    expect(files(placeApart(items('MCT:mct AZR:azr ATB:assets ATB:atb DUST:dust SOIL:soil RES:reskin'), listed, { ATB: 'DUST' }))).toBe('mct azr assets atb dust soil reskin')
  })

  it('look for the nearest pack before them that is there and was not moved', () => {
    // the reskin is off; soil was dragged to the top
    expect(files(placeApart(items('SOIL:soil MCT:mct ATB:assets ATB:atb AZR:azr DUST:dust'), listed, { SOIL: 'MCT' }))).toBe('soil mct assets azr dust atb')
  })

  it('keep the order of several, whatever they are mixed with', () => {
    const l = ['a1', 'b1', 'a2', 'a3', 'b2', 'c', 'a4', 'b3']
    expect(files(placeApart(items('A:a1 A:a2 A:a3 A:a4 B:b1 B:b2 B:b3 C:c'), l))).toBe(l.join(' '))
  })

  it('take both copies of a pack along, in any spelling', () => {
    expect(files(placeApart(items('A:a1 A:A2.pack A:a2.pack B:b C:c C:c'), ['a1', 'b', 'a2.pack', 'c']))).toBe('a1 b A2.pack a2.pack c c')
  })

  it('are named with the row they load above', () => {
    expect([...apartOf(items(rows), listed)]).toEqual([['ATB', [{ file: 'atb', above: 'RES' }]]])
    expect([...apartOf(items('A:a1 A:a2 B:b'), ['a1', 'b', 'a2'])]).toEqual([['A', [{ file: 'a2', above: null }]]])
    expect(apartOf(items(rows), listed, { ATB: null }).size).toBe(0)
  })

  it('tell below which row their mod ends', () => {
    expect([...endsOf(['A', 'A', 'B', 'C', 'A', 'B', 'D'])]).toEqual([['A', 'C'], ['B', 'C']])
    expect([...endsOf(['A', 'B', 'C', 'A'], new Set(['C']))]).toEqual([['A', 'B']])
  })

  it('leave a mod moved for good where it was put', () => {
    expect(filesAbove(listed, ['dust'], ['Assets', 'atb'])).toEqual(['mct', 'dust', 'assets', 'azr', 'soil', 'atb', 'reskin'])
    expect(filesAbove(listed, ['dust'], ['none'])).toEqual(listed.filter((f) => f !== 'dust'))
  })

  it('come from the import, else from the template', () => {
    const preset = { entries: [{ pack: 'x', from: 'steam' as const }] } as never
    expect(listedFiles(preset, {})).toEqual(['x'])
    expect(listedFiles(preset, { imported: { source: '', at: '', order: [], packs: {}, files: ['y'] } })).toEqual(['y'])
    expect(listedFiles(preset, { imported: { source: '', at: '', order: [], packs: {} } })).toEqual([]) // imported before 1.3.5
  })
})
