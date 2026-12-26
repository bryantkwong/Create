import * as THREE from 'three'

/**
 * Live studio lighting for scenes from tools/blend_web.py.
 *
 * The exported backdrop carries baked Cycles lighting, which only fits the original softboxes.
 * When the user changes the rig, BackdropLight replaces the bake: it renders the subject's depth
 * from many points on each softbox and gathers light and soft shadow into the backdrop's own UVs,
 * one layer per softbox. Colour and power are weights on those layers, so they cost nothing to
 * change; only a moved softbox is gathered again.
 */

export const MAX_BOXES = 8

export interface Softbox {
  name: string
  /** sRGB hex */
  color: string
  /** 1 = the power in the file */
  level: number
  /** Degrees around the subject: 0 = at the render camera, positive = to its right. */
  angle: number
  /** Degrees above the horizon, seen from the subject. */
  height: number
  dist: number
  aim: [number, number, number]
  size: [number, number]
  /** W/sr/m² for a colour of 1 */
  radiance: number
}

export interface Look {
  /** Always MAX_BOXES long, so a softbox that is taken away comes back as it was. */
  boxes: Softbox[]
  count: number
  /** Turns the whole rig, degrees */
  rig: number
  rigLevel: number
  /** sRGB hex, null = the colour in the file */
  wall: string | null
}

/** The softboxes are untouched; only the wall colour may differ. */
export const sameRig = (a: Look, b: Look) => a.count === b.count && a.rig === b.rig && a.rigLevel === b.rigLevel && (a.boxes === b.boxes || JSON.stringify(a.boxes) === JSON.stringify(b.boxes))

export interface AreaLight {
  name: string
  color: number[]
  position: number[]
  direction: number[]
  width: number
  height: number
  radiance: number
}

const wrapDeg = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
const hex = (c: THREE.Color) => `#${c.getHexString()}`

/** The rig in the file as softboxes, plus spares that fill the widest gaps around the subject. */
export function initialLook(lights: AreaLight[], centre: THREE.Vector3, cameraAzimuth: number): Look {
  const boxes = lights.slice(0, MAX_BOXES).map((l): Softbox => {
    const pos = new THREE.Vector3().fromArray(l.position)
    const dir = new THREE.Vector3().fromArray(l.direction)
    // Orbit the point the light is aimed at: the one on its axis nearest the subject.
    const aim = pos.clone().addScaledVector(dir, Math.max(centre.clone().sub(pos).dot(dir), 0.05))
    const off = pos.clone().sub(aim)
    const dist = off.length()
    const height = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(off.y / dist, -1, 1)))
    const overhead = Math.hypot(off.x, off.z) < dist * 0.01
    return {
      name: l.name,
      color: hex(new THREE.Color().setRGB(l.color[0], l.color[1], l.color[2])),
      level: 1,
      angle: overhead ? 0 : Math.round(wrapDeg(THREE.MathUtils.radToDeg(Math.atan2(off.x, off.z) - cameraAzimuth))),
      height: Math.round(height),
      dist,
      aim: [aim.x, aim.y, aim.z],
      size: [l.width, l.height],
      radiance: l.radiance,
    }
  })
  const count = boxes.length
  const dist = boxes.length ? boxes.reduce((s, b) => s + b.dist, 0) / boxes.length : 0.85
  while (boxes.length < MAX_BOXES) {
    const around = boxes.filter((b) => b.height < 75).map((b) => b.angle).sort((a, b) => a - b)
    let angle = 0
    let widest = 0
    around.forEach((a, i) => {
      const gap = i + 1 < around.length ? around[i + 1] - a : around[0] + 360 - a
      if (gap > widest) [widest, angle] = [gap, a + gap / 2]
    })
    boxes.push({
      name: `Box ${boxes.length + 1}`,
      color: '#ffffff',
      level: 1,
      angle: Math.round(wrapDeg(angle)),
      height: 35,
      dist,
      aim: [centre.x, centre.y, centre.z],
      size: [dist * 0.7, dist * 0.7],
      radiance: 6,
    })
  }
  return { boxes, count, rig: 0, rigLevel: 1, wall: null }
}

