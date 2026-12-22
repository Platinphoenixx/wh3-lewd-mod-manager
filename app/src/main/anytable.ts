import tables from './tables.json'
import { valueFor } from '@shared/modrules'
import { tableHead } from './repair'

/**
 * Any table of the game by its fields, for rules (modrules.ts): the rows with their keys, and the same file without some of them. The formats are RPFM's
 * public schema (tables.json, made by wh3-dev-tools/moddb/make_tables.mjs): table → version → fields' types, which of them are the key, names (0: those of
 * the version before). s text · o text that may be missing · w, q the same in wide letters · b yes/no · h i l whole numbers · H p P those that may be
 * missing · f d fractions · c a colour.
 */
type Format = [types: string, keys: number[], names: string | 0]
const FORMATS = tables as unknown as Record<string, Record<string, Format>>

/** `at`: where each of its values begins. */
export interface AnyRow { key: string; from: number; to: number; at: number[]; values: string[] }
export interface AnyTable { version: number; at: number; fields: string[]; kinds: string; keys: number[]; rows: AnyRow[] }

function formatOf(table: string, version: number): { types: string; keys: number[]; names: string[] } | null {
  const all = FORMATS[table]
  const f = all?.[version]
  if (!f) return null
  let names = f[2]
  if (!names) for (const v of Object.keys(all).map(Number).filter((v) => v < version).sort((a, b) => b - a)) if ((names = all[v][2])) break
  return { types: f[0], keys: f[1], names: names ? names.split(' ') : [] }
}

/** A fraction in as few digits as give the same one again when it is written. */
const short = (n: number): string => { for (let p = 6; p < 9; p++) if (Math.fround(+n.toPrecision(p)) === n) return String(+n.toPrecision(p)); return String(+n.toPrecision(9)) }

/** Null for a table or version the app does not know, or a file that is not what its header says. */
export function openAny(table: string, b: Buffer): AnyTable | null {
  const h = tableHead(b)
  const f = h && formatOf(table, h.version)
  if (!h || !f) return null
  const rows: AnyRow[] = []
  let i = h.at
  const text = (wide: boolean) => {
    const l = b.readUInt16LE(i) * (wide ? 2 : 1)
    const s = b.toString(wide ? 'utf16le' : 'utf8', i + 2, i + 2 + l)
    i += 2 + l
    return s
  }
  const there = () => b.readUInt8(i++) !== 0
  try {
    for (let r = 0; r < h.rows; r++) {
      const from = i
      const values: string[] = []
      const at: number[] = []
      for (const t of f.types) {
        at.push(i)
        switch (t) {
          case 's': values.push(text(false)); break
          case 'w': values.push(text(true)); break
          case 'o': values.push(there() ? text(false) : ''); break
          case 'q': values.push(there() ? text(true) : ''); break
          case 'b': values.push(there() ? 'yes' : 'no'); break
          case 'h': values.push(String(b.readInt16LE(i))); i += 2; break
          case 'i': values.push(String(b.readInt32LE(i))); i += 4; break
          case 'l': values.push(String(b.readBigInt64LE(i))); i += 8; break
          case 'H': if (there()) { values.push(String(b.readInt16LE(i))); i += 2 } else values.push(''); break
          case 'p': if (there()) { values.push(String(b.readInt32LE(i))); i += 4 } else values.push(''); break
          case 'P': if (there()) { values.push(String(b.readBigInt64LE(i))); i += 8 } else values.push(''); break
          case 'f': values.push(short(b.readFloatLE(i))); i += 4; break
          case 'd': values.push(String(b.readDoubleLE(i))); i += 8; break
          default: values.push(b.toString('hex', i, i + 4)); i += 4
        }
      }
      if (i > b.length) return null
      rows.push({ key: f.keys.map((k) => values[k]).join('|'), from, to: i, at, values })
    }
  } catch {
    return null
  }
  return i === b.length ? { version: h.version, at: h.at, fields: f.names, kinds: f.types, keys: f.keys, rows } : null
}

const count = (n: number) => { const c = Buffer.alloc(4); c.writeUInt32LE(n); return c }

