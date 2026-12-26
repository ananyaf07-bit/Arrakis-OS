import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import MapCanvas from './MapCanvas'
import type { Point, RoutePlanResponse, ThreatEvent, ThreatSeverity, World } from '../types'

type Props = { world: World; harvester?: Point; showLocations?: boolean; riskProbability?: readonly (readonly number[])[]; showRisk?: boolean; threatEvents?: readonly ThreatEvent[]; plannedRoute?: RoutePlanResponse | null; comparisonPath?: readonly Point[] | null; showRoute?: boolean; cameraResetKey?: number }
type MeshData = { positions: Float32Array; colors: Float32Array; uvs: Float32Array; indices: Uint32Array; resolution: number }
type View = { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; terrain: THREE.Mesh; markers: THREE.Group; eventMarkers: THREE.Group; routeMarkers: THREE.Group; riskOverlay: THREE.Mesh | null }
function resetCamera(view: View | null) {
  if (!view) return
  view.camera.position.copy(INITIAL_CAMERA_POSITION)
  view.controls.target.copy(INITIAL_CAMERA_TARGET)
  view.controls.update()
}
const meshCache = new WeakMap<World, MeshData>()
const RESOLUTION = 200
const HEIGHT_SCALE = 8
const WORLD_SPAN = 40
const INITIAL_CAMERA_POSITION = new THREE.Vector3(31, 31, 42)
const INITIAL_CAMERA_TARGET = new THREE.Vector3(0, .1, 0)
const RISK_LOW = new THREE.Color('#F59E0B')
const RISK_MEDIUM = new THREE.Color('#DC2626')
const RISK_HIGH = new THREE.Color('#4A044E')
const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const fade = (value: number) => value * value * value * (value * (value * 6 - 15) + 10)
const GRADIENTS = [[1, 0], [.7071, .7071], [0, 1], [-.7071, .7071], [-1, 0], [-.7071, -.7071], [0, -1], [.7071, -.7071]] as const

