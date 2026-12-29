import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import { BoxIcon, CameraIcon, LampIcon, LockIcon, Maximize2Icon, MessageSquarePlusIcon, Rotate3dIcon, SlidersHorizontalIcon, SunIcon, UnfoldHorizontalIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SHOWCASE } from '@/lib/endpoints'
import { Notes } from './notes'
import { createStage, type Stage } from './stage'
import { usePreview } from '@/components/preview'
import { api, type FileEntry } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ColorWell, Slider, SoftboxControls } from './studio-controls'
import { BackdropLight, boxGlow, boxMatrix, initialLook, sameRig, type Baked, type Look, type PlacedBox } from './studio-light'

const CONFIRM_ABOVE = 80 * 1024 * 1024

/** Scene metadata written by tools/blend_web.py into the glTF scene extras (web_viewer). */
interface WebMeta {
  version: number
  source: string
  camera: string | null
  render: { width: number; height: number }
  color: { view_transform: string; look: string; exposure: number; gamma: number; lut?: Lut }
  world: { color: number[]; strength: number; environment: { file: string; rotation: number } | null }
  lights: Light[]
  backdrops: string[]
  /** Set when blend_web.py replaced the sweep with a closed round studio (centre in glTF Y-up). */
  studio?: { shape: 'round'; radius: number; height: number; centre: number[] } | null
}

interface Lut {
  size: number
  min_ev: number
  max_ev: number
  encoding: 'zlib-base64-rgb8'
  data: string
}

type Light = { name: string; color: number[]; position: number[]; direction: number[]; matrix: number[]; shadow: boolean } & (
  | { type: 'area'; width: number; height: number; radiance: number }
  | { type: 'point'; intensity: number; radius: number }
  | { type: 'spot'; intensity: number; angle: number; blend: number; radius: number }
  | { type: 'sun'; irradiance: number; angle: number }
)

interface Info {
  meta: WebMeta | null
  triangles: number
  size: [number, number, number]
  /** Named parts that can be pulled apart */
  parts: number
}

interface Controls {
  reset: () => void
  setLock: (on: boolean) => void
  setBackdrop: (on: boolean) => void
  setSoftboxes: (on: boolean) => void
  setSpin: (on: boolean) => void
  setSpeed: (rpm: number) => void
  /** Softboxes and backdrop colour. The object from onLook means "as in the file". */
  setLook: (look: Look) => void
  setExposure: (ev: number) => void
  /** 0: as built, 1: fully pulled apart. */
  setApart: (k: number) => void
}

const DEFAULT_RPM = 1.2
/** Changed looks by file, so the tile's look carries over to the full viewer. Gone on reload. */
const keptLooks = new Map<string, Look>()
const NEUTRAL_ROOM = '#2a2a2e'
/** Before the wall colour has been worked out, and for scenes without a baked backdrop. */
const PLAIN_WALL = '#cbc8c4'

const NOWHERE = new THREE.Vector3()

let rectLibReady = false

/**
 * glTF / GLB viewer. Files exported with tools/blend_web.py open as the Blender studio:
 * the render camera, area lights as RectAreaLights, the backdrop with baked Cycles lighting,
 * a light probe of that backdrop for reflections and bounce, and the scene's tone mapping and
 * exposure. Any other glTF opens in a neutral room environment. Loaded in its own chunk.
 */
export default function GltfViewer({ file, compact, embed }: { file: FileEntry; compact?: boolean; embed?: boolean }) {
  const [go, setGo] = useState(file.size <= CONFIRM_ABOVE)
  if (!go)
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-10 text-center">
        <Rotate3dIcon className="size-10 text-amber-500" strokeWidth={1.5} />
        <div className="font-medium">Large scene · {formatBytes(file.size)}</div>
        <p className="max-w-sm text-sm text-muted-foreground">Loading this scene downloads the full file and may take a few seconds.</p>
        <Button onClick={() => setGo(true)}>Load 3D scene</Button>
      </div>
    )
  return <Scene key={file.path} file={file} compact={compact} embed={embed} />
}

