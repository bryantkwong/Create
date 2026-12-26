import fs from 'node:fs'
import { readBlendPreview } from './blend.ts'
import { classify } from './classify.ts'
import { isThreeMfImage } from './thumbs.ts'
import type { InspectResult } from './types.ts'
import { listZip, readZipEntry } from './zip.ts'

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([\w:-]+)\s*=\s*"([^"]*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(tag))) out[m[1]] = m[2]
  return out
}

function parsePlateBlock(block: string) {
  const meta: Record<string, string> = {}
  for (const m of block.matchAll(/<metadata\s+([^>]*)\/?>/g)) {
    const a = attrs(m[1])
    if (a.key) meta[a.key] = a.value
  }
  const filaments = [...block.matchAll(/<filament\s+([^>]*)\/?>/g)].map((m) => {
    const a = attrs(m[1])
    return { id: a.id ?? null, type: a.type, color: a.color, usedG: Number(a.used_g), usedM: Number(a.used_m) }
  })
  const warnings = [...block.matchAll(/<warning\s+([^>]*)\/?>/g)].map((m) => {
    const a = attrs(m[1])
    return { msg: a.msg, level: Number(a.level) }
  })
  const objects = [...block.matchAll(/<object\s+([^>]*)\/?>/g)].map((m) => attrs(m[1]).name).filter(Boolean)
  return {
    index: meta.index ? Number(meta.index) : 1,
    predictionSeconds: meta.prediction ? Number(meta.prediction) : null,
    weightG: meta.weight ? Number(meta.weight) : null,
    nozzle: meta.nozzle_diameters ?? null,
    supportUsed: meta.support_used === 'true',
    filaments,
    warnings,
    objects,
  }
}

