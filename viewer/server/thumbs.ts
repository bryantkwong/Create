import fs from 'node:fs'
import { readBlendPreview } from './blend.ts'
import { classify } from './classify.ts'
import { readZipEntry } from './zip.ts'

/** Entries a client may request from inside a 3MF (any plate index 1..N). */
export const THREEMF_IMAGES = [
  'Metadata/plate_1.png',
  'Metadata/top_1.png',
  'Metadata/pick_1.png',
  'Metadata/plate_no_light_1.png',
  'Metadata/plate_1_small.png',
] as const

export function isThreeMfImage(entry: string): boolean {
  return /^Metadata\/(?:plate|top|pick|plate_no_light)_\d+(?:_small)?\.png$/.test(entry)
}

const LIMIT = 300
const cache = new Map<string, Buffer | null>()

function remember(key: string, value: Buffer | null) {
  if (cache.size >= LIMIT) cache.delete(cache.keys().next().value!)
  cache.set(key, value)
}

/** Returns PNG bytes for a non-image file's embedded preview, or null. */
export async function getThumb(abs: string, entry?: string): Promise<Buffer | null> {
  const st = fs.statSync(abs)
  const kind = classify(abs)
  const key = `${abs}:${st.mtimeMs}:${st.size}:${entry ?? ''}`
  if (cache.has(key)) {
    const v = cache.get(key)!
    cache.delete(key)
    cache.set(key, v) // LRU touch
    return v
  }
  let out: Buffer | null = null
  try {
    if (kind === 'sc') {
      out = await readZipEntry(abs, 'cache/thumbnail.png', 8 * 1024 * 1024)
    } else if (kind === '3mf') {
      const wanted = entry && isThreeMfImage(entry) ? entry : 'Metadata/plate_1.png'
      out = await readZipEntry(abs, wanted, 8 * 1024 * 1024)
      if (!out && !entry) out = await readZipEntry(abs, 'Metadata/thumbnail.png', 8 * 1024 * 1024)
    } else if (kind === 'blend') {
      out = (await readBlendPreview(abs)).png
    }
  } catch {
    out = null
  }
  remember(key, out)
  return out
}