function Scene({ file, compact, embed }: { file: FileEntry; compact?: boolean; embed?: boolean }) {
  const mount = useRef<HTMLDivElement>(null)
  const ctl = useRef<Controls | null>(null)
  const [progress, setProgress] = useState(0)
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [lock, setLock] = useState(true)
  const [backdrop, setBackdrop] = useState(true)
  const [softboxes, setSoftboxes] = useState(false)
  const [spin, setSpin] = useState(false)
  const [rpm, setRpm] = useState(DEFAULT_RPM)
  const [ev, setEv] = useState(0)
  const [fileLook, setFileLook] = useState<Look | null>(null)
  const [look, setLook] = useState<Look | null>(null)
  const [wallColor, setWallColor] = useState(PLAIN_WALL)
  const [panel, setPanel] = useState(false) // embedded tile: controls on demand
  const [stage, setStage] = useState<Stage | null>(null)
  const [noting, setNoting] = useState(false)
  const [apart, setApart] = useState(0)
  const tools = !embed && !SHOWCASE
  const { open } = usePreview()

  useEffect(() => {
    const el = mount.current!
    let disposed = false
    if (!rectLibReady) {
      RectAreaLightUniformsLib.init()
      rectLibReady = true
    }
    // high-performance: laptops with two GPUs use the fast one.
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    const sharp = isSoftwareGpu(renderer) ? 1 : Math.min(window.devicePixelRatio, 2)
    renderer.setPixelRatio(sharp)
    renderer.setSize(el.clientWidth, el.clientHeight)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.VSMShadowMap
    renderer.shadowMap.autoUpdate = false // nothing in the scene moves: shadows are drawn once, after loading
    el.appendChild(renderer.domElement)
    // Embedded in a page: the wheel scrolls the page; pinch (ctrl + wheel) still zooms.
    const passWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) e.stopPropagation()
    }
    if (embed) el.addEventListener('wheel', passWheel, { capture: true })

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x202022)
    const camera = new THREE.PerspectiveCamera(35, el.clientWidth / el.clientHeight, 0.01, 1000)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.autoRotateSpeed = DEFAULT_RPM // three.js counts in turns per minute

    const owned: { dispose: () => void }[] = []
    let backdropObjs: THREE.Object3D[] = []
    const softboxObjs: Softbox3D[] = []
    const areaLights: THREE.RectAreaLight[] = []
    let showBoxes = false
    let showBackdrop = true
    let look: Look | null = null
    let applyLook: ((final: boolean) => boolean) | null = null
    let lookState: 'done' | 'changed' | 'rough' = 'done'
    let settle = 0
    let round = false // closed 360° studio: orbit all the way around
    let maxInRoom = Infinity
    let maxFree = Infinity
    let baseExposure = 1
    let renderAspect = 0
    let baseFov = 35
    let home: { pos: THREE.Vector3; quat: THREE.Quaternion; target: THREE.Vector3; azimuth: number } | null = null
    let lockOn = true

    const fitFov = () => {
      const aspect = el.clientWidth / Math.max(1, el.clientHeight)
      // Keep the render's horizontal framing when the viewer is narrower than the render.
      if (renderAspect && aspect < renderAspect) {
        const h = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov) / 2) * renderAspect)
        camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(h / 2) / aspect))
      } else camera.fov = baseFov
      camera.aspect = aspect
      camera.updateProjectionMatrix()
    }
    const applyLock = () => {
      if (!home) return
      // A one-sided sweep: ±45° around the render camera keeps it behind the subject.
      // A round studio surrounds the subject, so only the floor and the walls bound the camera.
      const span = 0.8
      const limitAzimuth = lockOn && !round
      controls.minAzimuthAngle = limitAzimuth ? home.azimuth - span : -Infinity
      controls.maxAzimuthAngle = limitAzimuth ? home.azimuth + span : Infinity
      controls.maxPolarAngle = lockOn ? THREE.MathUtils.degToRad(86) : Math.PI
      controls.maxDistance = lockOn ? Math.min(maxFree, maxInRoom) : maxFree * 2
    }
    const reset = () => {
      if (!home) return
      camera.position.copy(home.pos)
      camera.quaternion.copy(home.quat)
      controls.target.copy(home.target)
      controls.update()
      invalidate()
    }
    ctl.current = {
      reset,
      setLock: (on) => {
        lockOn = on
        applyLock()
        invalidate()
      },
      setBackdrop: (on) => {
        showBackdrop = on
        backdropObjs.forEach((o) => (o.visible = on))
        lookState = 'changed'
        invalidate()
      },
      setSoftboxes: (on) => {
        showBoxes = on
        lookState = 'changed'
        invalidate()
      },
      setSpin: (on) => {
        controls.autoRotate = on
        invalidate()
      },
      setSpeed: (rpm) => {
        controls.autoRotateSpeed = rpm
      },
      setLook: (l) => {
        look = l
        lookState = 'changed'
        invalidate()
      },
      setApart: (k) => {
        for (const p of pieces) {
          p.now.copy(p.way).multiplyScalar(k)
          const world = p.rest.clone().add(p.now)
          p.mesh.position.copy(p.mesh.parent ? p.mesh.parent.worldToLocal(world) : world)
          p.mesh.updateMatrixWorld(true)
        }
        renderer.shadowMap.needsUpdate = true
        invalidate()
      },
      setExposure: (e) => {
        renderer.toneMappingExposure = baseExposure * 2 ** e
        if (grade) grade.exposure = renderer.toneMappingExposure
        invalidate()
      },
    }

    let grade: Grade | null = null
    const draw = () => (grade ? grade.render(scene, camera) : renderer.render(scene, camera))
    // Named parts that can be pulled apart, each with its rest place and the way it moves
    let pieces: { mesh: THREE.Mesh; rest: THREE.Vector3; way: THREE.Vector3; now: THREE.Vector3 }[] = []
    let targets: THREE.Mesh[] = []
    const picking = createStage({
      units: 'm',
      renderer,
      camera,
      draw,
      targets: () => targets,
      shift: (part) => pieces.find((p) => p.mesh.name === part)?.now ?? NOWHERE,
      partOf: (o) => o.name || null,
    })
    // Draw only when something changed: an idle scene costs nothing. While the view moves on a slow
    // machine the resolution steps down to hold the frame rate, then one sharp frame follows at rest.
    let raf = 0
    let last = 0
    let slow = 0
    let motion = 1 // resolution factor while moving
    let onScreen = true
    const setScale = (k: number) => {
      const ratio = sharp * k
      if (renderer.getPixelRatio() === ratio) return
      renderer.setPixelRatio(ratio)
      grade?.setSize(el.clientWidth, el.clientHeight)
    }
    const loop = (now: number) => {
      raf = 0
      // Real elapsed time keeps the turntable speed the same on 60 and 120 Hz displays.
      const moving = controls.update(last ? Math.min((now - last) / 1000, 0.1) : 1 / 60) || controls.autoRotate
      const relit = lookState !== 'done' && applyLook !== null
      if (moving && last && !relit) {
        // Average over about 10 frames; ignore gaps from a hidden tab.
        const ms = now - last
        if (ms < 250) slow = slow * 0.9 + (ms > 24 ? 0.1 : 0)
        if (slow > 0.6 && motion > 0.5) {
          motion = Math.max(0.5, motion - 0.25)
          slow = 0
        }
      }
      last = moving ? now : 0
      setScale(moving ? motion : 1)
      if (relit) {
        // While a slider moves, shadows use few samples; the full set follows once it rests.
        const final = lookState === 'rough' && now >= settle
        if (lookState === 'changed' || final) {
          if (lookState === 'changed') settle = now + 180
          lookState = applyLook!(final) ? 'done' : 'rough'
        }
        if (lookState !== 'done') invalidate()
      }
      draw()
      picking.drawn()
      if (moving) invalidate()
    }
    const invalidate = () => {
      if (!raf && !disposed && onScreen) raf = requestAnimationFrame(loop)
    }
    controls.addEventListener('change', invalidate)
    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting
      if (onScreen) invalidate()
    })
    io.observe(el)
    invalidate()

    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || !h) return
      renderer.setSize(w, h)
      grade?.setSize(w, h)
      fitFov()
      invalidate()
    })
    ro.observe(el)

    const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1)
    const abort = new AbortController()
    ;(async () => {
      try {
        const buf = await download(api.raw(file.path), file.size, abort.signal, setProgress)
        if (disposed) return
        const draco = new DRACOLoader().setDecoderPath('/draco/')
        owned.push(draco)
        const loader = new GLTFLoader().setDRACOLoader(draco)
        const gltf: GLTF = await loader.parseAsync(buf, '')
        if (disposed) return
        const root = gltf.scene
        scene.add(root)
        root.updateMatrixWorld(true)
        owned.push({ dispose: () => disposeTree(root) })

        const raw = root.userData?.web_viewer
        const meta: WebMeta | null = typeof raw === 'string' ? JSON.parse(raw) : null
        const backdropNames = new Set(meta?.backdrops ?? [])

        // Split backdrop (baked, unlit) from subject, and count the subject.
        const subjectBox = new THREE.Box3()
        const subjectMeshes: THREE.Mesh[] = []
        let triangles = 0
        root.traverse((o) => {
          const mesh = o as THREE.Mesh
          if (!mesh.isMesh) return
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          const baked = mats.some((m) => m.userData?.web_baked)
          const isBackdrop = baked || backdropNames.has(mesh.name) || o.userData?.web_backdrop
          if (baked) {
            mesh.material = mats.map((m) => {
              const s = Number(m.userData.web_bake_scale) || 1
              const map = (m as THREE.MeshStandardMaterial).map
              const basic = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(s, s, s) })
              m.dispose()
              return basic
            })
            if (mats.length === 1) mesh.material = (mesh.material as THREE.Material[])[0]
          }
          if (isBackdrop) {
            backdropObjs.push(mesh)
            return
          }
          mesh.castShadow = true
          mesh.receiveShadow = true
          subjectBox.expandByObject(mesh)
          subjectMeshes.push(mesh)
          const g = mesh.geometry
          triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3
        })
        const box = subjectBox.isEmpty() ? new THREE.Box3().setFromObject(root) : subjectBox
        const size = box.getSize(new THREE.Vector3())
        const center = box.getCenter(new THREE.Vector3())
        const radius = Math.max(size.length() / 2, 1e-3)
        targets = subjectMeshes
        const loose = subjectMeshes.filter((m) => m.name && !/^(shelf|wall|floor|camera)$/i.test(m.name))
        const middle = loose.reduce((b, m) => b.expandByObject(m), new THREE.Box3()).getCenter(new THREE.Vector3())
        pieces = loose.map((mesh) => ({
          mesh,
          rest: mesh.getWorldPosition(new THREE.Vector3()),
          way: new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3()).sub(middle).multiplyScalar(1.5),
          now: new THREE.Vector3(),
        }))

        // Colour management
        const vt = meta?.color.view_transform ?? ''
        renderer.toneMapping = !meta
          ? THREE.NeutralToneMapping
          : /agx/i.test(vt)
            ? THREE.AgXToneMapping
            : /neutral/i.test(vt)
              ? THREE.NeutralToneMapping
              : /filmic/i.test(vt)
                ? THREE.ACESFilmicToneMapping
                : THREE.NoToneMapping
        baseExposure = meta ? 2 ** meta.color.exposure : 1
        renderer.toneMappingExposure = baseExposure
        if (meta?.color.lut) {
          // Blender's own view transform and look, captured by blend_web.py: exact display colours.
          grade = new Grade(renderer, await decodeLut(meta.color.lut), meta.color.lut)
          grade.exposure = baseExposure
          grade.setSize(el.clientWidth, el.clientHeight)
          owned.push(grade)
          if (disposed) return
        }

        const pmrem = new THREE.PMREMGenerator(renderer)
        owned.push(pmrem)
        if (meta) {
          for (const l of meta.lights) {
            if (l.type === 'area') continue // softboxes: placed by applyLook
            scene.add(makeLight(l, radius))
          }
          round = meta.studio?.shape === 'round'
          const w = meta.world
          const worldColor = new THREE.Color().setRGB(w.color[0], w.color[1], w.color[2]).multiplyScalar(w.strength)
          let envTex: THREE.Texture | null = null
          if (w.environment) {
            const url = api.raw(dirOf(file.path) + w.environment.file)
            envTex = w.environment.file.endsWith('.exr') ? await new EXRLoader().loadAsync(url) : await new HDRLoader().loadAsync(url)
            envTex.mapping = THREE.EquirectangularReflectionMapping
            owned.push(envTex)
            scene.background = envTex
            scene.backgroundIntensity = w.strength
            scene.backgroundRotation.set(0, w.environment.rotation, 0)
          } else scene.background = worldColor

          // Light probe at the subject: the baked backdrop plus the world, subject hidden.
          // Direct light comes from the RectAreaLights, so the probe carries bounce and reflections only.
          const world = scene.background
          const probe = new THREE.Scene()
          const probeMeshes: { from: THREE.Mesh; mesh: THREE.Mesh }[] = []
          probe.background = envTex ?? worldColor
          probe.backgroundIntensity = w.strength
          probe.backgroundRotation.set(0, w.environment?.rotation ?? 0, 0)
          for (const b of backdropObjs) {
            const m = b as THREE.Mesh
            const c = new THREE.Mesh(m.geometry, m.material)
            m.matrixWorld.decompose(c.position, c.quaternion, c.scale)
            probe.add(c)
            probeMeshes.push({ from: m, mesh: c })
          }
          const shoot = () => pmrem.fromScene(probe, 0, radius * 0.05, radius * 500, { position: center })
          const env = shoot()
          owned.push(env)
          scene.environment = env.texture

          // The camera's azimuth is the zero for softbox angles.
          const cam = (meta.camera && gltf.cameras.find((c) => c.name === meta.camera)) || gltf.cameras[0]
          const eye = cam ? cam.getWorldPosition(new THREE.Vector3()).sub(center) : new THREE.Vector3(0.6, 0, 1)
          const azimuth = Math.atan2(eye.x, eye.z)
          const areas = meta.lights.filter((l) => l.type === 'area')
          const original = initialLook(areas, center, azimuth)
          const backdropBox = new THREE.Box3()
          backdropObjs.forEach((o) => backdropBox.expandByObject(o))
          const floorY = backdropBox.isEmpty() ? box.min.y : backdropBox.min.y
          const place = (l: Look): PlacedBox[] =>
            l.boxes.slice(0, l.count).map((b) => ({ matrix: boxMatrix(b, l.rig, azimuth, floorY), size: b.size, glow: boxGlow(b, l.rigLevel) }))

          // Baked backdrops get live light once something changes; the rest are ordinary lit materials.
          const isWall = (o: THREE.Object3D) => {
            const s = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3())
            return Math.max(s.x, s.y, s.z) > radius * 4
          }
          const fileMaterials = new Map(backdropObjs.map((o) => [o, (o as THREE.Mesh).material]))
          const baked: Baked[] = []
          const plain: { material: THREE.MeshStandardMaterial; color: THREE.Color }[] = []
          for (const o of backdropObjs) {
            const material = fileMaterials.get(o)
            const wall = isWall(o)
            if (material instanceof THREE.MeshBasicMaterial && material.map) baked.push({ mesh: o as THREE.Mesh, map: material.map, scale: material.color.r, wall })
            else if (wall && material instanceof THREE.MeshStandardMaterial) plain.push({ material, color: material.color.clone() })
          }
          let live: BackdropLight | null = null
          let liveEnv: THREE.WebGLRenderTarget | null = null
          const goLive = () => {
            if (live || !baked.length) return live
            const s = backdropBox.getSize(new THREE.Vector3())
            const r = meta.studio?.radius
            const area = r ? 2 * Math.PI * r * (r + meta.studio!.height) : 2 * (s.x * s.z + s.x * s.y)
            const l = new BackdropLight(renderer, baked, subjectMeshes, place(original), area, round)
            owned.push(l)
            setWallColor(l.wallColor)
            live = l
            return l
          }
          owned.push({ dispose: () => liveEnv?.dispose() })
          applyLook = (final) => {
            const l = look ?? original
            const placed = place(l)
            while (areaLights.length < placed.length) {
              const light = new THREE.RectAreaLight()
              const box = makeSoftbox()
              areaLights.push(light)
              softboxObjs.push(box)
              scene.add(light, box.group)
            }
            areaLights.forEach((light, i) => {
              const p = placed[i]
              light.visible = Boolean(p)
              softboxObjs[i].group.visible = Boolean(p) && showBoxes
              if (!p) return
              p.matrix.decompose(light.position, light.quaternion, light.scale)
              ;[light.width, light.height] = p.size
              light.color.copy(p.glow)
              light.intensity = 1
              softboxObjs[i].place(p)
            })
            scene.background = !showBackdrop && l.wall ? new THREE.Color(l.wall) : world
            for (const p of plain) {
              if (l.wall) p.material.color.set(l.wall)
              else p.material.color.copy(p.color)
            }
            const changed = l !== original
            const studio = changed ? goLive() : null
            const done = studio ? studio.update(placed, l.wall, final) : true
            for (const { mesh } of baked) mesh.material = studio?.materialFor(mesh) ?? fileMaterials.get(mesh)!
            const old = liveEnv
            liveEnv = null
            if (changed && backdropObjs.length) {
              for (const m of probeMeshes) m.mesh.material = m.from.material
              liveEnv = shoot()
            }
            scene.environment = (liveEnv ?? env).texture
            old?.dispose()
            return done
          }
          look = keptLooks.get(file.path) ?? original
          applyLook(true)
          setFileLook(original)
          setLook(look)
          if (!embed && !isSoftwareGpu(renderer)) {
            // Ready before the first drag, and the colour well shows the real wall colour.
            const t = window.setTimeout(() => !disposed && goLive(), 400)
            owned.push({ dispose: () => clearTimeout(t) })
          }
        } else {
          const env = pmrem.fromScene(new RoomEnvironment(), 0.04)
          owned.push(env)
          scene.environment = env.texture
          const plainLook: Look = { boxes: [], count: 0, rig: 0, rigLevel: 1, wall: null }
          look = keptLooks.get(file.path) ?? plainLook
          applyLook = () => {
            scene.background = new THREE.Color(look?.wall ?? NEUTRAL_ROOM)
            return true
          }
          applyLook(true)
          setWallColor(NEUTRAL_ROOM)
          setFileLook(plainLook)
          setLook(look)
        }

        // Camera: the Blender render camera when there is one, else a three-quarter view.
        const src = (meta?.camera && gltf.cameras.find((c) => c.name === meta.camera)) || gltf.cameras[0]
        const pos = new THREE.Vector3()
        const quat = new THREE.Quaternion()
        if (src instanceof THREE.PerspectiveCamera) {
          src.updateMatrixWorld(true)
          src.matrixWorld.decompose(pos, quat, new THREE.Vector3())
          baseFov = src.fov
          renderAspect = meta ? meta.render.width / meta.render.height : src.aspect
        } else {
          const d = radius / Math.tan(THREE.MathUtils.degToRad(baseFov / 2)) * 1.3
          pos.copy(center).add(new THREE.Vector3(0.6, 0.45, 1).normalize().multiplyScalar(d))
          quat.setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, center, new THREE.Vector3(0, 1, 0)))
        }
        // Orbit around the point on the camera's view ray nearest the subject's centre.
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat)
        const target = pos.clone().add(fwd.clone().multiplyScalar(Math.max(center.clone().sub(pos).dot(fwd), radius)))
        const offset = pos.clone().sub(target)
        home = { pos, quat, target, azimuth: Math.atan2(offset.x, offset.z) }
        const dist = offset.length()
        camera.near = Math.max(dist / 1000, 1e-4)
        camera.far = dist * 200
        controls.minDistance = radius * 0.9
        maxFree = dist * 2.5
        if (meta?.studio) {
          // Stay inside the round wall, clear of the cove, wherever the orbit goes.
          const c = new THREE.Vector3().fromArray(meta.studio.centre)
          const flat = Math.hypot(target.x - c.x, target.z - c.z)
          maxInRoom = Math.max(dist, meta.studio.radius * 0.78 - flat)
        }
        fitFov()
        applyLock()
        renderer.shadowMap.needsUpdate = true
        reset()
        setInfo({ meta, triangles, size: [size.x, size.y, size.z], parts: pieces.length })
        setStage(picking.stage)
      } catch (e) {
        if (!disposed) setError((e as Error).message)
      }
    })()

    return () => {
      disposed = true
      abort.abort()
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      el.removeEventListener('wheel', passWheel, { capture: true })
      picking.dispose()
      setStage(null)
      controls.dispose()
      owned.forEach((o) => o.dispose())
      softboxObjs.forEach((o) => o.dispose())
      backdropObjs = []
      renderer.dispose()
      renderer.domElement.remove()
      ctl.current = null
    }
  }, [file.path, file.size, embed])

  const studio = Boolean(info?.meta)
  const change = (l: Look) => {
    setLook(l)
    ctl.current?.setLook(l)
    if (l === fileLook) keptLooks.delete(file.path)
    else keptLooks.set(file.path, l)
  }
  const turn = (on: boolean) => (setSpin(on), ctl.current?.setSpin(on))
  const speed = (v: number) => {
    setRpm(v)
    ctl.current?.setSpeed(v)
    if (!spin) turn(true)
  }
  const speedSlider = <Slider label="Turntable speed" min={0.2} max={12} step={0.2} value={rpm} reset={DEFAULT_RPM} onChange={speed} text={`${rpm.toFixed(1)} rpm`} />
  const wallWell = look && fileLook && (
    <ColorWell
      label={studio ? 'Backdrop color' : 'Background color'}
      caption={!studio ? 'Background' : embed ? 'Backdrop' : undefined}
      value={look.wall ?? wallColor}
      onChange={(wall) => change({ ...look, wall })}
      onReset={look.wall ? () => change(sameRig(look, fileLook) ? fileLook : { ...look, wall: null }) : undefined}
    />
  )
  const lightRow = look && fileLook && look.boxes.length > 0 && <SoftboxControls look={look} original={fileLook} onChange={change} />
  const lights = info?.meta ? info.meta.lights.filter((l) => l.type !== 'area').length + (look?.count ?? 0) : 0
  const facts = info && (
    <span className={cn('shrink-0 text-xs text-muted-foreground tabular-nums', !studio && 'ml-auto')}>
      {info.meta && `${lights} lights · ${info.meta.color.view_transform} ${info.meta.color.exposure >= 0 ? '+' : ''}${info.meta.color.exposure.toFixed(1)} EV · `}
      {info.size.map((v) => (v * 1000).toFixed(1)).join(' × ')} mm · {Math.round(info.triangles).toLocaleString()} triangles
    </span>
  )
  return (
    <div className={cn('flex flex-col gap-2', embed && 'size-full gap-0', compact && 'min-h-0 flex-1')}>
      {!embed && (
        <div className="flex flex-wrap items-center gap-1">
          <Button size="xs" variant="ghost" onClick={() => ctl.current?.reset()}>
            <CameraIcon /> {studio ? 'Render camera' : 'Reset view'}
          </Button>
          {studio && (
            <>
              <Toggle on={lock} onChange={(v) => (setLock(v), ctl.current?.setLock(v))} icon={<LockIcon />} label="Stay in studio" />
              <Toggle on={softboxes} onChange={(v) => (setSoftboxes(v), ctl.current?.setSoftboxes(v))} icon={<LampIcon />} label="Show softboxes" />
              <Toggle on={backdrop} onChange={(v) => (setBackdrop(v), ctl.current?.setBackdrop(v))} icon={<BoxIcon />} label="Backdrop" />
            </>
          )}
          {wallWell}
          <Toggle on={spin} onChange={turn} icon={<Rotate3dIcon />} label="Turntable" />
          {speedSlider}
          <Slider
            label="Exposure"
            icon={<SunIcon className="size-3.5" />}
            min={-3}
            max={3}
            step={0.1}
            value={ev}
            reset={0}
            onChange={(v) => (setEv(v), ctl.current?.setExposure(v))}
            text={`${ev > 0 ? '+' : ''}${ev.toFixed(1)} EV`}
          />
          {tools && info && info.parts > 1 && (
            <Slider label="Pull parts apart" icon={<UnfoldHorizontalIcon className="size-3.5" />} min={0} max={1} step={0.02} value={apart} reset={0} onChange={(v) => (setApart(v), ctl.current?.setApart(v))} text={`${Math.round(apart * 100)}%`} />
          )}
          {tools && <Toggle on={noting} onChange={setNoting} icon={<MessageSquarePlusIcon />} label="Note" />}
          {info && !studio && facts}
        </div>
      )}
      {!embed && lightRow}
      <div
        ref={mount}
        className={cn(
          'relative overflow-hidden rounded-lg border bg-neutral-900',
          embed ? 'size-full rounded-none border-0' : compact ? 'min-h-72 flex-1' : 'h-[calc(100vh-17rem)] min-h-96',
        )}
      >
        {!info && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-neutral-400">
            <div className="h-1.5 w-48 overflow-hidden rounded-full bg-neutral-700">
              <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            {progress < 1 ? `Loading ${Math.round(progress * 100)}% of ${formatBytes(file.size)}` : 'Building scene…'}
          </div>
        )}
        {tools && stage && <Notes stage={stage} file={file.path} adding={noting} onPlaced={() => setNoting(false)} />}
        {error && <div className="absolute inset-0 flex items-center justify-center text-sm text-destructive">{error}</div>}
        {embed && info && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-1 p-2">
              <span className="pointer-events-auto inline-flex items-center gap-1 rounded-md bg-black/45 px-2 py-1 text-xs font-medium text-white backdrop-blur">
                <Rotate3dIcon className="size-3.5" /> 3D studio
              </span>
              <span className="ml-auto flex gap-1">
                <OverlayButton label="Back to render camera" onClick={() => ctl.current?.reset()} icon={<CameraIcon className="size-3.5" />} />
                <OverlayButton label="Turntable" active={spin} onClick={() => turn(!spin)} icon={<Rotate3dIcon className="size-3.5" />} />
                <OverlayButton label="Lights, backdrop and speed" active={panel} onClick={() => setPanel(!panel)} icon={<SlidersHorizontalIcon className="size-3.5" />} />
                <OverlayButton label="Open full viewer" onClick={() => open(file.path)} icon={<Maximize2Icon className="size-3.5" />} />
              </span>
            </div>
            {panel && (
              <div className="absolute inset-x-2 top-11 flex flex-col gap-1.5 rounded-lg border bg-background/90 p-2 shadow-sm backdrop-blur">
                <div className="flex flex-wrap items-center gap-1">
                  {wallWell}
                  <span className="text-xs text-muted-foreground">Turntable</span>
                  {speedSlider}
                </div>
                {lightRow}
              </div>
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 p-2 text-center text-[11px] text-black/45">Drag to orbit · right-drag to pan · pinch to zoom</div>
          </>
        )}
      </div>
      {studio && !embed && facts}
      <p className={cn('text-xs text-muted-foreground', embed && 'hidden')}>
        Drag to orbit · right-drag to pan · scroll to zoom.
        {studio
          ? ` Exported from ${info!.meta!.source} with tools/blend_web.py: the backdrop shows its baked Cycles lighting until you change the softboxes or backdrop color, then it's lit live. Double-click a slider to reset it. Procedural bump and layer lines don't export.`
          : ' No studio data in this file: shown in a neutral room. Export with tools/blend_web.py for the Blender lighting.'}
      </p>
    </div>
  )
}