/** World matrix of a softbox: emits along its -Z, like a Blender area light. */
export function boxMatrix(b: Softbox, rig: number, cameraAzimuth: number, floorY: number): THREE.Matrix4 {
  const az = cameraAzimuth + THREE.MathUtils.degToRad(b.angle + rig)
  const el = THREE.MathUtils.degToRad(b.height)
  const z = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
  const x = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)) // horizontal, so straight overhead is no special case
  const y = z.clone().cross(x)
  const pos = new THREE.Vector3().fromArray(b.aim).addScaledVector(z, b.dist)
  pos.y = Math.max(pos.y, floorY + (b.size[1] / 2) * Math.cos(el) + 0.01) // low softboxes stand on the floor
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(pos)
}

/** Colour × radiance as emitted. */
export function boxGlow(b: Softbox, rigLevel: number): THREE.Color {
  return new THREE.Color(b.color).multiplyScalar(b.radiance * b.level * rigLevel)
}

// ---------------------------------------------------------------- backdrop light

const ATLAS = 2048
const DRAG_GRID = 4 // 16 shadow samples per softbox while a slider moves
const REST_GRID = 10 // 100 when it stops
const DOME_GRID = 12
const AMBIENT = MAX_BOXES // layer index
const WALL_SIZE = 1536 // px of a gathered layer
const PROP_SIZE = 1024
const PROBE = 128 // calibration readback size
const BIAS = 0.0012 // metres

const UV_VERTEX = `
  uniform mat4 world;
  out vec3 vP; out vec3 vN; out vec2 vUv;
  void main() {
    vP = (world * vec4(position, 1.0)).xyz;
    vN = normalize(mat3(world) * normal);
    vUv = uv;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
  }`

/** Shadow lookup in one tile of the depth atlas. q is -1..1 inside the tile. */
const TILE = `
  uniform highp sampler2DShadow atlas;
  float lit(int i, vec2 q, float depth) {
    if (abs(q.x) >= 1.0 || abs(q.y) >= 1.0) return 1.0;
    float side = float(${ATLAS} / GRID); // whole texels, as in drawAtlas
    vec2 tile = vec2(float(i % GRID), float(i / GRID));
    vec2 at = tile * side + clamp((q * 0.5 + 0.5) * side, 1.0, side - 1.0);
    return textureLod(atlas, vec3(at / ${ATLAS}.0, clamp(depth, 0.0, 1.0)), 0.0);
  }`

const BOX_FRAGMENT = `
  ${TILE}
  uniform mat4 toLight;
  uniform vec2 size;
  uniform vec4 frame; // subject centre xy and distance in the light's frame, half extent as a slope
  uniform vec2 range; // near, far
  in vec3 vP; in vec3 vN;
  out vec4 outColor;
  void main() {
    vec3 n = normalize(mat3(toLight) * vN);
    vec3 p = (toLight * vec4(vP, 1.0)).xyz + n * ${BIAS};
    float h = -p.z;
    float sum = 0.0;
    if (h > 1e-4) {
      for (int i = 0; i < GRID * GRID; i++) {
        vec2 s = (fract(0.5 + float(i) * vec2(0.7548776662, 0.5698402910)) - 0.5) * size;
        vec3 d = vec3(s, 0.0) - p;
        float c = dot(n, d);
        if (c <= 0.0) continue;
        float r2 = dot(d, d);
        // A diffuser fades out towards its edge-on directions: no hard terminator on the walls.
        float form = c * h / (r2 * r2) * smoothstep(0.0, 0.35, h / sqrt(r2));
        vec2 q = ((p.xy - s) / h - (frame.xy - s) / frame.z) / frame.w;
        float z = max(h - ${BIAS}, 1e-3);
        float depth = ((range.y + range.x) - 2.0 * range.y * range.x / z) / (range.y - range.x) * 0.5 + 0.5;
        sum += form * lit(i, q, depth);
      }
    }
    outColor = vec4(vec3(sum * size.x * size.y / float(GRID * GRID) / PI), 1.0);
  }`

/** Share of an even surround that reaches the backdrop past the subject. */
const DOME_FRAGMENT = `
  ${TILE}
  uniform vec3 centre;
  uniform float radius;
  in vec3 vP; in vec3 vN;
  out vec4 outColor;
  void main() {
    vec3 n = normalize(vN);
    vec3 p = vP + n * ${BIAS} - centre;
    float sum = 0.0, all = 0.0;
    for (int i = 0; i < GRID * GRID; i++) {
      float y = 1.0 - (2.0 * float(i) + 1.0) / float(GRID * GRID);
      float a = float(i) * 2.399963;
      vec3 w = vec3(cos(a) * sqrt(1.0 - y * y), y, sin(a) * sqrt(1.0 - y * y));
      float c = dot(n, w);
      if (c <= 0.0) continue;
      vec3 t = normalize(cross(abs(w.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), w));
      vec3 b = cross(w, t);
      float depth = 0.5 - (dot(p, w) + ${BIAS}) / (2.0 * radius);
      sum += c * lit(i, vec2(dot(p, t), dot(p, b)) / radius, depth);
      all += c;
    }
    outColor = vec4(vec3(sum / max(all, 1e-4)), 1.0);
  }`

