import * as THREE from 'three'

export type Vec3 = [number, number, number]

/** A spot on a model, in the file's own coordinates. */
export interface Spot {
  point: Vec3
  normal: Vec3
  part: string | null
}

/** What pins and picking need from a 3D view. The part viewer and the scene viewer both offer one. */
export interface Stage {
  units: 'mm' | 'm'
  /** The spot under a place on the page. `snap` prefers a corner of the mesh when one is close. */
  pick: (x: number, y: number, snap?: boolean) => Spot | null
  /** Where a spot is in the view, in CSS pixels, and whether its surface faces the camera. */
  project: (spot: Spot) => { x: number; y: number; facing: boolean } | null
  /** Called after every drawn frame. Returns the way to stop. */
  onDraw: (f: () => void) => () => void
  /** Called for a click that was not a drag. */
  onClick: (f: (x: number, y: number) => void) => () => void
  /** The view as a small JPEG, with a ring around the spot. */
  picture: (spot: Spot) => string
}

export function createStage(o: {
  units: Stage['units']
  renderer: THREE.WebGLRenderer
  camera: THREE.Camera
  draw: () => void
  targets: () => THREE.Object3D[]
  /** Moves between where a part is shown and where it is in the file. */
  shift: (part: string | null) => THREE.Vector3
  partOf: (object: THREE.Object3D) => string | null
  /** Places hidden by a section cut can't be picked. */
  hidden?: (world: THREE.Vector3) => boolean
}): { stage: Stage; drawn: () => void; dispose: () => void } {
  const el = o.renderer.domElement
  const draws = new Set<() => void>()
  const clicks = new Set<(x: number, y: number) => void>()
  const ray = new THREE.Raycaster()
  const screen = (world: THREE.Vector3) => {
    const v = world.clone().project(o.camera)
    return { x: ((v.x + 1) / 2) * el.clientWidth, y: ((1 - v.y) / 2) * el.clientHeight, z: v.z }
  }
  let down: { x: number; y: number } | null = null
  const onDown = (e: PointerEvent) => {
    down = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY } : null
  }
  const onUp = (e: PointerEvent) => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) clicks.forEach((f) => f(e.clientX, e.clientY))
    down = null
  }
  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointerup', onUp)

  const project: Stage['project'] = ({ point, normal, part }) => {
    const world = new THREE.Vector3(...point).add(o.shift(part))
    const s = screen(world)
    if (s.z > 1) return null
    return { x: s.x, y: s.y, facing: o.camera.position.clone().sub(world).dot(new THREE.Vector3(...normal)) > 0 && !o.hidden?.(world) }
  }
  const stage: Stage = {
    units: o.units,
    pick: (x, y, snap) => {
      const r = el.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), o.camera)
      const hit = ray.intersectObjects(o.targets(), false).find((h) => h.face && !o.hidden?.(h.point))
      if (!hit?.face) return null
      const world = hit.point.clone()
      const mesh = hit.object as THREE.Mesh
      if (snap) {
        const pos = mesh.geometry.getAttribute('position')
        let best = 12
        for (const i of [hit.face.a, hit.face.b, hit.face.c]) {
          const corner = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
          const s = screen(corner)
          const d = Math.hypot(s.x - (x - r.left), s.y - (y - r.top))
          if (d < best && !o.hidden?.(corner)) {
            best = d
            world.copy(corner)
          }
        }
      }
      const part = o.partOf(hit.object)
      const normal = hit.face.normal.clone().transformDirection(mesh.matrixWorld)
      return { point: world.sub(o.shift(part)).toArray() as Vec3, normal: normal.toArray() as Vec3, part }
    },
    project,
    onDraw: (f) => (draws.add(f), () => void draws.delete(f)),
    onClick: (f) => (clicks.add(f), () => void clicks.delete(f)),
    picture: (spot) => {
      o.draw()
      const k = Math.min(1, 1200 / el.width)
      const c = document.createElement('canvas')
      c.width = Math.round(el.width * k)
      c.height = Math.round(el.height * k)
      const g = c.getContext('2d')!
      g.fillStyle = '#e5e5e5'
      g.fillRect(0, 0, c.width, c.height)
      g.drawImage(el, 0, 0, c.width, c.height)
      const at = project(spot)
      if (at) {
        const s = c.width / el.clientWidth
        for (const [color, width] of [['#fff', 7], ['#dc2626', 3.5]] as const) {
          g.strokeStyle = color
          g.lineWidth = width
          g.beginPath()
          g.arc(at.x * s, at.y * s, 16, 0, Math.PI * 2)
          g.stroke()
        }
      }
      return c.toDataURL('image/jpeg', 0.85)
    },
  }
  return {
    stage,
    drawn: () => draws.forEach((f) => f()),
    dispose: () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      draws.clear()
      clicks.clear()
    },
  }
}
