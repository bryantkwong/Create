import yauzl from 'yauzl'

function open(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: false }, (err, zf) => (err || !zf ? reject(err) : resolve(zf)))
  })
}

export interface ZipEntryInfo {
  name: string
  size: number
  compressedSize: number
}

/** List entries by reading only the central directory. */
export async function listZip(file: string): Promise<ZipEntryInfo[]> {
  const zf = await open(file)
  try {
    return await new Promise((resolve, reject) => {
      const out: ZipEntryInfo[] = []
      zf.on('entry', (e: yauzl.Entry) => {
        out.push({ name: e.fileName, size: e.uncompressedSize, compressedSize: e.compressedSize })
        zf.readEntry()
      })
      zf.on('end', () => resolve(out))
      zf.on('error', reject)
      zf.readEntry()
    })
  } finally {
    zf.close()
  }
}

/**
 * Read one entry into memory without touching the rest of the archive.
 * Returns null if the entry is absent; throws if it exceeds maxBytes.
 */
export async function readZipEntry(file: string, wanted: string, maxBytes = 32 * 1024 * 1024): Promise<Buffer | null> {
  const zf = await open(file)
  try {
    const entry = await new Promise<yauzl.Entry | null>((resolve, reject) => {
      zf.on('entry', (e: yauzl.Entry) => {
        if (e.fileName === wanted) resolve(e)
        else zf.readEntry()
      })
      zf.on('end', () => resolve(null))
      zf.on('error', reject)
      zf.readEntry()
    })
    if (!entry) return null
    if (entry.uncompressedSize > maxBytes) throw new Error(`Zip entry ${wanted} is too large`)
    return await new Promise<Buffer>((resolve, reject) => {
      zf.openReadStream(entry, (err, stream) => {
        if (err || !stream) return reject(err)
        const chunks: Buffer[] = []
        stream.on('data', (c: Buffer) => chunks.push(c))
        stream.on('end', () => resolve(Buffer.concat(chunks)))
        stream.on('error', reject)
      })
    })
  } finally {
    zf.close()
  }
}
