import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { gameFolderOf, parseLibraryFolders, parseManifest, parseRegPath } from './game'

describe('game', () => {
  it('reads library paths from libraryfolders.vdf', () => {
    const vdf = `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"E:\\\\Games\\\\Steam"\n\t}\n}`
    expect(parseLibraryFolders(vdf)).toEqual(['C:\\Program Files (x86)\\Steam', 'E:\\Games\\Steam'])
  })

  it('collects top-level pack names from the manifest', () => {
    const manifest = 'campaigns/wh3_main_chaos/startpos.esf\t5258707\t1\ndata.pack\t123\t1\nDB.pack\t9\t1\r\n'
    expect([...parseManifest(manifest)]).toEqual(['data.pack', 'db.pack'])
  })

  it('reads where Windows says Steam is', () => {
    expect(parseRegPath('\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    SteamPath    REG_SZ    e:/my games/steam\r\n\r\n')).toBe('e:\\my games\\steam')
    expect(parseRegPath('ERROR: The system was unable to find the specified registry key or value.')).toBeUndefined()
  })

  it('finds the game from the folder a player points at: itself, one inside it, or the library', () => {
    const lib = join('/x', 'SteamLibrary'), game = join(lib, 'steamapps', 'common', 'Total War WARHAMMER III')
    const has = (p: string) => p === join(game, 'Warhammer3.exe')
    for (const dir of [game, join(game, 'data'), lib, join(lib, 'steamapps'), join(lib, 'steamapps', 'common')]) expect(gameFolderOf(dir, has)).toBe(game)
    expect(gameFolderOf(join('/x', 'Other'), has)).toBeUndefined()
  })
})