/** Copies a gathered layer, growing each UV island a few texels so filtering never picks up empty ones. */
const GROW_FRAGMENT = `
  uniform sampler2D source;
  out vec4 outColor;
  void main() {
    ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(source, 0) - 1;
    vec4 here = texelFetch(source, at, 0);
    if (here.a < 0.5) {
      float best = 1e9;
      for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
        vec4 near = texelFetch(source, clamp(at + ivec2(x, y), ivec2(0), last), 0);
        float d = float(x * x + y * y);
        if (near.a > 0.5 && d < best) { best = d; here = near; }
      }
    }
    outColor = here;
  }`

const LAYERS = `
  precision highp sampler2DArray;
  uniform sampler2DArray layers;
  uniform vec3 glow[${MAX_BOXES}];
  vec3 direct(vec2 at) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < ${MAX_BOXES}; i++) sum += glow[i] * textureLod(layers, vec3(at, float(i)), 0.0).r;
    return sum;
  }
  float ambient(vec2 at) { return textureLod(layers, vec3(at, ${AMBIENT}.0), 0.0).r; }`

interface Receiver {
  mesh: THREE.Mesh
  wall: boolean
  layers: THREE.WebGLArrayRenderTarget
  material: THREE.ShaderMaterial
  /** Reflectance in the file, estimated from the bake */
  albedo: THREE.Color
}

export interface PlacedBox {
  matrix: THREE.Matrix4
  size: [number, number]
  glow: THREE.Color
}

export interface Baked {
  mesh: THREE.Mesh
  map: THREE.Texture
  scale: number
  /** The room itself, not a podium or prop in it */
  wall: boolean
}

