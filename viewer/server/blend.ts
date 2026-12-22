import fs from 'node:fs'
import zlib from 'node:zlib'
import { PNG } from 'pngjs'

/**
 * Extract the embedded preview (TEST block) from a .blend file.
 * Supports raw, gzip and zstd files, and both the legacy 12-byte header
 * ("BLENDER-v402") and the Blender 5 header ("BLENDER17-01v0502").
 * Only the first few hundred KB are decompressed.
 */

const READ_LIMIT = 1024 * 1024 // decompressed bytes we are willing to inspect

export interface BlendHeader {
  version: string
  pointerSize: number
  littleEndian: boolean
  headerSize: number
  large: boolean
}

export function parseBlendHeader(b: Buffer): BlendHeader | null {
  if (b.length < 12 || b.toString('latin1', 0, 7) !== 'BLENDER') return null
  // Blender 5+: BLENDER + "17" + "-" + "01" + endian + version(4)
  const m = b.toString('latin1', 7, 17).match(/^(\d\d)-(\d\d)([vV])(\d{4})$/)
  if (m) {
    return {
      version: `${Number(m[4].slice(0, 2))}.${Number(m[4].slice(2))}`,
      pointerSize: 8,
      littleEndian: m[3] === 'v',
      headerSize: Number(m[1]),
      large: true,
    }
  }
  const ptr = b.toString('latin1', 7, 8)
  const end = b.toString('latin1', 8, 9)
  const ver = b.toString('latin1', 9, 12)
  if (!/^[_-]$/.test(ptr) || !/^[vV]$/.test(end)) return null
  return {
    version: `${ver[0]}.${Number(ver.slice(1))}`,
    pointerSize: ptr === '-' ? 8 : 4,
    littleEndian: end === 'v',
    headerSize: 12,
    large: false,
  }
}

async function readHead(file: string): Promise<Buffer> {
  const fd = await fs.promises.open(file, 'r')
  let magic: Buffer
  try {
    magic = Buffer.alloc(4)
    await fd.read(magic, 0, 4, 0)
  } finally {
    await fd.close()
  }
  const isGzip = magic[0] === 0x1f && magic[1] === 0x8b
  const isZstd = magic.readUInt32LE(0) === 0xfd2fb528
  const src = fs.createReadStream(file)
  const stream: NodeJS.ReadableStream = isGzip
    ? src.pipe(zlib.createGunzip())
    : isZstd
      ? src.pipe((zlib as unknown as { createZstdDecompress: () => NodeJS.ReadWriteStream }).createZstdDecompress())
      : src
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let done = false
    const finish = () => {
      if (done) return
      done = true
      src.destroy()
      if (stream !== src) (stream as unknown as { destroy?: () => void }).destroy?.()
      resolve(Buffer.concat(chunks))
    }
    stream.on('data', (c: Buffer) => {
      chunks.push(c)
      total += c.length
      if (total >= READ_LIMIT) finish()
    })
    stream.on('end', finish)
    stream.on('error', (e: Error) => (chunks.length ? finish() : reject(e)))
  })
}

export interface BlendPreview {
  header: BlendHeader | null
  png: Buffer | null
  width: number
  height: number
}

export async function readBlendPreview(file: string): Promise<BlendPreview> {
  const b = await readHead(file)
  const h = parseBlendHeader(b)
  if (!h) return { header: null, png: null, width: 0, height: 0 }
  const le = h.littleEndian
  const i32 = (o: number) => (le ? b.readInt32LE(o) : b.readInt32BE(o))
  const i64 = (o: number) => Number(le ? b.readBigInt64LE(o) : b.readBigInt64BE(o))

  let off = h.headerSize
  for (let n = 0; n < 16 && off + 8 < b.length; n++) {
    const code = b.toString('latin1', off, off + 4)
    let len: number
    let headLen: number
    if (h.large) {
      // code(4) sdna(4) old(8) len(8) nr(8)
      headLen = 32
      if (off + headLen > b.length) break
      len = i64(off + 16)
    } else {
      // code(4) len(4) old(ptr) sdna(4) nr(4)
      headLen = 16 + h.pointerSize
      if (off + headLen > b.length) break
      len = i32(off + 4)
    }
    const data = off + headLen
    if (code === 'TEST') {
      if (data + 8 > b.length) break
      const w = i32(data)
      const ht = i32(data + 4)
      const px = data + 8
      if (w <= 0 || ht <= 0 || w > 2048 || ht > 2048 || px + w * ht * 4 > b.length) break
      const png = new PNG({ width: w, height: ht })
      // Blender stores rows bottom-up.
      for (let y = 0; y < ht; y++) {
        const srcRow = px + (ht - 1 - y) * w * 4
        b.copy(png.data, y * w * 4, srcRow, srcRow + w * 4)
      }
      return { header: h, png: PNG.sync.write(png), width: w, height: ht }
    }
    if (code === 'ENDB' || len < 0) break
    off = data + len
  }
  return { header: h, png: null, width: 0, height: 0 }
}