/** No GPU available to the browser: it draws on the CPU, so start at standard resolution. */
function isSoftwareGpu(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext()
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)
}

/** Renders the scene to a half-float target, then applies exposure and Blender's colour LUT. */
class Grade {
  private target: THREE.WebGLRenderTarget
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.RawShaderMaterial>
  private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private renderer: THREE.WebGLRenderer
  private lut: THREE.Data3DTexture
  exposure = 1

  constructor(renderer: THREE.WebGLRenderer, data: Uint8Array, meta: Lut) {
    this.renderer = renderer
    const n = meta.size
    const rgba = new Uint8Array(n * n * n * 4)
    for (let i = 0, j = 0; i < n * n * n; i++, j += 3) {
      rgba[i * 4] = data[j]
      rgba[i * 4 + 1] = data[j + 1]
      rgba[i * 4 + 2] = data[j + 2]
      rgba[i * 4 + 3] = 255
    }
    this.lut = new THREE.Data3DTexture(rgba, n, n, n)
    this.lut.minFilter = this.lut.magFilter = THREE.LinearFilter
    this.lut.wrapS = this.lut.wrapT = this.lut.wrapR = THREE.ClampToEdgeWrapping
    this.lut.unpackAlignment = 1
    this.lut.needsUpdate = true
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          hdr: { value: this.target.texture },
          lut: { value: this.lut },
          exposure: { value: 1 },
          range: { value: new THREE.Vector3(meta.min_ev, meta.max_ev, n) },
        },
        vertexShader: `in vec3 position; in vec2 uv; out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: `
          precision highp float;
          precision highp sampler3D;
          uniform sampler2D hdr;
          uniform sampler3D lut;
          uniform float exposure;
          uniform vec3 range; // min EV, max EV, lattice size
          in vec2 vUv;
          out vec4 outColor;
          void main() {
            vec3 c = max(texture(hdr, vUv).rgb * exposure, vec3(exp2(range.x)));
            vec3 t = clamp((log2(c) - range.x) / (range.y - range.x), 0.0, 1.0);
            t = (t * (range.z - 1.0) + 0.5) / range.z; // texel centres
            vec3 rgb = texture(lut, t).rgb;
            // Triangular dither, one 8-bit step: hides banding on the smooth backdrop.
            float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453)
                    - fract(sin(dot(gl_FragCoord.xy, vec2(39.3468, 11.135))) * 24634.6345);
            outColor = vec4(rgb + n / 255.0, 1.0);
          }`,
      }),
    )
    this.quad.frustumCulled = false
  }

  setSize(w: number, h: number) {
    const dpr = this.renderer.getPixelRatio()
    this.target.setSize(Math.max(1, Math.floor(w * dpr)), Math.max(1, Math.floor(h * dpr)))
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer
    r.setRenderTarget(this.target)
    r.render(scene, camera)
    r.setRenderTarget(null)
    this.quad.material.uniforms.exposure.value = this.exposure
    r.render(this.quad, this.ortho)
  }

  dispose() {
    this.target.dispose()
    this.lut.dispose()
    this.quad.geometry.dispose()
    this.quad.material.dispose()
  }
}

async function decodeLut(lut: Lut): Promise<Uint8Array> {
  const bin = Uint8Array.from(atob(lut.data), (ch) => ch.charCodeAt(0))
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('deflate'))
  const out = new Uint8Array(await new Response(stream).arrayBuffer())
  if (out.length !== lut.size ** 3 * 3) throw new Error('Colour LUT has the wrong size')
  return out
}

function OverlayButton({ label, onClick, icon, active }: { label: string; onClick: () => void; icon: React.ReactNode; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cn('pointer-events-auto rounded-md p-1.5 text-white backdrop-blur transition-colors', active ? 'bg-black/70' : 'bg-black/35 hover:bg-black/55')}
    >
      {icon}
    </button>
  )
}

function Toggle({ on, onChange, icon, label }: { on: boolean; onChange: (v: boolean) => void; icon: React.ReactNode; label: string }) {
  return (
    <Button size="xs" variant={on ? 'secondary' : 'ghost'} onClick={() => onChange(!on)}>
      {icon} {label}
    </Button>
  )
}

/** Blender light -> three.js light. Intensities are already radiometric (see blend_web.py). */
function makeLight(l: Exclude<Light, { type: 'area' }>, radius: number): THREE.Object3D {
  const color = new THREE.Color().setRGB(l.color[0], l.color[1], l.color[2])
  const pos = new THREE.Vector3().fromArray(l.position)
  const dir = new THREE.Vector3().fromArray(l.direction)
  switch (l.type) {
    case 'point': {
      const light = new THREE.PointLight(color, l.intensity, 0, 2)
      light.position.copy(pos)
      shadow(light, l.shadow, l.radius, radius)
      return light
    }
    case 'spot': {
      const light = new THREE.SpotLight(color, l.intensity, 0, l.angle, l.blend, 2)
      light.position.copy(pos)
      light.add(light.target) // target in the light's frame: one unit along the beam
      light.target.position.copy(dir)
      shadow(light, l.shadow, l.radius, radius)
      return light
    }
    case 'sun': {
      const light = new THREE.DirectionalLight(color, l.irradiance)
      light.position.copy(dir.clone().multiplyScalar(-radius * 20))
      const cam = light.shadow.camera
      cam.left = cam.bottom = -radius * 3
      cam.right = cam.top = radius * 3
      cam.near = radius
      cam.far = radius * 40
      shadow(light, l.shadow, l.angle * 20, radius)
      return light
    }
  }
}

interface Softbox3D {
  group: THREE.Group
  place: (box: PlacedBox) => void
  dispose: () => void
}

/**
 * The visible softbox for an area light: a glowing diffuser at the light's radiance on the
 * emitting side (-Z) and a dark housing behind. Blender hides area lights from the camera,
 * but in a 360° studio the rig is part of the scene.
 */
function makeSoftbox(): Softbox3D {
  const plane = new THREE.PlaneGeometry(1, 1)
  const cube = new THREE.BoxGeometry(1, 1, 1)
  const glow = new THREE.MeshBasicMaterial({ side: THREE.FrontSide })
  const shell = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.7 })
  const diffuser = new THREE.Mesh(plane, glow)
  diffuser.rotation.y = Math.PI // planes face +Z; the light emits along -Z
  const housing = new THREE.Mesh(cube, shell)
  const group = new THREE.Group()
  group.add(diffuser, housing)
  const scale = new THREE.Vector3()
  return {
    group,
    place: ({ matrix, size: [w, h], glow: color }) => {
      matrix.decompose(group.position, group.quaternion, scale)
      const depth = Math.min(w, h) * 0.35
      diffuser.scale.set(w, h, 1)
      housing.scale.set(w * 1.04, h * 1.04, depth)
      housing.position.z = depth / 2 + 0.002 // the box sits just behind the diffuser
      glow.color.copy(color)
    },
    dispose: () => [plane, cube, glow, shell].forEach((o) => o.dispose()),
  }
}

function shadow(light: THREE.PointLight | THREE.SpotLight | THREE.DirectionalLight, on: boolean, softness: number, radius: number) {
  light.castShadow = on
  light.shadow.mapSize.set(2048, 2048)
  light.shadow.radius = Math.max(2, Math.min(24, (softness / radius) * 8))
  light.shadow.blurSamples = 16
  light.shadow.bias = -0.0002
}

async function download(url: string, size: number, signal: AbortSignal, onProgress: (p: number) => void): Promise<ArrayBuffer> {
  const r = await fetch(url, { signal })
  if (!r.ok || !r.body) throw new Error(`${r.status} ${r.statusText}`)
  // A host may compress the file, so content-length is not always the size that arrives here.
  const reader = r.body.getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    got += value.length
    onProgress(Math.min(got / size, 1))
  }
  return new Blob(parts).arrayBuffer()
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose()
      m.dispose()
    }
  })
}
