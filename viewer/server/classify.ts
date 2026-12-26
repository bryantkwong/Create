import type { FileKind } from './types.ts'

const KINDS: Record<string, FileKind> = {
  md: 'markdown',
  markdown: 'markdown',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  avif: 'image',
  svg: 'image',
  bmp: 'image',
  stl: 'stl',
  glb: 'gltf',
  gltf: 'gltf',
  '3mf': '3mf',
  sc: 'sc',
  blend: 'blend',
  py: 'code',
  js: 'code',
  ts: 'code',
  sh: 'code',
  toml: 'code',
  ini: 'code',
  cfg: 'code',
  config: 'code',
  xml: 'code',
  yaml: 'code',
  yml: 'code',
  gcode: 'text',
  json: 'json',
  txt: 'text',
  csv: 'text',
  log: 'text',
  mp4: 'video',
  mov: 'video',
  webm: 'video',
  m4v: 'video',
  mp3: 'audio',
  wav: 'audio',
  m4a: 'audio',
  aac: 'audio',
  flac: 'audio',
  ogg: 'audio',
  pdf: 'pdf',
}

export function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i <= 0 ? '' : name.slice(i + 1).toLowerCase()
}

export function classify(name: string): FileKind {
  return KINDS[extOf(name)] ?? 'other'
}

const HIDDEN_NAMES = new Set(['.gitkeep', '.DS_Store', 'Thumbs.db'])

export function isHidden(name: string, relPath = ''): boolean {
  if (HIDDEN_NAMES.has(name)) return true
  if (/\.blend\d+$/.test(name)) return true // Blender backups (.blend1, .blend2)
  if (/\.(pyc|autosave|tmp)$/.test(name)) return true
  if (/(^|\/)(__pycache__|cache|proxies)\//.test(relPath)) return true
  return false
}

export function hasThumb(kind: FileKind): boolean {
  return kind === 'image' || kind === 'sc' || kind === '3mf' || kind === 'blend'
}

export const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
  json: 'application/json; charset=utf-8',
  stl: 'model/stl',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  '3mf': 'model/3mf',
}

export function mimeOf(name: string, kind: FileKind): string {
  const ext = extOf(name)
  if (MIME[ext]) return MIME[ext]
  if (kind === 'markdown' || kind === 'code' || kind === 'text') return 'text/plain; charset=utf-8'
  return 'application/octet-stream'
}

/** Natural sort for revision ids like v001, v010. */
export function compareRevisionIds(a: string, b: string): number {
  const na = Number(a.replace(/\D/g, '')) || 0
  const nb = Number(b.replace(/\D/g, '')) || 0
  return na - nb || a.localeCompare(b)
}