function parseSliceInfo(xml: string) {
  const plateBlocks = [...xml.matchAll(/<plate>([\s\S]*?)<\/plate>/g)].map((m) => parsePlateBlock(m[1]))
  const plates = plateBlocks.length ? plateBlocks : [parsePlateBlock(xml)]
  const client = xml.match(/X-BBL-Client-Version"\s+value="([^"]+)"/)?.[1] ?? null
  const totalSec = plates.every((p) => p.predictionSeconds == null)
    ? null
    : plates.reduce((acc, p) => acc + (p.predictionSeconds ?? 0), 0)
  const totalG = plates.every((p) => p.weightG == null)
    ? null
    : plates.reduce((acc, p) => acc + (p.weightG ?? 0), 0)
  // Aggregate filaments by (id/color/type) across all plates
  const filMap = new Map<string, { type: string; color: string; usedG: number; usedM: number }>()
  for (const p of plates) {
    for (const f of p.filaments) {
      const k = `${f.id ?? ''}:${f.type}:${f.color}`
      const cur = filMap.get(k) ?? { type: f.type, color: f.color, usedG: 0, usedM: 0 }
      cur.usedG += Number.isFinite(f.usedG) ? f.usedG : 0
      cur.usedM += Number.isFinite(f.usedM) ? f.usedM : 0
      filMap.set(k, cur)
    }
  }
  return {
    predictionSeconds: totalSec,
    weightG: totalG,
    nozzle: plates[0]?.nozzle ?? null,
    supportUsed: plates.some((p) => p.supportUsed),
    filaments: [...filMap.values()],
    warnings: plates.flatMap((p) => p.warnings),
    objects: plates.flatMap((p) => p.objects),
    slicerVersion: client,
    plates,
  }
}

function parseModelSettings(xml: string) {
  const objMeta = new Map<string, Record<string, string>>()
  for (const m of xml.matchAll(/<object\s+([^>]*)>([\s\S]*?)<\/object>/g)) {
    const id = attrs(m[1]).id
    if (!id) continue
    // Capture object-level <metadata> tags before the nested <part> block
    const head = m[2].split(/<part\b/)[0] ?? m[2]
    const meta: Record<string, string> = {}
    for (const mm of head.matchAll(/<metadata\s+([^>]*)\/?>/g)) {
      const a = attrs(mm[1])
      if (a.key) meta[a.key] = a.value
    }
    objMeta.set(id, meta)
  }
  const plates = new Map<number, { name: string | null; overrides: Record<string, string>; extruder: string | null }>()
  for (const m of xml.matchAll(/<plate>([\s\S]*?)<\/plate>/g)) {
    const body = m[1]
    const head = body.split(/<model_instance\b/)[0] ?? body
    const pmeta: Record<string, string> = {}
    for (const mm of head.matchAll(/<metadata\s+([^>]*)\/?>/g)) {
      const a = attrs(mm[1])
      if (a.key) pmeta[a.key] = a.value
    }
    const idx = Number(pmeta.plater_id ?? 0)
    if (!idx) continue
    const objIds: string[] = []
    for (const im of body.matchAll(/<model_instance>([\s\S]*?)<\/model_instance>/g)) {
      for (const mm of im[1].matchAll(/<metadata\s+([^>]*)\/?>/g)) {
        const a = attrs(mm[1])
        if (a.key === 'object_id' && a.value) objIds.push(a.value)
      }
    }
    const overrides: Record<string, string> = {}
    let extruder: string | null = null
    for (const oid of objIds) {
      const om = objMeta.get(oid)
      if (!om) continue
      if (om.extruder && !extruder) extruder = om.extruder
      for (const k of SETTINGS_KEYS) {
        if (k in om && !(k in overrides)) overrides[k] = om[k]
      }
    }
    plates.set(idx, { name: pmeta.plater_name ?? null, overrides, extruder })
  }
  return plates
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
  const modelXml = names.has('Metadata/model_settings.config')
    ? (await readZipEntry(abs, 'Metadata/model_settings.config'))?.toString('utf8')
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
  const parsedSlice = sliceXml ? parseSliceInfo(sliceXml) : null
  const modelPlates = modelXml ? parseModelSettings(modelXml) : new Map()
  const plateDetails = []
  if (parsedSlice) {
    for (const sp of parsedSlice.plates) {
      const idx = sp.index
      const mp = modelPlates.get(idx)
      let pjson: unknown = null
      if (names.has(`Metadata/plate_${idx}.json`)) {
        try {
          pjson = JSON.parse((await readZipEntry(abs, `Metadata/plate_${idx}.json`))!.toString('utf8'))
        } catch {
          pjson = null
        }
      }
      const pimgs = [
        `Metadata/plate_${idx}.png`,
        `Metadata/top_${idx}.png`,
        `Metadata/pick_${idx}.png`,
        `Metadata/plate_no_light_${idx}.png`,
        `Metadata/plate_${idx}_small.png`,
      ].filter((n) => names.has(n))
      plateDetails.push({
        index: idx,
        name: mp?.name ?? `Plate ${idx}`,
        predictionSeconds: sp.predictionSeconds,
        weightG: sp.weightG,
        filaments: sp.filaments,
        warnings: sp.warnings,
        objects: sp.objects,
        overrides: mp?.overrides ?? {},
        extruder: mp?.extruder ?? null,
        plate: pjson,
        images: pimgs,
        hasGcode: names.has(`Metadata/plate_${idx}.gcode`),
      })
    }
  }
  const allImages = entries.map((e) => e.name).filter(isThreeMfImage)
  return {
    images: plateDetails[0]?.images?.length ? plateDetails[0].images : allImages,
    slice: parsedSlice
      ? {
          predictionSeconds: parsedSlice.predictionSeconds,
          weightG: parsedSlice.weightG,
          nozzle: parsedSlice.nozzle,
          supportUsed: parsedSlice.supportUsed,
          filaments: parsedSlice.filaments,
          warnings: parsedSlice.warnings,
          objects: parsedSlice.objects,
          slicerVersion: parsedSlice.slicerVersion,
        }
      : null,
    plates: plateDetails,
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