function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x ^ seed, 0x45d9f3b) ^ Math.imul(y + seed, 0x119de1f3)
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h ^= h >>> 16
  return (h >>> 0) / 4294967295
}
function gradientDot(gx: number, gy: number, dx: number, dy: number, seed: number) {
  const g = GRADIENTS[Math.floor(hash(gx, gy, seed) * GRADIENTS.length)]; return g[0] * dx + g[1] * dy
}
function gradientNoise(x: number, y: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fade(fx), v = fade(fy)
  const n00 = gradientDot(ix, iy, fx, fy, seed), n10 = gradientDot(ix + 1, iy, fx - 1, fy, seed), n01 = gradientDot(ix, iy + 1, fx, fy - 1, seed), n11 = gradientDot(ix + 1, iy + 1, fx - 1, fy - 1, seed)
  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v) * 1.4142
}
function fbm(x: number, y: number, seed: number, octaves = 4) {
  let sum = 0, amplitude = .55, frequency = 1, totalAmplitude = 0
  for (let octave = 0; octave < octaves; octave++) { sum += gradientNoise(x * frequency, y * frequency, seed + octave * 997) * amplitude; totalAmplitude += amplitude; amplitude *= .5; frequency *= 2.02 }
  return sum / totalAmplitude
}
function smoothGrid(grid: Float32Array, width: number, height: number, x: number, y: number) {
  const sx = clamp(x, 0, width - 1), sy = clamp(y, 0, height - 1), x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(x0 + 1, width - 1), y1 = Math.min(y0 + 1, height - 1), tx = fade(sx - x0), ty = fade(sy - y0)
  return lerp(lerp(grid[y0 * width + x0], grid[y0 * width + x1], tx), lerp(grid[y1 * width + x0], grid[y1 * width + x1], tx), ty)
}
function materialFields(world: World) {
  const count = world.width * world.height, rock = new Float32Array(count), dune = new Float32Array(count), scratchRock = new Float32Array(count), scratchDune = new Float32Array(count)
  const kernel = [.04576, .11186, .20847, .2678, .20847, .11186, .04576]
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) { const i = y * world.width + x, tile = world.terrain[y][x]; scratchRock[i] = tile === 'rock' ? 1 : 0; scratchDune[i] = tile === 'dune' ? 1 : 0 }
  const horizontalRock = new Float32Array(count), horizontalDune = new Float32Array(count)
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) { let r = 0, d = 0; for (let k = -3; k <= 3; k++) { const sx = clamp(x + k, 0, world.width - 1), w = kernel[k + 3], i = y * world.width + sx; r += scratchRock[i] * w; d += scratchDune[i] * w } horizontalRock[y * world.width + x] = r; horizontalDune[y * world.width + x] = d }
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) { let r = 0, d = 0; for (let k = -3; k <= 3; k++) { const sy = clamp(y + k, 0, world.height - 1), w = kernel[k + 3], i = sy * world.width + x; r += horizontalRock[i] * w; d += horizontalDune[i] * w } rock[y * world.width + x] = r; dune[y * world.width + x] = d }
  return { rock, dune }
}
function elevation(world: World, x: number, z: number, rock: number, dune: number) {
  const nx = x / world.width, nz = z / world.height, seed = world.seed
  const warpX = fbm(nx * 2.15 + 3.7, nz * 2.15 - 8.1, seed + 31, 3), warpZ = fbm(nx * 2.15 - 6.2, nz * 2.15 + 4.3, seed + 73, 3)
  const broad = fbm(nx * 4.4 + warpX * .85, nz * 4.4 + warpZ * .85, seed + 101, 5)
  const detail = fbm(nx * 12 + warpX, nz * 12 + warpZ, seed + 211, 3)
  const ridged = Math.pow(1 - Math.abs(fbm(nx * 3.8 + warpX, nz * 3.8 + warpZ, seed + 307, 4)), 2.1)
  const basin = fbm(nx * 2.4 - warpZ * .4, nz * 2.4 + warpX * .4, seed + 401, 4)
  return broad * .34 + detail * .045 + (basin - .5) * .16 + Math.max(0, broad + .11) * (.42 + rock * 1.55) + ridged * (.035 + dune * .19) + rock * .13
}
function sampleVisualElevation(world: World, x: number, z: number, materials = materialFields(world)) {
  const rock = smoothGrid(materials.rock, world.width, world.height, x - .5, z - .5), dune = smoothGrid(materials.dune, world.width, world.height, x - .5, z - .5)
  return elevation(world, x, z, rock, dune) * HEIGHT_SCALE
}
function createMeshData(world: World): MeshData {
  const cached = meshCache.get(world); if (cached) return cached
  const count = RESOLUTION * RESOLUTION, positions = new Float32Array(count * 3), colors = new Float32Array(count * 3), uvs = new Float32Array(count * 2), indices = new Uint32Array((RESOLUTION - 1) * (RESOLUTION - 1) * 6), materials = materialFields(world)
  const sand = new THREE.Color('#c99b5a'), dune = new THREE.Color('#db9141'), copper = new THREE.Color('#99582f'), rock = new THREE.Color('#4a3d35'), charcoal = new THREE.Color('#302c29'), color = new THREE.Color()
  for (let iz = 0; iz < RESOLUTION; iz++) for (let ix = 0; ix < RESOLUTION; ix++) {
    const i = iz * RESOLUTION + ix, x = ix / (RESOLUTION - 1) * world.width, z = iz / (RESOLUTION - 1) * world.height
    const rockWeight = smoothGrid(materials.rock, world.width, world.height, x - .5, z - .5), duneWeight = smoothGrid(materials.dune, world.width, world.height, x - .5, z - .5)
    const h = elevation(world, x, z, rockWeight, duneWeight), y = h * HEIGHT_SCALE
    positions[i * 3] = (x / world.width - .5) * WORLD_SPAN; positions[i * 3 + 1] = y; positions[i * 3 + 2] = (z / world.height - .5) * WORLD_SPAN
    uvs[i * 2] = x / world.width * 18; uvs[i * 2 + 1] = z / world.height * 18
    color.copy(sand).lerp(dune, clamp(duneWeight * .8)).lerp(copper, clamp(Math.max(0, h) * .48)).lerp(rock, clamp(rockWeight * .74)).lerp(charcoal, clamp(rockWeight * Math.max(0, h) * .22))
    colors[i * 3] = color.r; colors[i * 3 + 1] = color.g; colors[i * 3 + 2] = color.b
  }
  let cursor = 0
  for (let z = 0; z < RESOLUTION - 1; z++) for (let x = 0; x < RESOLUTION - 1; x++) { const a = z * RESOLUTION + x, b = a + 1, c = a + RESOLUTION, d = c + 1; indices[cursor++] = a; indices[cursor++] = c; indices[cursor++] = b; indices[cursor++] = b; indices[cursor++] = c; indices[cursor++] = d }
  const result = { positions, colors, uvs, indices, resolution: RESOLUTION }; meshCache.set(world, result); return result
}
function makeSurfaceTexture(seed: number) {
  const size = 96, data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = (y * size + x) * 4, value = 198 + Math.floor(hash(x, y, seed + 809) * 42); data[i] = value; data[i + 1] = value; data[i + 2] = value; data[i + 3] = 255 }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat); texture.wrapS = THREE.RepeatWrapping; texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.generateMipmaps = true; texture.needsUpdate = true; return texture
}
function makeTerrain(world: World) {
  const data = createMeshData(world), geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3)); geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 3)); geometry.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2)); geometry.setIndex(new THREE.BufferAttribute(data.indices, 1)); geometry.computeVertexNormals(); geometry.computeBoundingSphere()
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .97, metalness: 0, bumpMap: makeSurfaceTexture(world.seed), bumpScale: .025, side: THREE.FrontSide })
  const mesh = new THREE.Mesh(geometry, material); mesh.receiveShadow = true; mesh.castShadow = true; mesh.name = 'procedural-desert-terrain'; return mesh
}
function riskAt(probabilities: readonly (readonly number[])[], x: number, z: number, width: number, height: number) {
  const gx = clamp(x - .5, 0, width - 1), gz = clamp(z - .5, 0, height - 1)
  const x0 = Math.floor(gx), z0 = Math.floor(gz), x1 = Math.min(x0 + 1, width - 1), z1 = Math.min(z0 + 1, height - 1)
  const tx = gx - x0, tz = gz - z0
  const top = lerp(probabilities[z0][x0], probabilities[z0][x1], tx)
  const bottom = lerp(probabilities[z1][x0], probabilities[z1][x1], tx)
  return clamp(lerp(top, bottom, tz))
}
function riskColor(value: number, color: THREE.Color) {
  if (value <= .5) return color.copy(RISK_LOW).lerp(RISK_MEDIUM, value * 2)
  return color.copy(RISK_MEDIUM).lerp(RISK_HIGH, (value - .5) * 2)
}
function updateRiskOverlay(view: View, world: World, probabilities: readonly (readonly number[])[] | undefined, visible: boolean) {
  const valid = probabilities?.length === world.height && probabilities.every(row => row.length === world.width)
  if (!valid || !probabilities) {
    if (view.riskOverlay) { view.scene.remove(view.riskOverlay); disposeObject(view.riskOverlay); view.riskOverlay = null }
    return
  }
  if (!view.riskOverlay) {
    const terrainGeometry = view.terrain.geometry
    const terrainPositions = terrainGeometry.getAttribute('position') as THREE.BufferAttribute
    const positions = new Float32Array(terrainPositions.array)
    const indices = terrainGeometry.index?.array
    if (!indices) return
    for (let i = 0; i < positions.length / 3; i++) positions[i * 3 + 1] += .055
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1))
    const colors = new Float32Array(positions.length)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .56, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
    view.riskOverlay = new THREE.Mesh(geometry, material)
    view.riskOverlay.name = 'synthetic-risk-terrain-overlay'
    view.riskOverlay.renderOrder = 1
    view.scene.add(view.riskOverlay)
  }

  const positions = view.riskOverlay.geometry.getAttribute('position') as THREE.BufferAttribute
  const colors = view.riskOverlay.geometry.getAttribute('color') as THREE.BufferAttribute
  const color = new THREE.Color()
  for (let i = 0; i < positions.count; i++) {
    const x = (positions.getX(i) / WORLD_SPAN + .5) * world.width
    const z = (positions.getZ(i) / WORLD_SPAN + .5) * world.height
    riskColor(riskAt(probabilities, x, z, world.width, world.height), color)
    colors.setXYZ(i, color.r, color.g, color.b)
  }
  colors.needsUpdate = true
  view.riskOverlay.visible = visible
}
function makeLabel(text: string, color: string) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!; canvas.width = 256; canvas.height = 64
  ctx.fillStyle = 'rgba(19,15,11,.88)'; ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(4, 4, 248, 56, 14); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#fff0d2'; ctx.font = 'bold 25px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 128, 32, 228)
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })); sprite.scale.set(3.0, .75, 1); sprite.position.y = .75; return sprite
}
function terrainSurfacePoint(terrain: THREE.Mesh, world: World, point: Point, clearance: number) {
  const x = (point.x + .5) / world.width * WORLD_SPAN - WORLD_SPAN / 2
  const z = (point.y + .5) / world.height * WORLD_SPAN - WORLD_SPAN / 2
  const raycaster = new THREE.Raycaster(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0))
  const hit = raycaster.intersectObject(terrain, false)[0]
  return new THREE.Vector3(x, (hit?.point.y ?? sampleVisualElevation(world, point.x + .5, point.y + .5)) + clearance, z)
}
function addMarker(group: THREE.Group, terrain: THREE.Mesh, world: World, point: Point, color: number, symbol: string, title: string) {
  const marker = new THREE.Group(); marker.position.copy(terrainSurfacePoint(terrain, world, point, .22))
  const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .5, roughness: .55 })
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(.24, 14, 10), material); marker.add(sphere)
  const halo = new THREE.Mesh(new THREE.TorusGeometry(.34, .035, 6, 20), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .8 })); halo.rotation.x = Math.PI / 2; marker.add(halo)
  const label = makeLabel(`${symbol}  ${title}`, `#${new THREE.Color(color).getHexString()}`); label.position.set(.45, .75, 0); marker.add(label)
  marker.userData = { worldX: point.x, worldY: point.y, symbol, title }; group.add(marker)
}
function severityColor(severity: ThreatSeverity) {
  switch (severity) {
    case 'low': return 0x20cdbb
    case 'moderate': return 0xa78bfa
    case 'high': return 0xffa43a
    case 'critical': return 0xff405a
  }
}
function addThreatEventMarker(group: THREE.Group, terrain: THREE.Mesh, world: World, event: ThreatEvent) {
  const marker = new THREE.Group()
  marker.position.copy(terrainSurfacePoint(terrain, world, event, .28))
  const baseColor = new THREE.Color(severityColor(event.severity))
  const resolved = event.status === 'resolved'
  const displayColor = resolved ? baseColor.lerp(new THREE.Color('#77736e'), .62) : baseColor
  const color = displayColor.getHex()
  const symbol = resolved ? new THREE.Mesh(new THREE.SphereGeometry(.19, 14, 10), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .3, roughness: .65 })) : new THREE.Mesh(new THREE.OctahedronGeometry(.27, 0), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .65, roughness: .5 }))
  marker.add(symbol)
  const halo = new THREE.Mesh(new THREE.TorusGeometry(resolved ? .29 : .39, .035, 6, 20), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: resolved ? .35 : .9 }))
  halo.rotation.x = Math.PI / 2
  marker.add(halo)
  const statusLabel = resolved ? 'RESOLVED' : 'ACTIVE'
  const sourceLabel = event.data_source === 'preconfigured_demo_scenario' ? 'DEMO' : 'SIM'
  const label = makeLabel(`${sourceLabel} ${event.severity.toUpperCase()} · ${statusLabel}`, `#${new THREE.Color(color).getHexString()}`)
  label.position.set(.5, .8, 0)
  marker.add(label)
  marker.userData = { eventId: event.id, worldX: event.x, worldY: event.y, severity: event.severity, status: event.status }
  group.add(marker)
}
function makeRouteRibbon(path: readonly Point[], terrain: THREE.Mesh, world: World, options: { color?: string; opacity?: number; width?: number; lift?: number } = {}) {
  if (path.length < 2) return null
  const surface = path.map(point => terrainSurfacePoint(terrain, world, point, options.lift ?? .25))
  const positions = new Float32Array(surface.length * 2 * 3)
  const indices = new Uint32Array((surface.length - 1) * 6)
  const halfWidth = options.width ?? .085
  for (let i = 0; i < surface.length; i++) {
    const before = surface[Math.max(0, i - 1)], after = surface[Math.min(surface.length - 1, i + 1)]
    let tangentX = after.x - before.x, tangentZ = after.z - before.z
    const length = Math.hypot(tangentX, tangentZ) || 1
    tangentX /= length; tangentZ /= length
    const offsetX = -tangentZ * halfWidth, offsetZ = tangentX * halfWidth
    const base = i * 6
    positions[base] = surface[i].x + offsetX; positions[base + 1] = surface[i].y; positions[base + 2] = surface[i].z + offsetZ
    positions[base + 3] = surface[i].x - offsetX; positions[base + 4] = surface[i].y; positions[base + 5] = surface[i].z - offsetZ
    if (i < surface.length - 1) {
      const vertex = i * 2, index = i * 6
      indices[index] = vertex; indices[index + 1] = vertex + 1; indices[index + 2] = vertex + 2
      indices[index + 3] = vertex + 1; indices[index + 4] = vertex + 3; indices[index + 5] = vertex + 2
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeVertexNormals()
  const color = options.color ?? '#111111'
  const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: options.opacity === undefined ? .12 : .02, roughness: .82, side: THREE.DoubleSide, depthWrite: false, transparent: options.opacity !== undefined, opacity: options.opacity ?? 1 })
  const ribbon = new THREE.Mesh(geometry, material)
  ribbon.name = 'planned-route-ribbon'
  ribbon.renderOrder = 2
  return ribbon
}
function addRouteEndpoint(group: THREE.Group, terrain: THREE.Mesh, world: World, point: Point, color: number, symbol: string, labelText: string) {
  const marker = new THREE.Group()
  marker.position.copy(terrainSurfacePoint(terrain, world, point, .29))
  const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .7, roughness: .5 })
  marker.add(new THREE.Mesh(new THREE.SphereGeometry(.21, 16, 12), material))
  const halo = new THREE.Mesh(new THREE.TorusGeometry(.34, .045, 8, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9 }))
  halo.rotation.x = Math.PI / 2
  marker.add(halo)
  const label = makeLabel(`${symbol}  ${labelText}`, `#${new THREE.Color(color).getHexString()}`)
  label.position.set(symbol === 'H' ? -.5 : .48, .78, 0)
  marker.add(label)
  group.add(marker)
}
function disposeObject(root: THREE.Object3D) {
  root.traverse(object => {
    const mesh = object as THREE.Mesh, geometry = mesh.geometry
    if (geometry) geometry.dispose()
    const material = mesh.material
    if (material) for (const item of Array.isArray(material) ? material : [material]) { const textured = item as THREE.Material & { map?: THREE.Texture; bumpMap?: THREE.Texture; roughnessMap?: THREE.Texture }; textured.map?.dispose(); textured.bumpMap?.dispose(); textured.roughnessMap?.dispose(); item.dispose() }
  })
}

