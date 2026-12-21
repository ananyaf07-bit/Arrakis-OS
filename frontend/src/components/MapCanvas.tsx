import { useEffect, useRef } from 'react'
import type { World } from '../types'
const colors = { sand: '#b78342', dune: '#e2ad52', rock: '#4b4742' }
export default function MapCanvas({ world }: { world: World }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current, ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const cell = 16
    canvas.width = world.width * cell; canvas.height = world.height * cell
    world.terrain.forEach((row, y) => row.forEach((tile, x) => { ctx.fillStyle = colors[tile]; ctx.fillRect(x * cell, y * cell, cell, cell) }))
    const marker = (points: World['spice_fields'], color: string, symbol: string) => points.forEach(({ x, y }) => {
      const cx = x * cell + cell / 2, cy = y * cell + cell / 2
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = '#171511'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(symbol, cx, cy + .5)
    })
    marker(world.spice_fields, '#f6d56d', 'S'); marker(world.settlements, '#f4eee2', '⌂'); marker(world.water_stations, '#72c9d1', 'W')
  }, [world])
  return <div className="canvas-frame"><canvas ref={canvasRef} aria-label="40 by 40 simulated desert terrain map" /></div>
}
