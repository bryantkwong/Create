import fs from 'node:fs'
import { readBlendPreview } from './blend.ts'
import { classify } from './classify.ts'
import { THREEMF_IMAGES } from './thumbs.ts'
import type { InspectResult } from './types.ts'
import { listZip, readZipEntry } from './zip.ts'

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([\w:-]+)\s*=\s*"([^"]*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(tag))) out[m[1]] = m[2]
  return out
}

function parseSliceInfo(xml: string) {
  const meta: Record<string, string> = {}
  for (const m of xml.matchAll(/<metadata\s+([^>]*)\/?>/g)) {
    const a = attrs(m[1])
    if (a.key) meta[a.key] = a.value
  }
  const filaments = [...xml.matchAll(/<filament\s+([^>]*)\/?>/g)].map((m) => {
    const a = attrs(m[1])
    return { type: a.type, color: a.color, usedG: Number(a.used_g), usedM: Number(a.used_m) }
  })
  const warnings = [...xml.matchAll(/<warning\s+([^>]*)\/?>/g)].map((m) => {
    const a = attrs(m[1])
    return { msg: a.msg, level: Number(a.level) }
  })
  const objects = [...xml.matchAll(/<object\s+([^>]*)\/?>/g)].map((m) => attrs(m[1]).name).filter(Boolean)
  const client = xml.match(/X-BBL-Client-Version"\s+value="([^"]+)"/)?.[1] ?? null
  return {
    predictionSeconds: meta.prediction ? Number(meta.prediction) : null,
    weightG: meta.weight ? Number(meta.weight) : null,
    nozzle: meta.nozzle_diameters ?? null,
    supportUsed: meta.support_used === 'true',
    filaments,
    warnings,
    objects,
    slicerVersion: client,
  }
}

const SETTINGS_KEYS = [
  'printer_settings_id',
  'print_settings_id',
  'filament_settings_id',
  'layer_height',
  'wall_loops',
  'sparse_infill_density',
  'sparse_infill_pattern',
  'top_shell_layers',
  'bottom_shell_layers',
  'enable_support',
  'support_type',
  'brim_type',
  'curr_bed_type',
  'nozzle_temperature',
  'hot_plate_temp',
  'textured_plate_temp',
]

async function inspect3mf(abs: string) {
  const entries = await listZip(abs)
  const names = new Set(entries.map((e) => e.name))
  const sliceXml = names.has('Metadata/slice_info.config')
    ? (await readZipEntry(abs, 'Metadata/slice_info.config'))?.toString('utf8')
    : null
  let settings: Record<string, unknown> | null = null
  if (names.has('Metadata/project_settings.config')) {
    try {
      const raw = JSON.parse((await readZipEntry(abs, 'Metadata/project_settings.config'))!.toString('utf8'))
      settings = {}
      for (const k of SETTINGS_KEYS) if (k in raw) settings[k] = raw[k]
    } catch {
      settings = null
    }
  }
  let plate: unknown = null
  if (names.has('Metadata/plate_1.json')) {
    try {
      plate = JSON.parse((await readZipEntry(abs, 'Metadata/plate_1.json'))!.toString('utf8'))
    } catch {
      plate = null
    }
  }
  return {
    images: THREEMF_IMAGES.filter((n) => names.has(n)),
    slice: sliceXml ? parseSliceInfo(sliceXml) : null,
    settings,
    plate,
    hasGcode: names.has('Metadata/plate_1.gcode'),
    entries: entries.map((e) => ({ name: e.name, size: e.size })),
  }
}

async function inspectSc(abs: string) {
  const entries = await listZip(abs)
  let doc: Record<string, unknown> | null = null
  try {
    const buf = await readZipEntry(abs, 'document.json', 16 * 1024 * 1024)
    doc = buf ? JSON.parse(buf.toString('utf8')) : null
  } catch {
    doc = null
  }
  let thumbMeta: Record<string, unknown> | null = null
  try {
    const t = await readZipEntry(abs, 'cache/thumbnail.json')
    thumbMeta = t ? JSON.parse(t.toString('utf8')) : null
  } catch {
    thumbMeta = null
  }
  const features = Array.isArray(doc?.features) ? (doc!.features as Record<string, unknown>[]) : []
  const params = Array.isArray(doc?.params) ? (doc!.params as Record<string, unknown>[]) : []
  const bodies = doc?.appearances && typeof doc.appearances === 'object'
    ? Object.keys(((doc.appearances as Record<string, unknown>).bodies as object) ?? {})
    : []
  return {
    name: doc?.name ?? null,
    format: doc?.format ?? null,
    units: doc?.units ?? null,
    app: thumbMeta?.app ?? null,
    hasThumbnail: entries.some((e) => e.name === 'cache/thumbnail.png'),
    params: params.map((p) => ({ name: p.name, expr: p.expr, unit: p.unit })),
    features: features.map((f) => ({
      id: f.id,
      name: f.name,
      type: f.type,
      operation: f.operation ?? null,
      suppressed: Boolean(f.suppressed),
    })),
    bodies,
    entries: entries.map((e) => ({ name: e.name, size: e.size })),
  }
}

async function inspectStl(abs: string, size: number) {
  const fd = await fs.promises.open(abs, 'r')
  try {
    const head = Buffer.alloc(Math.min(size, 512))
    await fd.read(head, 0, head.length, 0)
    const text = head.toString('latin1')
    if (size >= 84) {
      const tri = head.readUInt32LE(80)
      if (84 + tri * 50 === size) {
        return { format: 'binary', triangles: tri, header: text.slice(0, 80).replace(/\0+$/, '').trim() }
      }
    }
    if (/^\s*solid\b/.test(text)) {
      return { format: 'ascii', triangles: null, header: text.split('\n')[0].trim() }
    }
    return { format: 'unknown', triangles: null, header: null }
  } finally {
    await fd.close()
  }
}

export async function inspectFile(abs: string): Promise<InspectResult> {
  const kind = classify(abs)
  const st = fs.statSync(abs)
  switch (kind) {
    case '3mf':
      return { kind, ...(await inspect3mf(abs)) }
    case 'sc':
      return { kind, ...(await inspectSc(abs)) }
    case 'stl':
      return { kind, ...(await inspectStl(abs, st.size)) }
    case 'blend': {
      const p = await readBlendPreview(abs)
      return {
        kind,
        version: p.header?.version ?? null,
        pointerSize: p.header?.pointerSize ?? null,
        hasPreview: Boolean(p.png),
        previewSize: p.png ? [p.width, p.height] : null,
      }
    }
    default:
      return { kind }
  }
}
