import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { InstalledPack } from '@shared/api'

vi.mock('./store', () => ({ readJson: async (_n: string, d: unknown) => d, writeJson: async () => {} }))
const { markCopies } = await import('./packHash')

const dir = mkdtempSync(join(tmpdir(), 'copies-'))
function pack(file: string, body: string, source: InstalledPack['source'] = 'data'): InstalledPack {
  const path = join(dir, `${source}-${file}`)
  writeFileSync(path, body)
  return { file, source, path, size: Buffer.byteLength(body), mtime: 0 }
}

describe('markCopies', () => {
  it('lets the hashes decide whether a copy-named pack is the same file as its original', async () => {
    const original = pack('@n_SlaaneshVictories.pack', 'aaaa', 'workshop')
    const same = pack('n_SlaaneshVictories(1).pack', 'aaaa')
    const edited = pack('@n_SlaaneshVictories - Kopie.pack', 'aaab')
    const bigger = pack('@n_SlaaneshVictories (2).pack', 'aaaaaa')
    const alone = pack('endo_wok_dark_elf_reskin_merged - Kopie.pack', 'x')
    await markCopies([original, same, edited, bigger, alone])
    expect(same.copyOf).toBe('@n_SlaaneshVictories.pack')
    expect(edited.notCopy).toBe(true)
    expect(bigger.notCopy).toBe(true)
    expect(original.copyOf ?? original.notCopy).toBeUndefined()
    expect(alone.copyOf ?? alone.notCopy).toBeUndefined()
  })
})