export default function TerrainMap3D({ world, harvester, showLocations = true, riskProbability, showRisk = true, threatEvents = [], plannedRoute = null, comparisonPath = null, showRoute = true, cameraResetKey = 0 }: Props) {
  const hostRef = useRef<HTMLDivElement>(null), viewRef = useRef<View | null>(null)
  const [webglUnavailable, setWebglUnavailable] = useState(false)
  useEffect(() => {
    const host = hostRef.current; if (!host) return
    let renderer: THREE.WebGLRenderer
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' }) }
    catch { setWebglUnavailable(true); return }
    setWebglUnavailable(false)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.domElement.className = 'terrain-webgl-canvas'; host.appendChild(renderer.domElement)
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#21170f')
    const camera = new THREE.PerspectiveCamera(42, 1, .1, 180); camera.position.copy(INITIAL_CAMERA_POSITION)
    const controls = new OrbitControls(camera, renderer.domElement); controls.target.copy(INITIAL_CAMERA_TARGET); controls.enableDamping = true; controls.dampingFactor = .075; controls.zoomToCursor = true; controls.enablePan = true; controls.mouseButtons.RIGHT = THREE.MOUSE.PAN; controls.minDistance = 24; controls.maxDistance = 76; controls.minPolarAngle = .24; controls.maxPolarAngle = 1.32; controls.screenSpacePanning = false; controls.panSpeed = .55; controls.rotateSpeed = .55
    scene.add(new THREE.HemisphereLight('#f6dfb3', '#30251d', 2.05))
    const sunlight = new THREE.DirectionalLight('#ffe0ad', 3.1); sunlight.position.set(-24, 36, -18); sunlight.castShadow = true; sunlight.shadow.mapSize.set(1024, 1024); sunlight.shadow.camera.left = -24; sunlight.shadow.camera.right = 24; sunlight.shadow.camera.top = 24; sunlight.shadow.camera.bottom = -24; sunlight.shadow.bias = -.00025; sunlight.shadow.normalBias = .025; scene.add(sunlight)
    const terrain = makeTerrain(world), markers = new THREE.Group(), eventMarkers = new THREE.Group(), routeMarkers = new THREE.Group(); routeMarkers.name = 'planned-route-layer'; scene.add(terrain, markers, eventMarkers, routeMarkers); viewRef.current = { renderer, scene, camera, controls, terrain, markers, eventMarkers, routeMarkers, riskOverlay: null }
    const resize = () => { const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight); renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix() }
    const observer = new ResizeObserver(resize); observer.observe(host); resize()
    const lost = (event: Event) => { event.preventDefault(); renderer.setAnimationLoop(null); controls.dispose(); disposeObject(scene); renderer.dispose(); viewRef.current = null; setWebglUnavailable(true) }; renderer.domElement.addEventListener('webglcontextlost', lost)
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera) })
    return () => {
      observer.disconnect(); renderer.domElement.removeEventListener('webglcontextlost', lost); renderer.setAnimationLoop(null); controls.dispose()
      disposeObject(scene); renderer.dispose(); renderer.domElement.remove(); viewRef.current = null
    }
  }, [world])
  useEffect(() => {
    const view = viewRef.current
    if (view) updateRiskOverlay(view, world, riskProbability, showRisk)
  }, [world, riskProbability])
  useEffect(() => {
    resetCamera(viewRef.current)
  }, [cameraResetKey])
  useEffect(() => {
    if (viewRef.current?.riskOverlay) viewRef.current.riskOverlay.visible = showRisk
  }, [showRisk])
  useEffect(() => {
    const view = viewRef.current; if (!view) return
    disposeObject(view.markers); view.markers.clear(); view.terrain.updateMatrixWorld(true)
    if (showLocations) {
      world.spice_fields.forEach((point, i) => addMarker(view.markers, view.terrain, world, point, 0xffc34f, 'S', `Spice ${i + 1}`))
      world.settlements.forEach((point, i) => addMarker(view.markers, view.terrain, world, point, 0xf0dfc3, '⌂', `Settlement ${i + 1}`))
      world.water_stations.forEach((point, i) => addMarker(view.markers, view.terrain, world, point, 0x64d7e4, 'W', `Water ${i + 1}`))
    }
    if (harvester) addMarker(view.markers, view.terrain, world, harvester, 0xff9235, 'H', 'Harvester')
  }, [world, harvester, showLocations])
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    disposeObject(view.eventMarkers)
    view.eventMarkers.clear()
    view.terrain.updateMatrixWorld(true)
    threatEvents.forEach(event => addThreatEventMarker(view.eventMarkers, view.terrain, world, event))
  }, [world, threatEvents])
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    disposeObject(view.routeMarkers)
    view.routeMarkers.clear()
    view.routeMarkers.visible = showRoute && ((plannedRoute?.status === 'success' && plannedRoute.path.length > 0) || Boolean(comparisonPath?.length))
    if (!plannedRoute || plannedRoute.status !== 'success' || plannedRoute.path.length === 0) return
    view.terrain.updateMatrixWorld(true)
    if (comparisonPath?.length) {
      const original = makeRouteRibbon(comparisonPath, view.terrain, world, { color: '#d4c3a3', opacity: .42, width: .045, lift: .18 })
      if (original) view.routeMarkers.add(original)
    }
    const ribbon = makeRouteRibbon(plannedRoute.path, view.terrain, world)
    if (ribbon) view.routeMarkers.add(ribbon)
    addRouteEndpoint(view.routeMarkers, view.terrain, world, plannedRoute.start, 0x67e8f9, 'H', 'Route start')
    addRouteEndpoint(view.routeMarkers, view.terrain, world, plannedRoute.destination, 0xffd166, 'S', 'Spice destination')
  }, [world, plannedRoute, comparisonPath, showRoute])
  if (webglUnavailable) return <div className="terrain-3d-fallback"><p>WebGL is unavailable. Showing the 2D terrain map.</p><MapCanvas world={world} harvester={harvester} showLocations={showLocations}/></div>
  return <div ref={hostRef} className="terrain-3d-host" role="img" aria-label="Interactive three-dimensional desert terrain with simulation locations"><button className="terrain-reset" type="button" onClick={() => resetCamera(viewRef.current)}>Reset view</button></div>
}
