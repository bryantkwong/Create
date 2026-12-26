import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { BoxIcon, GridIcon, RotateCcwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, type FileEntry } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { useSettings } from '@/lib/settings'
import { cn } from '@/lib/utils'

const CONFIRM_ABOVE = 30 * 1024 * 1024

interface Info {
  triangles: number
  size: [number, number, number]
}

/** Interactive STL viewer (Z-up, millimetres). Loaded in its own chunk. */
export default function StlViewer({ file, compact, embed }: { file: FileEntry; compact?: boolean; embed?: boolean }) {
  const [go, setGo] = useState(file.size <= CONFIRM_ABOVE)
  if (!go)
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-10 text-center">
        <BoxIcon className="size-10 text-orange-500" strokeWidth={1.5} />
        <div className="font-medium">Large mesh · {formatBytes(file.size)}</div>
        <p className="max-w-sm text-sm text-muted-foreground">Loading this STL downloads the full file and may take a few seconds and a few hundred MB of memory.</p>
        <Button onClick={() => setGo(true)}>Load 3D preview</Button>
      </div>
    )
  return <Scene file={file} compact={compact} embed={embed} />
}

function Scene({ file, compact, embed }: { file: FileEntry; compact?: boolean; embed?: boolean }) {
  const mount = useRef<HTMLDivElement>(null)
  const ctl = useRef<{ reset: () => void; setWire: (w: boolean) => void; setGrid: (g: boolean) => void } | null>(null)
  const [progress, setProgress] = useState(0)
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [wire, setWire] = useState(false)
  const [grid, setGrid] = useState(true)
  const { theme } = useSettings()

  useEffect(() => {
    const el = mount.current!
    let disposed = false
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(el.clientWidth, el.clientHeight)
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(40, el.clientWidth / el.clientHeight, 0.1, 100000)
    camera.up.set(0, 0, 1)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x666677, 1.6))
    const key = new THREE.DirectionalLight(0xffffff, 1.8)
    scene.add(key)
    const rim = new THREE.DirectionalLight(0xffffff, 0.6)
    scene.add(rim)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true

    const material = new THREE.MeshStandardMaterial({ color: 0xd98a3a, roughness: 0.55, metalness: 0.05, flatShading: false })
    let mesh: THREE.Mesh | null = null
    let gridHelper: THREE.GridHelper | null = null
    let home: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null

    const reset = () => {
      if (!home) return
      camera.position.copy(home.pos)
      controls.target.copy(home.target)
      controls.update()
      invalidate()
    }
    ctl.current = {
      reset,
      setWire: (w) => {
        material.wireframe = w
        invalidate()
      },
      setGrid: (g) => {
        if (gridHelper) gridHelper.visible = g
        invalidate()
      },
    }

    // Draw only when something changed, so an idle page costs nothing.
    let raf = 0
    const loop = () => {
      raf = 0
      const moving = controls.update()
      key.position.copy(camera.position)
      renderer.render(scene, camera)
      if (moving) invalidate()
    }
    const invalidate = () => {
      if (!raf && !disposed) raf = requestAnimationFrame(loop)
    }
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
    ;(async () => {
      try {
        const r = await fetch(api.raw(file.path), { signal: abort.signal })
        if (!r.ok || !r.body) throw new Error(`${r.status} ${r.statusText}`)
        const total = Number(r.headers.get('content-length')) || file.size
        const reader = r.body.getReader()
        const buf = new Uint8Array(total)
        let got = 0
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          if (got + value.length > buf.length) throw new Error('File changed while loading')
          buf.set(value, got)
          got += value.length
          setProgress(got / total)
        }
        if (disposed) return
        const geom = new STLLoader().parse(buf.buffer.slice(0, got))
        geom.computeBoundingBox()
        if (!geom.getAttribute('normal')) geom.computeVertexNormals()
        const bb = geom.boundingBox!
        const size = new THREE.Vector3()
        bb.getSize(size)
        const center = new THREE.Vector3()
        bb.getCenter(center)
        // Sit the part on the plate, centred in XY
        geom.translate(-center.x, -center.y, -bb.min.z)
        mesh = new THREE.Mesh(geom, material)
        scene.add(mesh)

        const span = Math.max(size.x, size.y, size.z)
        const g = Math.ceil((Math.max(size.x, size.y) * 1.6) / 10) * 10
        gridHelper = new THREE.GridHelper(g, Math.max(4, Math.round(g / 10)), 0x888888, 0x888888)
        gridHelper.rotation.x = Math.PI / 2
        ;(gridHelper.material as THREE.Material).opacity = 0.35
        ;(gridHelper.material as THREE.Material).transparent = true
        scene.add(gridHelper)

        const target = new THREE.Vector3(0, 0, size.z / 2)
        const dist = span * 1.9
        home = { pos: new THREE.Vector3(dist * 0.75, -dist * 0.95, size.z / 2 + dist * 0.55), target }
        rim.position.set(-dist, dist, dist)
        camera.near = span / 1000
        camera.far = span * 100
        camera.updateProjectionMatrix()
        reset()
        setInfo({ triangles: geom.getAttribute('position').count / 3, size: [size.x, size.y, size.z] })
      } catch (e) {
        if (!disposed) setError((e as Error).message)
      }
    })()

    return () => {
      disposed = true
      abort.abort()
      cancelAnimationFrame(raf)
      ro.disconnect()
      controls.dispose()
      mesh?.geometry.dispose()
      material.dispose()
      gridHelper?.geometry.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      ctl.current = null
    }
  }, [file.path, file.size])

  return (
    <div className={cn('flex flex-col gap-2', embed && 'size-full gap-0', compact && 'min-h-0 flex-1')}>
      <div className={cn('flex items-center gap-1', embed && 'hidden')}>
        <Button size="xs" variant="ghost" onClick={() => ctl.current?.reset()}>
          <RotateCcwIcon /> Reset view
        </Button>
        <Button
          size="xs"
          variant={wire ? 'secondary' : 'ghost'}
          onClick={() => {
            setWire(!wire)
            ctl.current?.setWire(!wire)
          }}
        >
          <BoxIcon /> Wireframe
        </Button>
        <Button
          size="xs"
          variant={grid ? 'secondary' : 'ghost'}
          onClick={() => {
            setGrid(!grid)
            ctl.current?.setGrid(!grid)
          }}
        >
          <GridIcon /> Grid
        </Button>
        {info && (
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {info.size.map((v) => v.toFixed(2)).join(' × ')} mm · {Math.round(info.triangles).toLocaleString()} triangles
          </span>
        )}
      </div>
      <div
        ref={mount}
        className={cn(
          'relative overflow-hidden rounded-lg border',
          theme === 'dark' ? 'bg-gradient-to-b from-neutral-800 to-neutral-950' : 'bg-gradient-to-b from-neutral-50 to-neutral-200',
          embed ? 'size-full rounded-none border-0' : compact ? 'min-h-72 flex-1' : 'h-[calc(100vh-15rem)] min-h-96',
        )}
      >
        {!info && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <div className="h-1.5 w-48 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            {progress < 1 ? `Loading ${Math.round(progress * 100)}% of ${formatBytes(file.size)}` : 'Building mesh…'}
          </div>
        )}
        {error && <div className="absolute inset-0 flex items-center justify-center text-sm text-destructive">{error}</div>}
      </div>
      <p className={cn('text-xs text-muted-foreground', embed && 'hidden')}>Drag to orbit · right-drag to pan · scroll to zoom. Z up, units as stored (mm).</p>
    </div>
  )
}