/** A value as the file holds it; null when the field cannot hold it. */
function written(kind: string, typed: string): Buffer | null {
  const v = valueFor(kind, typed)
  if (v === null) return null
  const text = (wide: boolean) => { const s = Buffer.from(v, wide ? 'utf16le' : 'utf8'), l = Buffer.alloc(2); if (s.length > 65535) return null; l.writeUInt16LE(wide ? s.length / 2 : s.length); return Buffer.concat([l, s]) }
  const num = (size: number, f: (b: Buffer) => void) => { const b = Buffer.alloc(size); f(b); return b }
  const maybe = (b: Buffer | null) => (v === '' ? Buffer.from([0]) : b && Buffer.concat([Buffer.from([1]), b]))
  switch (kind) {
    case 's': return text(false)
    case 'w': return text(true)
    case 'o': return maybe(text(false))
    case 'q': return maybe(text(true))
    case 'b': return Buffer.from([v === 'yes' ? 1 : 0])
    case 'h': return num(2, (b) => b.writeInt16LE(Number(v)))
    case 'i': return num(4, (b) => b.writeInt32LE(Number(v)))
    case 'l': return num(8, (b) => b.writeBigInt64LE(BigInt(v)))
    case 'H': return maybe(num(2, (b) => b.writeInt16LE(Number(v))))
    case 'p': return maybe(num(4, (b) => b.writeInt32LE(Number(v))))
    case 'P': return maybe(num(8, (b) => b.writeBigInt64LE(BigInt(v))))
    case 'f': return num(4, (b) => b.writeFloatLE(Number(v)))
    case 'd': return num(8, (b) => b.writeDoubleLE(Number(v)))
    default: return Buffer.from(v, 'hex')
  }
}

/**
 * The file without the rows of these keys (a key that comes twice goes twice), and with other values in some (`set`: a row's key → field → value); everything
 * else byte for byte. `missing`: keys and "key · field" that are not there or cannot hold the value; `twice`: rows whose changed key another row has already.
 * Null when it cannot be read by row.
 */
export function withoutRows(table: string, b: Buffer, keys: Iterable<string>, set?: Map<string, Record<string, string>>): { data: Buffer; missing: string[]; twice: string[] } | null {
  const t = openAny(table, b)
  if (!t || !t.keys.length) return null
  const out = new Set(keys)
  const seen = new Set<string>()
  const keep = t.rows.filter((r) => { if (!out.has(r.key)) return true; seen.add(r.key); return false })
  const missing = [...out].filter((k) => !seen.has(k))
  const twice: string[] = []
  const taken = new Set(set?.size ? keep.filter((r) => !set.has(r.key)).map((r) => r.key) : [])
  const met = new Set<string>()
  const rows = keep.map((r) => {
    const v = set?.get(r.key)
    if (!v) return b.subarray(r.from, r.to)
    met.add(r.key)
    const values = [...r.values]
    const parts = t.kinds.split('').map((kind, i) => {
      const old = b.subarray(r.at[i], r.at[i + 1] ?? r.to)
      if (!t.fields[i] || !Object.hasOwn(v, t.fields[i])) return old
      const now = written(kind, v[t.fields[i]])
      if (!now) { missing.push(`${r.key} · ${t.fields[i]}`); return old }
      values[i] = valueFor(kind, v[t.fields[i]])!
      return now
    })
    for (const f of Object.keys(v)) if (!t.fields.includes(f)) missing.push(`${r.key} · ${f}`)
    const key = t.keys.map((k) => values[k]).join('|')
    if (taken.has(key)) twice.push(r.key)
    taken.add(key)
    return Buffer.concat(parts)
  })
  for (const k of set?.keys() ?? []) if (!met.has(k) && !out.has(k)) missing.push(k)
  return { data: Buffer.concat([b.subarray(0, t.at - 4), count(keep.length), ...rows]), missing, twice }
}

/** The table with no rows. `like`: the game's own file of the same table, whose version counts – one from before a game update may stop the game even when empty. */
export function emptyTable(b: Buffer, like?: Buffer | null): Buffer | null {
  const from = like && tableHead(like) ? like : b
  const h = tableHead(from)
  return h && Buffer.concat([from.subarray(0, h.at - 4), count(0)])
}
