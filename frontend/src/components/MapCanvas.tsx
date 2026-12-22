import { useEffect, useRef, useState } from 'react'
import type { Point, World } from '../types'

type Props = { world: World; harvester?: Point; showLocations?: boolean }
type RGB = readonly [number, number, number]
type TerrainField = { canvas: HTMLCanvasElement; elevation: Float32Array; width: number; height: number }
type MapGeometry = {
  logicalWidth: number; logicalHeight: number; terrain: { x: number; y: number; width: number; height: number }
  worldWidth: number; worldHeight: number; dpr: number; backingWidth: number; backingHeight: number
  worldToCanvas(point: Point): Point; tileCenter(x: number, y: number): Point; worldAtCanvas(x: number, y: number): Point
}

const FIELD_SIZE = 640
const TERRAIN_X = 42
const TERRAIN_Y = 10
const AXIS_RIGHT = 10
const AXIS_BOTTOM = 28
const terrainCache = new WeakMap<World, TerrainField>()
const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const mix = (a: RGB, b: RGB, t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
const gradients = [[1, 0], [.7071, .7071], [0, 1], [-.7071, .7071], [-1, 0], [-.7071, -.7071], [0, -1], [.7071, -.7071]] as const

function hash2(x: number, y: number, seed: number) {
  let h = Math.imul(x ^ seed, 0x45d9f3b) ^ Math.imul(y + seed, 0x119de1f3)
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h ^= h >>> 16
  return (h >>> 0) / 4294967295
}
function gradientNoise(x: number, y: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fade(fx), v = fade(fy)
  const gradient = (gx: number, gy: number, dx: number, dy: number) => {
    const g = gradients[Math.floor(hash2(gx, gy, seed) * 8)]
    return g[0] * dx + g[1] * dy
  }
  const a = gradient(ix, iy, fx, fy), b = gradient(ix + 1, iy, fx - 1, fy)
  const c = gradient(ix, iy + 1, fx, fy - 1), d = gradient(ix + 1, iy + 1, fx - 1, fy - 1)
  return lerp(lerp(a, b, u), lerp(c, d, u), v) * 1.4142
}
function fractal(x: number, y: number, seed: number, octaves = 4) {
  let total = 0, amplitude = .56, frequency = 1, norm = 0
  for (let octave = 0; octave < octaves; octave++) {
    total += gradientNoise(x * frequency, y * frequency, seed + octave * 1013) * amplitude
    norm += amplitude; amplitude *= .5; frequency *= 2.03
  }
  return total / norm
}
function smoothGridSample(grid: Float32Array, width: number, height: number, x: number, y: number) {
  const gx = clamp(x, 0, width - 1), gy = clamp(y, 0, height - 1), x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1)
  const tx = fade(gx - x0), ty = fade(gy - y0)
  return lerp(lerp(grid[y0 * width + x0], grid[y0 * width + x1], tx), lerp(grid[y1 * width + x0], grid[y1 * width + x1], tx), ty)
}
function makeGeometry(world: World, dpr: number): MapGeometry {
  const logicalWidth = TERRAIN_X + FIELD_SIZE + AXIS_RIGHT, logicalHeight = TERRAIN_Y + FIELD_SIZE + AXIS_BOTTOM
  const terrain = { x: TERRAIN_X, y: TERRAIN_Y, width: FIELD_SIZE, height: FIELD_SIZE }
  const geometry: MapGeometry = {
    logicalWidth, logicalHeight, terrain, worldWidth: world.width, worldHeight: world.height, dpr,
    backingWidth: Math.round(logicalWidth * dpr), backingHeight: Math.round(logicalHeight * dpr),
    worldToCanvas: p => ({ x: terrain.x + (p.x + .5) * terrain.width / world.width, y: terrain.y + (p.y + .5) * terrain.height / world.height }),
    tileCenter: (x, y) => ({ x: terrain.x + (x + .5) * terrain.width / world.width, y: terrain.y + (y + .5) * terrain.height / world.height }),
    worldAtCanvas: (x, y) => ({ x: (x - terrain.x) * world.width / terrain.width, y: (y - terrain.y) * world.height / terrain.height }),
  }
  return geometry
}
function buildMaterialFields(world: World) {
  const size = world.width * world.height, rock = new Float32Array(size), dune = new Float32Array(size)
  // Fixed, separable Gaussian kernel: no per-pixel neighborhood changes or edge jumps.
  const kernel = [.04576, .11186, .20847, .26780, .20847, .11186, .04576], tempRock = new Float32Array(size), tempDune = new Float32Array(size)
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    const index = y * world.width + x, tile = world.terrain[y][x]
    tempRock[index] = tile === 'rock' ? 1 : 0; tempDune[index] = tile === 'dune' ? 1 : 0
  }
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    let r = 0, d = 0
    for (let k = -3; k <= 3; k++) { const sx = clamp(x + k, 0, world.width - 1), w = kernel[k + 3], i = y * world.width + sx; r += tempRock[i] * w; d += tempDune[i] * w }
    rock[y * world.width + x] = r; dune[y * world.width + x] = d
  }
  const horizontalRock = rock.slice(), horizontalDune = dune.slice()
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    let r = 0, d = 0
    for (let k = -3; k <= 3; k++) { const sy = clamp(y + k, 0, world.height - 1), w = kernel[k + 3], i = sy * world.width + x; r += horizontalRock[i] * w; d += horizontalDune[i] * w }
    rock[y * world.width + x] = r; dune[y * world.width + x] = d
  }
  return { rock, dune }
}
function elevationAt(wx: number, wy: number, world: World, rock: number, dune: number) {
  const nx = wx / world.width, ny = wy / world.height, seed = world.seed
  // Two independent low-frequency warps bend and rotate the dune/ridge structures.
  const warpX = fractal(nx * 2.2 + 7.1, ny * 2.2 - 3.4, seed + 31, 3)
  const warpY = fractal(nx * 2.2 - 8.7, ny * 2.2 + 5.8, seed + 73, 3)
  const qx = nx * 5 + warpX * .9, qy = ny * 5 + warpY * .9
  const broad = fractal(qx, qy, seed + 101, 5), detail = fractal(nx * 13 + warpX, ny * 13 + warpY, seed + 211, 3)
  const ridgeNoise = fractal(nx * 4.2 + warpX * 1.1, ny * 4.2 + warpY * 1.1, seed + 307, 4)
  const duneRidge = Math.pow(1 - Math.abs(ridgeNoise), 2.15)
  const basin = fractal(nx * 2.7 - warpY * .45, ny * 2.7 + warpX * .45, seed + 401, 4)
  const rockMass = Math.max(0, broad + .12) * (0.4 + rock * 1.45)
  const duneRelief = duneRidge * (.035 + dune * .19)
  return broad * .31 + detail * .045 + (basin - .5) * .14 + rockMass + duneRelief + rock * .12
}
function renderField(world: World, geometry: MapGeometry): TerrainField {
  const cached = terrainCache.get(world); if (cached) return cached
  const width = FIELD_SIZE, height = FIELD_SIZE, elevations = new Float32Array(width * height), rockField = new Float32Array(width * height), duneField = new Float32Array(width * height), materials = buildMaterialFields(world)
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    const mapPoint = geometry.worldAtCanvas(geometry.terrain.x + (px + .5) * geometry.terrain.width / width, geometry.terrain.y + (py + .5) * geometry.terrain.height / height)
    const wx = mapPoint.x, wy = mapPoint.y
    const rock = smoothGridSample(materials.rock, world.width, world.height, wx - .5, wy - .5), dune = smoothGridSample(materials.dune, world.width, world.height, wx - .5, wy - .5)
    const i = py * width + px; rockField[i] = rock; duneField[i] = dune; elevations[i] = elevationAt(wx, wy, world, rock, dune)
  }
  const scratch = document.createElement('canvas'); scratch.width = width; scratch.height = height
  const rasterCtx = scratch.getContext('2d'); if (!rasterCtx) throw new Error('Canvas 2D is unavailable')
  const image = rasterCtx.createImageData(width, height), sand: RGB = [94, 57, 34], dune: RGB = [166, 105, 52], rock: RGB = [53, 47, 41]
  const worldPerPixel = world.width / width, verticalScale = .23, lx = -.48, ly = -.56, lz = .68, lightLength = Math.hypot(lx, ly, lz), lightX = lx / lightLength, lightY = ly / lightLength, lightZ = lz / lightLength
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, left = elevations[y * width + Math.max(0, x - 1)], right = elevations[y * width + Math.min(width - 1, x + 1)], up = elevations[Math.max(0, y - 1) * width + x], down = elevations[Math.min(height - 1, y + 1) * width + x]
    const gx = (right - left) / (2 * worldPerPixel) * verticalScale, gy = (down - up) / (2 * worldPerPixel) * verticalScale
    const nx = -gx, ny = -gy, nz = 1, normalLength = Math.hypot(nx, ny, nz), illumination = clamp(.83 + .32 * ((nx / normalLength) * lightX + (ny / normalLength) * lightY + (nz / normalLength) * lightZ), .72, 1.12)
    const rockWeight = rockField[i], duneWeight = duneField[i]
    const h = elevations[i], sandColor = mix(sand, dune, clamp(.38 + h * .42, .08, .8)), colored = mix(mix(sandColor, dune, clamp(duneWeight * .8)), rock, clamp(rockWeight * .9))
    const grain = (hash2(x, y, world.seed + 997) - .5) * 2, index = i * 4
    image.data[index] = clamp((colored[0] * illumination + grain) / 255) * 255; image.data[index + 1] = clamp((colored[1] * illumination + grain) / 255) * 255; image.data[index + 2] = clamp((colored[2] * illumination + grain) / 255) * 255; image.data[index + 3] = 255
  }
  rasterCtx.putImageData(image, 0, 0)
  const field = { canvas: scratch, elevation: elevations, width, height }; terrainCache.set(world, field)
  return field
}
function interpolate(a: number, b: number, level: number) { const denominator = b - a; return denominator === 0 ? .5 : clamp((level - a) / denominator) }
function drawContours(ctx: CanvasRenderingContext2D, field: TerrainField, geometry: MapGeometry) {
  const { terrain } = geometry, { width, height, elevation } = field
  let min = Infinity, max = -Infinity
  for (let i = 0; i < elevation.length; i++) { min = Math.min(min, elevation[i]); max = Math.max(max, elevation[i]) }
  const interval = Math.max(.055, (max - min) / 13), first = Math.ceil(min / interval) * interval
  const px = terrain.width / width, py = terrain.height / height
  for (let level = first, count = 0; level <= max && count < 18; level += interval, count++) {
    ctx.beginPath(); ctx.strokeStyle = count % 4 === 0 ? 'rgba(247,194,115,.20)' : 'rgba(246,188,104,.105)'; ctx.lineWidth = count % 4 === 0 ? .75 : .5
    for (let y = 0; y < height - 1; y++) for (let x = 0; x < width - 1; x++) {
      const i = y * width + x, a = elevation[i], b = elevation[i + 1], c = elevation[i + width], d = elevation[i + width + 1]
      let crossings = 0, x0 = 0, y0 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0, x3 = 0, y3 = 0
      if ((a < level) !== (b < level)) { const t = interpolate(a, b, level); x0 = x + t; y0 = y; crossings++ }
      if ((b < level) !== (d < level)) { const t = interpolate(b, d, level); if (crossings === 0) { x0 = x + 1; y0 = y + t } else if (crossings === 1) { x1 = x + 1; y1 = y + t } else if (crossings === 2) { x2 = x + 1; y2 = y + t } else { x3 = x + 1; y3 = y + t }; crossings++ }
      if ((c < level) !== (d < level)) { const t = interpolate(c, d, level); if (crossings === 0) { x0 = x + t; y0 = y + 1 } else if (crossings === 1) { x1 = x + t; y1 = y + 1 } else if (crossings === 2) { x2 = x + t; y2 = y + 1 } else { x3 = x + t; y3 = y + 1 }; crossings++ }
      if ((a < level) !== (c < level)) { const t = interpolate(a, c, level); if (crossings === 0) { x0 = x; y0 = y + t } else if (crossings === 1) { x1 = x; y1 = y + t } else if (crossings === 2) { x2 = x; y2 = y + t } else { x3 = x; y3 = y + t }; crossings++ }
      if (crossings === 2) { ctx.moveTo(terrain.x + x0 * px, terrain.y + y0 * py); ctx.lineTo(terrain.x + x1 * px, terrain.y + y1 * py) }
      else if (crossings === 4) {
        const centerHigh = (a + b + c + d) / 4 >= level
        const ax = terrain.x + x0 * px, ay = terrain.y + y0 * py, bx = terrain.x + x1 * px, by = terrain.y + y1 * py, cx = terrain.x + x2 * px, cy = terrain.y + y2 * py, dx = terrain.x + x3 * px, dy = terrain.y + y3 * py
        if (centerHigh) { ctx.moveTo(ax, ay); ctx.lineTo(dx, dy); ctx.moveTo(bx, by); ctx.lineTo(cx, cy) } else { ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.moveTo(cx, cy); ctx.lineTo(dx, dy) }
      }
    }
    ctx.stroke()
  }
}
function drawPin(ctx: CanvasRenderingContext2D, geometry: MapGeometry, point: Point, color: string, symbol: string, label: string) {
  const { x, y } = geometry.worldToCanvas(point)
  ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = 8; ctx.fillStyle = '#21160f'; ctx.strokeStyle = color; ctx.lineWidth = 2
  ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0; ctx.fillStyle = color; ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(symbol, x, y + .5)
  ctx.font = '11px system-ui'; const textWidth = ctx.measureText(label).width, rightLabelX = x + 11, labelX = rightLabelX + textWidth + 12 > geometry.logicalWidth ? x - textWidth - 17 : rightLabelX
  ctx.fillStyle = 'rgba(20,15,11,.9)'; ctx.strokeStyle = `${color}88`; ctx.lineWidth = .75; ctx.beginPath(); ctx.roundRect(labelX, y - 10, textWidth + 12, 20, 4); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#f3e4cb'; ctx.textAlign = 'left'; ctx.fillText(label, labelX + 6, y)
  ctx.restore()
}
function drawAxes(ctx: CanvasRenderingContext2D, geometry: MapGeometry) {
  const { terrain, worldWidth, worldHeight } = geometry
  ctx.save(); ctx.strokeStyle = 'rgba(245,193,120,.10)'; ctx.fillStyle = 'rgba(255,239,215,.82)'; ctx.font = '11px ui-monospace,monospace'; ctx.lineWidth = .7
  for (let i = 0; i <= worldWidth; i += 4) { const x = terrain.x + i * terrain.width / worldWidth; ctx.beginPath(); ctx.moveTo(x, terrain.y); ctx.lineTo(x, terrain.y + terrain.height); ctx.stroke(); ctx.textAlign = 'center'; ctx.fillText(String(i).padStart(2, '0'), x, terrain.y + terrain.height + 19) }
  for (let i = 0; i <= worldHeight; i += 4) { const y = terrain.y + i * terrain.height / worldHeight; ctx.beginPath(); ctx.moveTo(terrain.x, y); ctx.lineTo(terrain.x + terrain.width, y); ctx.stroke(); ctx.textAlign = 'right'; ctx.fillText(String(worldHeight - i).padStart(2, '0'), terrain.x - 7, y + 4) }
  ctx.strokeStyle = 'rgba(234,178,98,.65)'; ctx.lineWidth = 1; ctx.strokeRect(terrain.x, terrain.y, terrain.width, terrain.height)
  const cx = terrain.x + terrain.width - 22, cy = terrain.y + 25
  ctx.fillStyle = 'rgba(16,13,10,.76)'; ctx.beginPath(); ctx.roundRect(cx - 16, cy - 19, 32, 44, 5); ctx.fill(); ctx.fillStyle = '#f1e2c9'; ctx.textAlign = 'center'; ctx.font = 'bold 10px system-ui'; ctx.fillText('N', cx, cy - 6); ctx.fillStyle = '#f0b95f'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - 7, cy + 13); ctx.lineTo(cx, cy + 9); ctx.lineTo(cx + 7, cy + 13); ctx.closePath(); ctx.fill()
  ctx.restore()
}
export default function MapCanvas({ world, harvester, showLocations = true }: Props) {
  const terrainRef = useRef<HTMLCanvasElement>(null), overlayRef = useRef<HTMLCanvasElement>(null)
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio || 1, 2))
  useEffect(() => { const update = () => setDpr(Math.min(window.devicePixelRatio || 1, 2)); window.addEventListener('resize', update); return () => window.removeEventListener('resize', update) }, [])
  const geometry = makeGeometry(world, dpr)
  useEffect(() => {
    const canvas = terrainRef.current, ctx = canvas?.getContext('2d'); if (!canvas || !ctx) return
    canvas.width = geometry.backingWidth; canvas.height = geometry.backingHeight; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, geometry.logicalWidth, geometry.logicalHeight)
    const field = renderField(world, geometry)
    // drawImage obeys the DPR transform; putImageData is confined to the logical-size scratch canvas.
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(field.canvas, geometry.terrain.x, geometry.terrain.y, geometry.terrain.width, geometry.terrain.height)
    drawContours(ctx, field, geometry)
  }, [world, dpr])
  useEffect(() => {
    const canvas = overlayRef.current, ctx = canvas?.getContext('2d'); if (!canvas || !ctx) return
    canvas.width = geometry.backingWidth; canvas.height = geometry.backingHeight; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, geometry.logicalWidth, geometry.logicalHeight)
    drawAxes(ctx, geometry)
    if (showLocations) { world.spice_fields.forEach((p, i) => drawPin(ctx, geometry, p, '#ffd05d', 'S', `Spice ${i + 1}`)); world.settlements.forEach((p, i) => drawPin(ctx, geometry, p, '#f3e9d6', '⌂', `Settlement ${i + 1}`)); world.water_stations.forEach((p, i) => drawPin(ctx, geometry, p, '#72d9e4', 'W', `Water ${i + 1}`)) }
    if (harvester) drawPin(ctx, geometry, harvester, '#ff9f36', 'H', 'Harvester')
  }, [world, harvester, showLocations, dpr])
  return <div className="map-canvas-stack" style={{ aspectRatio: `${geometry.logicalWidth} / ${geometry.logicalHeight}` }}><canvas className="terrain-canvas terrain-layer" ref={terrainRef} aria-hidden="true"/><canvas className="terrain-canvas overlay-layer" ref={overlayRef} aria-label="Topographic desert terrain map with coordinates and simulation locations"/></div>
}
