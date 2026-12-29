import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { buildMesh, growRegion, type Mesh as Surface, type Region } from '@/lib/stress/mesh'
import type { Field } from '@/lib/stress/solve'
import { createStage, type Stage, type Vec3 } from './stage'

export interface PartInfo {
  triangles: number
  min: Vec3
  max: Vec3
}

export interface Section {
  axis: 0 | 1 | 2
  /** In the file's coordinates, mm. */
  at: number
  flip: boolean
}

export interface PartScene {
  stage: Stage
  info: PartInfo
  /** Corners of every triangle in the file's coordinates. */
  positions: Float32Array
  reset: () => void
  setWire: (on: boolean) => void
  setGrid: (on: boolean) => void
  setSection: (s: Section | null) => void
  setLine: (points: Vec3[]) => void
  setRegions: (r: { region: Region; color: string }[]) => void
  setArrow: (a: { at: Vec3; dir: Vec3 } | null) => void
  /** Colours by the share of the limit reached, where `top` gets the last colour, and bends by `bend` times the real movement. */
  setResult: (r: { field: Field; top: number; bend: number } | null) => void
  /** Labelled X, Y and Z arrows at the corner of the part. */
  setAxes: (on: boolean) => void
  /** The file axis that points most nearly down on the screen. */
  downOnScreen: () => Vec3
}

/** Viridis: even steps in lightness, readable with colour blindness. */
export const RAMP = ['#440154', '#472d7b', '#3b528b', '#2c728e', '#21918c', '#28ae80', '#5ec962', '#addc30', '#fde725']