export class BackdropLight {
  private receivers: Receiver[] = []
  private atlas: THREE.WebGLRenderTarget
  private occluders = new THREE.Scene()
  private flat = new THREE.Scene()
  private quad = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>()
  private camera = new THREE.Camera()
  private square = new THREE.PlaneGeometry(2, 2)
  private islands = new THREE.WebGLRenderTarget(PROP_SIZE, PROP_SIZE, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  })
  private depthMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })
  private programs = new Map<string, THREE.ShaderMaterial>()
  private centre = new THREE.Vector3()
  private radius = 0.1
  /** What each layer holds: placement and sample grid */
  private held: { key: string; grid: number }[] = Array.from({ length: MAX_BOXES }, () => ({ key: '', grid: 0 }))
  private residual: THREE.DataTexture | null = null
  private bounce = new THREE.Color() // bounced light per unit of rig power, original wall colour
  private renderer: THREE.WebGLRenderer
  private area: number
  private closed: boolean

  /**
   * @param area backdrop surface in m², for the bounced light
   * @param closed the room surrounds the subject, so light bounces many times
   */
  constructor(renderer: THREE.WebGLRenderer, baked: Baked[], subject: THREE.Mesh[], original: PlacedBox[], area: number, closed: boolean) {
    this.renderer = renderer
    this.area = area
    this.closed = closed
    const depthTexture = new THREE.DepthTexture(ATLAS, ATLAS, THREE.UnsignedIntType)
    depthTexture.compareFunction = THREE.LessEqualCompare
    depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter
    this.atlas = new THREE.WebGLRenderTarget(ATLAS, ATLAS, { depthTexture })

    const box = new THREE.Box3()
    for (const m of [...subject, ...baked.filter((b) => !b.wall).map((b) => b.mesh)]) {
      const c = new THREE.Mesh(m.geometry, this.depthMaterial)
      c.matrixAutoUpdate = false
      c.matrix.copy(m.matrixWorld)
      c.frustumCulled = false
      this.occluders.add(c)
      box.expandByObject(m)
    }
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    this.centre.copy(sphere.center)
    this.radius = sphere.radius * 1.02
    this.quad.frustumCulled = false
    this.quad.matrixAutoUpdate = false
    this.flat.add(this.quad)

    for (const b of baked) {
      const n = b.wall ? WALL_SIZE : PROP_SIZE
      const layers = new THREE.WebGLArrayRenderTarget(n, n, MAX_BOXES + 1, {
        type: THREE.HalfFloatType,
        format: THREE.RedFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
      })
      layers.texture.wrapS = b.wall ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
      const material = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: {
          layers: { value: layers.texture },
          glow: { value: Array.from({ length: MAX_BOXES }, () => new THREE.Color(0)) },
          albedo: { value: new THREE.Color(1, 1, 1) },
          bounce: { value: new THREE.Color(0) },
          residual: { value: null },
          side: { value: 1 },
        },
        defines: b.wall ? { RESIDUAL: '' } : {},
        // centroid: at antialiased edges, plain varyings run off the UV island and pick up stray light
        vertexShader: `centroid out vec2 vUv; centroid out float vUp; void main() { vUv = uv; vUp = normalize(mat3(modelMatrix) * normal).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          ${LAYERS}
          uniform vec3 albedo;
          uniform vec3 bounce;
          uniform sampler2D residual;
          uniform float side; // bounced light on upright faces, which see the lit floor, relative to level ones
          centroid in vec2 vUv;
          centroid in float vUp;
          layout(location = 0) out vec4 outColor;
          #define gl_FragColor outColor
          void main() {
            vec3 c = albedo * (direct(vUv) + bounce * ambient(vUv) * mix(side, 1.0, clamp(vUp, 0.0, 1.0)));
            #ifdef RESIDUAL
              c *= textureLod(residual, vUv, 0.0).rgb;
            #else
              c *= smoothstep(-1.0, -0.5, vUp); // a prop's underside rests on the floor
            #endif
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      })
      this.receivers.push({ mesh: b.mesh, wall: b.wall, layers, material, albedo: new THREE.Color(1, 1, 1) })
    }
    this.keepState(() => {
      this.gatherDome()
      original.forEach((o, i) => this.gatherBox(i, o, REST_GRID))
      this.calibrate(baked, original)
    })
  }

  materialFor(mesh: THREE.Object3D): THREE.Material | null {
    return this.receivers.find((r) => r.mesh === mesh)?.material ?? null
  }

  /** The wall colour in the file, as estimated from the bake. */
  get wallColor(): string {
    const c = this.receivers.find((r) => r.wall)?.albedo
    return c ? hex(c) : '#ffffff'
  }

  /** Lights the backdrop. Returns false when it used the quick sample count and wants a second pass at rest. */
  update(boxes: PlacedBox[], wall: string | null, final: boolean): boolean {
    let done = true
    this.keepState(() => {
      boxes.forEach((b, i) => {
        const key = [...b.matrix.elements, ...b.size].map((v) => v.toFixed(5)).join()
        const held = this.held[i]
        if (held.key !== key || (final && held.grid < REST_GRID)) this.gatherBox(i, b, final ? REST_GRID : DRAG_GRID, key)
        if (held.grid < REST_GRID) done = false
      })
    })
    const own = this.receivers.find((r) => r.wall)?.albedo ?? new THREE.Color(0.6, 0.6, 0.6)
    const now = wall ? new THREE.Color(wall) : own
    const power = totalPower(boxes)
    const bounce = new THREE.Color(
      this.bounce.r * power.r * (this.gain(now.r) / this.gain(own.r)),
      this.bounce.g * power.g * (this.gain(now.g) / this.gain(own.g)),
      this.bounce.b * power.b * (this.gain(now.b) / this.gain(own.b)),
    )
    for (const r of this.receivers) {
      const u = r.material.uniforms
      ;(u.glow.value as THREE.Color[]).forEach((c, i) => (boxes[i] ? c.copy(boxes[i].glow) : c.setScalar(0)))
      u.albedo.value.copy(r.wall ? now : r.albedo)
      u.bounce.value.copy(bounce)
    }
    return done
  }

  dispose() {
    this.atlas.depthTexture?.dispose()
    this.atlas.dispose()
    this.islands.dispose()
    this.square.dispose()
    this.depthMaterial.dispose()
    this.residual?.dispose()
    this.programs.forEach((m) => m.dispose())
    for (const r of this.receivers) {
      r.layers.dispose()
      r.material.dispose()
    }
  }

  /** Bounced light relative to direct light for a wall reflectance (integrating sphere with a dark ceiling). */
  private gain(albedo: number): number {
    const a = Math.min(albedo, 0.95) * 0.83 + 0.01
    return this.closed ? a / (1 - a) : a
  }

  private keepState(run: () => void) {
    const r = this.renderer
    const target = r.getRenderTarget()
    const autoClear = r.autoClear
    r.autoClear = false
    run()
    r.autoClear = autoClear
    r.setRenderTarget(target)
  }

  private program(name: string, fragmentShader: string, grid: number, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
    const key = `${name}${grid}`
    let m = this.programs.get(key)
    if (!m) {
      m = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        defines: { GRID: grid, PI: Math.PI },
        uniforms: { world: { value: new THREE.Matrix4() }, ...uniforms },
        vertexShader: UV_VERTEX,
        fragmentShader,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      })
      this.programs.set(key, m)
    }
    return m
  }

  /** Draws the subject's depth into every tile of the atlas. `aim` sets the camera for one sample. */
  private drawAtlas(grid: number, aim: (i: number) => void) {
    const r = this.renderer
    const tile = Math.floor(ATLAS / grid)
    this.atlas.scissorTest = false
    this.atlas.viewport.set(0, 0, ATLAS, ATLAS)
    r.setRenderTarget(this.atlas)
    r.clear()
    for (let i = 0; i < grid * grid; i++) {
      this.atlas.viewport.set((i % grid) * tile, Math.floor(i / grid) * tile, tile, tile)
      r.setRenderTarget(this.atlas)
      aim(i)
      r.render(this.occluders, this.camera)
    }
  }

  private gather(layer: number, material: THREE.ShaderMaterial) {
    const r = this.renderer
    r.setClearColor(0x000000, 0)
    for (const rec of this.receivers) {
      this.quad.material = material
      this.quad.geometry = rec.mesh.geometry
      material.uniforms.world.value.copy(rec.mesh.matrixWorld)
      // The room's UVs fill the whole square. Anything else is packed in islands.
      if (rec.wall) r.setRenderTarget(rec.layers, layer)
      else r.setRenderTarget(this.islands)
      r.clear()
      if (!rec.wall) {
        // Outlines first: bevels can be thinner than a texel, and filled triangles would miss them.
        material.wireframe = true
        r.render(this.flat, this.camera)
        material.wireframe = false
      }
      r.render(this.flat, this.camera)
      if (rec.wall) continue
      this.quad.material = this.program('grow', GROW_FRAGMENT, 0, { source: { value: this.islands.texture } })
      this.quad.geometry = this.square
      r.setRenderTarget(rec.layers, layer)
      r.render(this.flat, this.camera)
    }
  }

  private gatherBox(layer: number, box: PlacedBox, grid: number, key = '') {
    const [w, h] = box.size
    const inverse = box.matrix.clone().invert()
    const c = this.centre.clone().applyMatrix4(inverse)
    const dist = Math.max(-c.z, this.radius * 1.2)
    const near = Math.max(dist - this.radius, 0.01)
    const far = dist + this.radius
    const half = this.radius / Math.sqrt(Math.max(dist * dist - this.radius * this.radius, 1e-4)) * 1.15
    const at = new THREE.Vector3()
    this.drawAtlas(grid, (i) => {
      const sx = (fract(0.5 + i * 0.7548776662) - 0.5) * w
      const sy = (fract(0.5 + i * 0.569840291) - 0.5) * h
      const mx = (c.x - sx) / dist
      const my = (c.y - sy) / dist
      this.camera.matrixAutoUpdate = false
      this.camera.matrix.copy(box.matrix).setPosition(at.set(sx, sy, 0).applyMatrix4(box.matrix))
      this.camera.updateMatrixWorld(true)
      this.camera.projectionMatrix.makePerspective(near * (mx - half), near * (mx + half), near * (my + half), near * (my - half), near, far)
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert()
    })
    const m = this.program('box', BOX_FRAGMENT, grid, {
      atlas: { value: this.atlas.depthTexture },
      toLight: { value: new THREE.Matrix4() },
      size: { value: new THREE.Vector2() },
      frame: { value: new THREE.Vector4() },
      range: { value: new THREE.Vector2() },
    })
    m.uniforms.toLight.value.copy(inverse)
    m.uniforms.size.value.set(w, h)
    m.uniforms.frame.value.set(c.x, c.y, dist, half)
    m.uniforms.range.value.set(near, far)
    this.gather(layer, m)
    this.held[layer].key = key
    this.held[layer].grid = grid
  }

  private gatherDome() {
    const n = DOME_GRID * DOME_GRID
    const R = this.radius
    const w = new THREE.Vector3()
    const t = new THREE.Vector3()
    const b = new THREE.Vector3()
    this.drawAtlas(DOME_GRID, (i) => {
      const y = 1 - (2 * i + 1) / n
      const a = i * 2.399963
      const s = Math.sqrt(1 - y * y)
      w.set(Math.cos(a) * s, y, Math.sin(a) * s)
      t.set(Math.abs(y) > 0.9 ? 1 : 0, Math.abs(y) > 0.9 ? 0 : 1, 0).cross(w).normalize()
      b.crossVectors(w, t)
      this.camera.matrixAutoUpdate = false
      this.camera.matrix.makeBasis(t, b, w).setPosition(this.centre.clone().addScaledVector(w, R))
      this.camera.updateMatrixWorld(true)
      this.camera.projectionMatrix.makeOrthographic(-R, R, R, -R, 0, 2 * R)
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert()
    })
    const m = this.program('dome', DOME_FRAGMENT, DOME_GRID, {
      atlas: { value: this.atlas.depthTexture },
      centre: { value: this.centre },
      radius: { value: R },
    })
    this.gather(AMBIENT, m)
  }

  /**
   * Finds the reflectance of each backdrop, and what is left between this model and the bake,
   * by comparing the two for the original rig.
   */
  private calibrate(baked: Baked[], original: PlacedBox[]) {
    const power = totalPower(original)
    const target = new THREE.WebGLRenderTarget(PROBE, PROBE, { type: THREE.FloatType, depthBuffer: false })
    const read = (rec: Receiver, body: string, uniforms: Record<string, THREE.IUniform>) => {
      const m = this.program(`read ${body}`, `
        ${LAYERS}
        uniform sampler2D map; uniform float scale;
        in vec3 vP; in vec3 vN; in vec2 vUv;
        out vec4 outColor;
        void main() {
          vec3 rgb = vec3(0.0); float a = 0.0;
          for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
            vec2 at = vUv + (vec2(float(x), float(y)) - 1.5) / ${PROBE * 4}.0;
            ${body}
          }
          outColor = vec4(rgb / 16.0, a / 16.0);
        }`, 0, { layers: { value: null }, glow: { value: null }, map: { value: null }, scale: { value: 1 } })
      for (const [k, v] of Object.entries(uniforms)) m.uniforms[k].value = v.value
      m.uniforms.world.value.copy(rec.mesh.matrixWorld)
      this.quad.geometry = rec.mesh.geometry
      this.quad.material = m
      this.renderer.setRenderTarget(target)
      this.renderer.setClearColor(0x000000, 0)
      this.renderer.clear()
      this.renderer.render(this.flat, this.camera)
      const out = new Float32Array(PROBE * PROBE * 4)
      this.renderer.readRenderTargetPixels(target, 0, 0, PROBE, PROBE, out)
      return out
    }
    const glow = { value: Array.from({ length: MAX_BOXES }, (_, i) => original[i]?.glow ?? new THREE.Color(0)) }
    const order = [...this.receivers].sort((a, b) => Number(b.wall) - Number(a.wall)) // the wall sets the bounce for the rest
    for (const rec of order) {
      const src = baked.find((b) => b.mesh === rec.mesh)!
      const layers = { value: rec.layers.texture }
      const bake = read(rec, 'rgb += texture(map, at).rgb * scale; a += 1.0;', { map: { value: src.map }, scale: { value: src.scale } })
      const model = read(rec, 'rgb += direct(at); a += ambient(at);', { layers, glow })
      const place = read(rec, 'rgb += vec3(vN.y, vP.y, 0.0); a += 1.0;', {})
      let floor = Infinity
      for (let i = 0; i < place.length; i += 4) if (place[i + 3] > 0) floor = Math.min(floor, place[i + 1])
      const average = (include: (up: number, y: number) => boolean) => {
        const m = { bake: [0, 0, 0], direct: [0, 0, 0], ambient: 0, n: 0 }
        for (let i = 0; i < bake.length; i += 4) {
          if (place[i + 3] < 0.99 || !include(place[i], place[i + 1])) continue
          for (let c = 0; c < 3; c++) {
            m.bake[c] += bake[i + c]
            m.direct[c] += model[i + c]
          }
          m.ambient += model[i + 3]
          m.n++
        }
        const n = Math.max(m.n, 1)
        return { bake: m.bake.map((v) => v / n), direct: m.direct.map((v) => v / n), ambient: m.ambient / n, n: m.n }
      }
      // Matched on level surfaces: on the wall, the open floor (the ceiling has its own, darker paint).
      const level = average((up, y) => up > 0.9 && (!rec.wall || y < floor + 0.02))
      const mean = level.n ? level : average(() => true)
      const p = power.toArray()
      const albedo = [0, 1, 2].map((c) => {
        const want = mean.bake[c]
        const direct = mean.direct[c]
        const amb = mean.ambient
        if (!rec.wall) return want / Math.max(direct + this.bounce.toArray()[c] * p[c] * amb, 1e-6)
        let lo = 0.01
        let hi = 0.95
        for (let k = 0; k < 30; k++) {
          const a = (lo + hi) / 2
          if (a * (direct + (p[c] / (Math.PI * this.area)) * this.gain(a) * amb) < want) lo = a
          else hi = a
        }
        return (lo + hi) / 2
      })
      rec.albedo.fromArray(albedo)
      if (!rec.wall) {
        const upright = average((up) => Math.abs(up) < 0.3)
        const bounced = (c: number) => this.bounce.toArray()[c] * p[c]
        const missing = [0, 1, 2].reduce((sum, c) => sum + upright.bake[c] / albedo[c] - upright.direct[c], 0)
        const given = [0, 1, 2].reduce((sum, c) => sum + bounced(c) * upright.ambient, 0)
        if (upright.n && given > 0) rec.material.uniforms.side.value = THREE.MathUtils.clamp(missing / given, 0.5, 4)
        continue
      }
      this.bounce.fromArray(albedo.map((a) => this.gain(a) / (Math.PI * this.area)))
      // Large-scale difference only (ceiling paint, uneven bounce). The shadows come from the model.
      const lit = new Float32Array(model.length)
      for (let i = 0; i < model.length; i += 4) {
        for (let c = 0; c < 3; c++) lit[i + c] = albedo[c] * (model[i + c] + this.bounce.toArray()[c] * p[c] * model[i + 3])
        lit[i + 3] = bake[i + 3]
      }
      const smoothBake = blur(bake, PROBE)
      const smoothLit = blur(lit, PROBE)
      const half = new Uint16Array(PROBE * PROBE * 4)
      for (let i = 0; i < half.length; i++)
        half[i] = THREE.DataUtils.toHalfFloat(i % 4 === 3 ? 1 : THREE.MathUtils.clamp(smoothBake[i] / Math.max(smoothLit[i], 1e-5), 0.05, 3))
      this.residual = new THREE.DataTexture(half, PROBE, PROBE, THREE.RGBAFormat, THREE.HalfFloatType)
      this.residual.minFilter = this.residual.magFilter = THREE.LinearFilter
      this.residual.wrapS = THREE.RepeatWrapping
      this.residual.needsUpdate = true
      rec.material.uniforms.residual.value = this.residual
    }
    target.dispose()
  }
}

const fract = (v: number) => v - Math.floor(v)

/** Emitted power per channel, W. */
function totalPower(boxes: PlacedBox[]): THREE.Color {
  const sum = new THREE.Color(0)
  for (const b of boxes) sum.add(b.glow.clone().multiplyScalar(Math.PI * b.size[0] * b.size[1]))
  return sum
}

/** Gaussian blur (sigma 4 px) of RGBA floats: wraps in x, clamps in y. */
function blur(src: Float32Array, n: number): Float32Array {
  const R = 10
  const k = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / 32))
  const total = k.reduce((a, b) => a + b, 0)
  const pass = (from: Float32Array, horizontal: boolean) => {
    const to = new Float32Array(from.length)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        for (let j = -R; j <= R; j++) {
          const sx = horizontal ? (x + j + n) % n : x
          const sy = horizontal ? y : THREE.MathUtils.clamp(y + j, 0, n - 1)
          for (let c = 0; c < 4; c++) to[(y * n + x) * 4 + c] += (from[(sy * n + sx) * 4 + c] * k[j + R]) / total
        }
    return to
  }
  return pass(pass(src, true), false)
}