/** One part on a plate: Z up, millimetres. The geometry keeps the file's coordinates; only its group is moved onto the plate. */
export function createPartScene(el: HTMLElement, o: { url: string; size: number; onProgress: (p: number) => void }) {
  let disposed = false
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(el.clientWidth, el.clientHeight)
  renderer.localClippingEnabled = true
  el.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(40, el.clientWidth / el.clientHeight, 0.1, 100000)
  camera.up.set(0, 0, 1)
  const key = new THREE.DirectionalLight(0xffffff, 1.8)
  const rim = new THREE.DirectionalLight(0xffffff, 0.6)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x666677, 1.6), key, rim)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true

  const group = new THREE.Group() // moves the file's coordinates onto the plate
  scene.add(group)
  const material = new THREE.MeshStandardMaterial({ color: 0xd98a3a, roughness: 0.55, metalness: 0.05 })
  const owned = new Set<{ dispose: () => void }>([material])
  const own = <T extends { dispose: () => void }>(x: T) => (owned.add(x), x)
  const drop = (x: { dispose: () => void } | null | undefined) => {
    if (x && owned.delete(x)) x.dispose()
  }

  // Draw only when something changed, so an idle page costs nothing.
  let raf = 0
  const draw = () => {
    key.position.copy(camera.position)
    renderer.render(scene, camera)
  }
  const loop = () => {
    raf = 0
    const moving = controls.update()
    draw()
    picking.drawn()
    if (moving) invalidate()
  }
  const invalidate = () => {
    if (!raf && !disposed) raf = requestAnimationFrame(loop)
  }
  const plane = new THREE.Plane()
  let section: Section | null = null
  let mesh: THREE.Mesh | null = null
  const picking = createStage({
    units: 'mm',
    renderer,
    camera,
    draw,
    targets: () => (mesh ? [mesh] : []),
    shift: () => group.position,
    partOf: () => null,
    hidden: (p) => section !== null && plane.distanceToPoint(p) < -1e-3,
  })
  controls.addEventListener('change', invalidate)
  invalidate()
  const ro = new ResizeObserver(() => {
    const w = el.clientWidth
    const h = el.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    invalidate()
  })
  ro.observe(el)
  const abort = new AbortController()

  const load = async (): Promise<PartScene | null> => {
    const r = await fetch(o.url, { signal: abort.signal })
    if (!r.ok || !r.body) throw new Error(`${r.status} ${r.statusText}`)
    const total = Number(r.headers.get('content-length')) || o.size
    const reader = r.body.getReader()
    const buf = new Uint8Array(total)
    let got = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (got + value.length > buf.length) throw new Error('File changed while loading')
      buf.set(value, got)
      got += value.length
      o.onProgress(got / total)
    }
    if (disposed) return null
    const geom = own(new STLLoader().parse(buf.buffer.slice(0, got)))
    geom.computeBoundingBox()
    if (!geom.getAttribute('normal')) geom.computeVertexNormals()
    const bb = geom.boundingBox!
    const size = bb.getSize(new THREE.Vector3())
    const center = bb.getCenter(new THREE.Vector3())
    // Sit the part on the plate, centred in XY
    group.position.set(-center.x, -center.y, -bb.min.z)
    mesh = new THREE.Mesh(geom, material)
    group.add(mesh)
    group.updateMatrixWorld(true)

    const span = Math.max(size.x, size.y, size.z)
    const g = Math.ceil((Math.max(size.x, size.y) * 1.6) / 10) * 10
    const grid = own(new THREE.GridHelper(g, Math.max(4, Math.round(g / 10)), 0x888888, 0x888888))
    grid.rotation.x = Math.PI / 2
    ;(grid.material as THREE.Material).opacity = 0.35
    ;(grid.material as THREE.Material).transparent = true
    scene.add(grid)

    const target = new THREE.Vector3(0, 0, size.z / 2)
    const dist = span * 1.9
    const home = new THREE.Vector3(dist * 0.75, -dist * 0.95, size.z / 2 + dist * 0.55)
    rim.position.set(-dist, dist, dist)
    camera.near = span / 1000
    camera.far = span * 100
    camera.updateProjectionMatrix()
    const reset = () => {
      camera.position.copy(home)
      controls.target.copy(target)
      controls.update()
      invalidate()
    }
    reset()

    // ---- section: the cut face is wherever a ray enters the part more often than it leaves
    const cut: THREE.Object3D[] = []
    let result: THREE.Mesh | null = null
    let capPlane: THREE.Mesh | null = null
    const count = (side: THREE.Side, op: THREE.StencilOp) => {
      const m = own(new THREE.MeshBasicMaterial({ side, colorWrite: false, depthWrite: false, depthTest: false, clippingPlanes: [plane] }))
      m.stencilWrite = true
      m.stencilFunc = THREE.AlwaysStencilFunc
      m.stencilFail = m.stencilZFail = m.stencilZPass = op
      const x = new THREE.Mesh(geom, m)
      x.renderOrder = 1
      return x
    }
    const applySection = () => {
      const planes = section ? [plane] : null
      for (const m of [material, result?.material as THREE.Material | undefined, ...marks.map((x) => x.material as THREE.Material)])
        if (m) {
          m.clippingPlanes = planes
          m.side = section ? THREE.DoubleSide : THREE.FrontSide
          m.needsUpdate = true
        }
      if (section && !cut.length) {
        const cap = own(new THREE.MeshStandardMaterial({ color: 0x9a5b1f, roughness: 0.8, side: THREE.DoubleSide }))
        cap.stencilWrite = true
        cap.stencilRef = 0
        cap.stencilFunc = THREE.NotEqualStencilFunc
        cap.stencilFail = cap.stencilZFail = cap.stencilZPass = THREE.ReplaceStencilOp
        capPlane = new THREE.Mesh(own(new THREE.PlaneGeometry(span * 4, span * 4)), cap)
        capPlane.renderOrder = 1.1
        capPlane.onAfterRender = (r) => r.clearStencil()
        cut.push(count(THREE.BackSide, THREE.IncrementWrapStencilOp), count(THREE.FrontSide, THREE.DecrementWrapStencilOp))
        group.add(...cut)
        scene.add(capPlane)
      }
      for (const c of cut) c.visible = Boolean(section) && !result
      if (capPlane && section) {
        plane.coplanarPoint(capPlane.position)
        capPlane.lookAt(capPlane.position.clone().add(plane.normal))
      }
      if (capPlane) capPlane.visible = Boolean(section) && !result // a coloured result shows its inside instead
      invalidate()
    }

    // ---- marked spots, measuring line, load arrow
    let marks: THREE.Mesh[] = []
    const line = new THREE.Line(own(new THREE.BufferGeometry()), own(new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false })))
    line.renderOrder = 5
    line.frustumCulled = false
    line.visible = false
    group.add(line)
    const arrow = own(new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), span * 0.3, 0xdc2626, span * 0.08, span * 0.05))
    arrow.visible = false
    group.add(arrow)
    const axes = new THREE.Group()
    axes.position.copy(bb.min).addScalar(-span * 0.06)
    axes.visible = false
    group.add(axes)
    ;(['X', 'Y', 'Z'] as const).forEach((name, i) => {
      const color = ['#dc2626', '#16a34a', '#2563eb'][i]
      const dir = new THREE.Vector3().setComponent(i, 1)
      const c = document.createElement('canvas')
      c.width = c.height = 64
      const g = c.getContext('2d')!
      g.font = 'bold 52px sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = color
      g.fillText(name, 32, 34)
      const map = own(new THREE.CanvasTexture(c))
      map.colorSpace = THREE.SRGBColorSpace
      const label = new THREE.Sprite(own(new THREE.SpriteMaterial({ map, sizeAttenuation: false })))
      label.scale.setScalar(0.028)
      label.position.copy(dir).multiplyScalar(span * 0.3)
      axes.add(own(new THREE.ArrowHelper(dir, new THREE.Vector3(), span * 0.25, color, span * 0.04, span * 0.025)), label)
    })
    let surface: Surface | null = null
    const positions = geom.getAttribute('position').array as Float32Array

    return {
      stage: picking.stage,
      info: { triangles: positions.length / 9, min: bb.min.toArray() as Vec3, max: bb.max.toArray() as Vec3 },
      positions,
      reset,
      setWire: (on) => {
        material.wireframe = on
        invalidate()
      },
      setGrid: (on) => {
        grid.visible = on
        invalidate()
      },
      setSection: (s) => {
        section = s
        if (s) {
          plane.normal.set(0, 0, 0).setComponent(s.axis, s.flip ? 1 : -1)
          const at = s.at + group.position.getComponent(s.axis)
          plane.constant = s.flip ? -at : at
        }
        applySection()
      },
      setLine: (points) => {
        line.visible = points.length === 2
        if (line.visible) line.geometry.setFromPoints(points.map((p) => new THREE.Vector3(...p)))
        invalidate()
      },
      setRegions: (regions) => {
        for (const m of marks) {
          group.remove(m)
          drop(m.geometry)
          drop(m.material as THREE.Material)
        }
        surface ??= regions.length ? buildMesh(positions.slice()) : null
        marks = regions.flatMap(({ region, color }) => {
          let list: Int32Array
          try {
            list = growRegion(surface!, region)
          } catch {
            return [] // a spot from a test on another shape of this part: running the test says so
          }
          const pos = new Float32Array(list.length * 9)
          list.forEach((t, i) => pos.set(positions.subarray(t * 9, t * 9 + 9), i * 9))
          const geometry = own(new THREE.BufferGeometry())
          geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
          const m = own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
          // Large triangles reach past the spot: draw only what lies inside it.
          const keep = new THREE.Vector3(1, 1, 1)
          if (region.band != null) keep.setComponent(region.band, 0)
          m.onBeforeCompile = (s) => {
            s.uniforms.spot = { value: new THREE.Vector4(...region.point, region.radius ?? 1e9) }
            s.uniforms.keep = { value: keep }
            s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;')
            s.fragmentShader = s.fragmentShader
              .replace('#include <common>', '#include <common>\nvarying vec3 vAt; uniform vec4 spot; uniform vec3 keep;')
              .replace('void main() {', 'void main() {\nif (length((vAt - spot.xyz) * keep) > spot.w) discard;')
          }
          const x = new THREE.Mesh(geometry, m)
          x.renderOrder = 2
          group.add(x)
          return [x]
        })
        applySection()
      },
      setArrow: (a) => {
        arrow.visible = Boolean(a)
        if (a) {
          const dir = new THREE.Vector3(...a.dir)
          arrow.setDirection(dir)
          arrow.position.set(...a.at).addScaledVector(dir, -span * 0.32)
        }
        invalidate()
      },
      setResult: (r) => {
        if (result) {
          group.remove(result)
          drop(result.geometry)
          drop(result.material as THREE.Material)
          result = null
        }
        mesh!.visible = !r
        if (r) {
          const { pos, move, load } = r.field
          const at = new Float32Array(pos.length)
          for (let i = 0; i < pos.length; i++) at[i] = pos[i] + move[i] * r.bend
          const stops = RAMP.map((c) => new THREE.Color(c)) // blended in linear light
          const color = new Float32Array(pos.length)
          const c = new THREE.Color()
          for (let v = 0; v < load.length; v++) {
            const x = Math.min(0.9999, Math.max(0, load[v] / r.top)) * (stops.length - 1)
            c.lerpColors(stops[Math.floor(x)], stops[Math.floor(x) + 1], x % 1).toArray(color, v * 3)
          }
          const geometry = own(new THREE.BufferGeometry())
          geometry.setAttribute('position', new THREE.BufferAttribute(at, 3))
          geometry.setAttribute('color', new THREE.BufferAttribute(color, 3))
          geometry.computeVertexNormals()
          result = new THREE.Mesh(geometry, own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })))
          group.add(result)
        }
        applySection()
      },
      setAxes: (on) => {
        axes.visible = on
        invalidate()
      },
      downOnScreen: () => {
        const d = new THREE.Vector3(0, -1, 0).applyQuaternion(camera.quaternion).toArray()
        const k = d.reduce((b, v, i) => (Math.abs(v) > Math.abs(d[b]) ? i : b), 0)
        return [0, 1, 2].map((i) => (i === k ? Math.sign(d[k]) : 0)) as Vec3
      },
    }
  }

  return {
    load,
    dispose: () => {
      disposed = true
      abort.abort()
      cancelAnimationFrame(raf)
      ro.disconnect()
      picking.dispose()
      controls.dispose()
      owned.forEach((x) => x.dispose())
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
