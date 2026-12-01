// Canvas painters for the metro wagon: painted steel walls, the barrel roof,
// ribbed carpet, rust-orange seat twill, laminate partitions, scratched dark
// metal, the tunnel wall seen through the windows, signs, the route map,
// passenger jackets, newspaper and book pages. Painted once (no image files).
import { fbm, heightToNormal, mulberry32 } from '../textures.js'
import { tex } from '../lobby/paint.js'

export { tex }

function cv(w, h = w) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

// Base colour modulated by tileable fbm (mottling), into the canvas pixels.
function mottle(c, hex, amount, cells, seed, octaves = 4) {
  const g = c.getContext('2d')
  const w = c.width
  const h = c.height
  const size = Math.max(w, h)
  const n = fbm(size, cells, octaves, seed)
  const img = g.createImageData(w, h)
  const [r, gg, b] = rgb(hex)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = 1 + (n[(y % size) * size + (x % size)] - 0.5) * amount
      const i = (y * w + x) * 4
      img.data[i] = Math.min(255, r * k)
      img.data[i + 1] = Math.min(255, gg * k)
      img.data[i + 2] = Math.min(255, b * k)
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  return g
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

// --- Painted steel wall: olive-beige enamel, mottled, grime run-downs, scuffs.
export function paintWall(hex, size = 512) {
  const c = cv(size)
  const g = mottle(c, hex, 0.22, 6, 71)
  const rnd = mulberry32(72)
  // Pitting / speckles in the enamel.
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(40,34,10,0.22)' : 'rgba(255,250,220,0.10)'
    g.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 1.5, 1 + rnd() * 1.5)
  }
  // Grime streaks running down.
  for (let i = 0; i < 40; i++) {
    const x = rnd() * size
    const y = rnd() * size
    const len = 30 + rnd() * 160
    const grad = g.createLinearGradient(x, y, x, y + len)
    grad.addColorStop(0, 'rgba(50,40,15,0.13)')
    grad.addColorStop(1, 'rgba(50,40,15,0)')
    g.fillStyle = grad
    g.fillRect(x, y, 1 + rnd() * 3, len)
  }
  // Scuffs and scratches.
  g.lineCap = 'round'
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = rnd() < 0.6 ? 'rgba(30,26,12,0.25)' : 'rgba(255,248,210,0.18)'
    g.lineWidth = 0.6 + rnd()
    const x = rnd() * size
    const y = rnd() * size
    const a = rnd() * Math.PI
    const l = 4 + rnd() * 22
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l)
    g.stroke()
  }
  return c
}

// --- Barrel roof: dark olive with the pressed ribs across it (repeat along the car).
export function paintCeiling(hex, size = 512) {
  const c = cv(size)
  const g = mottle(c, hex, 0.3, 5, 81)
  const rnd = mulberry32(82)
  // Ribs every 1/4 tile (u runs along the car).
  for (let i = 0; i < 4; i++) {
    const x = (i + 0.5) * (size / 4)
    const grad = g.createLinearGradient(x - 10, 0, x + 10, 0)
    grad.addColorStop(0, 'rgba(0,0,0,0)')
    grad.addColorStop(0.35, 'rgba(0,0,0,0.35)')
    grad.addColorStop(0.55, 'rgba(255,240,190,0.14)')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad
    g.fillRect(x - 10, 0, 20, size)
  }
  // Water stains / soot blotches.
  for (let i = 0; i < 12; i++) {
    const x = rnd() * size
    const y = rnd() * size
    const r = 15 + rnd() * 50
    const grad = g.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, 'rgba(20,16,5,0.25)')
    grad.addColorStop(1, 'rgba(20,16,5,0)')
    g.fillStyle = grad
    g.fillRect(x - r, y - r, r * 2, r * 2)
  }
  return c
}

// --- Ribbed carpet (black rubber-ish runner): colour + normal from the ribs.
export function paintCarpet(hex, size = 256) {
  const c = cv(size)
  const g = mottle(c, hex, 0.5, 8, 91, 5)
  const rnd = mulberry32(92)
  const h = new Float32Array(size * size)
  const ribs = 32
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      h[y * size + x] = 0.5 + 0.5 * Math.sin((x / size) * ribs * Math.PI * 2) + (rnd() - 0.5) * 0.3
    }
  }
  g.globalCompositeOperation = 'multiply'
  for (let x = 0; x < size; x += size / ribs) {
    g.fillStyle = 'rgba(0,0,0,0.35)'
    g.fillRect(x, 0, 2, size)
  }
  g.globalCompositeOperation = 'source-over'
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '120,115,105' : '60,58,55'},${0.15 + rnd() * 0.2})`
    g.fillRect(rnd() * size, rnd() * size, 1, 1)
  }
  return { color: c, normal: heightToNormal(h, size, 1.6) }
}

// --- Seat twill: rust orange, fine diagonal weave + normal.
export function paintFabric(hex, size = 256) {
  const c = cv(size)
  const g = mottle(c, hex, 0.18, 4, 101)
  const h = new Float32Array(size * size)
  const img = g.getImageData(0, 0, size, size)
  const period = 6
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = ((x + y) % period) / period
      const w = Math.sin(d * Math.PI * 2) * 0.5 + 0.5
      const cross = ((x - y + size * 4) % 3) === 0 ? 0.85 : 1
      const k = (0.78 + 0.3 * w) * cross
      const i = (y * size + x) * 4
      img.data[i] *= k
      img.data[i + 1] *= k
      img.data[i + 2] *= k
      h[y * size + x] = w
    }
  }
  g.putImageData(img, 0, 0)
  return { color: c, normal: heightToNormal(h, size, 2.2) }
}

// --- Laminate partition: dark red-brown with a faint wood grain.
export function paintLaminate(hex, size = 256) {
  const c = cv(size)
  const g = mottle(c, hex, 0.18, 3, 111)
  const rnd = mulberry32(112)
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(${rnd() < 0.5 ? '20,6,2' : '140,70,45'},${0.08 + rnd() * 0.08})`
    g.lineWidth = 1 + rnd() * 2
    const y = rnd() * size
    g.beginPath()
    g.moveTo(0, y)
    for (let x = 0; x <= size; x += 16) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 4)
    g.stroke()
  }
  return c
}

// --- Scratched dark metal (doors, frames, shelves) and brushed steel (poles).
export function paintMetal(hex, size = 256, seed = 121, scratches = 160) {
  const c = cv(size)
  const g = mottle(c, hex, 0.35, 5, seed)
  const rnd = mulberry32(seed + 1)
  for (let i = 0; i < scratches; i++) {
    g.strokeStyle = rnd() < 0.7 ? `rgba(200,200,190,${0.05 + rnd() * 0.12})` : 'rgba(0,0,0,0.3)'
    g.lineWidth = 0.5 + rnd() * 0.8
    const x = rnd() * size
    const y = rnd() * size
    const a = rnd() * Math.PI
    const l = 3 + rnd() * 30
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l)
    g.stroke()
  }
  // Rust / grime specks.
  for (let i = 0; i < 120; i++) {
    g.fillStyle = `rgba(${90 + rnd() * 40},${45 + rnd() * 20},20,${0.1 + rnd() * 0.2})`
    const r = rnd() * 2.5
    g.beginPath()
    g.arc(rnd() * size, rnd() * size, r, 0, 7)
    g.fill()
  }
  return c
}

export function paintBrushed(hex, size = 256) {
  const c = cv(size)
  const g = mottle(c, hex, 0.2, 4, 131)
  const rnd = mulberry32(132)
  for (let i = 0; i < 400; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,250' : '0,0,0'},${0.04 + rnd() * 0.06})`
    g.fillRect(0, rnd() * size, size, 1)
  }
  return c
}

// --- Heater grille on the bench plinth: slots.
export function paintGrille(size = 256) {
  const c = cv(size, size / 4)
  const g = c.getContext('2d')
  g.fillStyle = '#1b1714'
  g.fillRect(0, 0, size, size / 4)
  for (let x = 6; x < size; x += 10) {
    g.fillStyle = '#060504'
    g.fillRect(x, 10, 5, size / 4 - 20)
    g.fillStyle = 'rgba(255,230,190,0.07)'
    g.fillRect(x + 5, 10, 1, size / 4 - 20)
  }
  return c
}

// --- Tunnel wall (seen through the windows, scrolls with speed): concrete
// segments, cable bundles on brackets, ring joints. u runs along the car.
export function paintTunnel(w = 1024, h = 256) {
  const c = cv(w, h)
  const g = mottle(c, '#24221e', 0.6, 8, 141)
  const rnd = mulberry32(142)
  // Ring joints of the tunnel lining.
  for (let x = 0; x < w; x += w / 8) {
    g.fillStyle = 'rgba(0,0,0,0.55)'
    g.fillRect(x, 0, 5, h)
    g.fillStyle = 'rgba(255,240,210,0.06)'
    g.fillRect(x + 5, 0, 2, h)
  }
  // Wet streaks.
  for (let i = 0; i < 50; i++) {
    g.fillStyle = `rgba(0,0,0,${0.1 + rnd() * 0.2})`
    g.fillRect(rnd() * w, rnd() * h * 0.6, 1 + rnd() * 4, 20 + rnd() * 80)
  }
  // Cable bundles (mid height) with sag and highlights.
  const cables = [0.34, 0.38, 0.42, 0.47, 0.52]
  for (const [k, cy] of cables.entries()) {
    const y = cy * h
    g.strokeStyle = '#0b0a09'
    g.lineWidth = 3 + (k % 2) * 2
    g.beginPath()
    for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.abs(Math.sin((x / w) * Math.PI * 8)) * 4)
    g.stroke()
    g.strokeStyle = 'rgba(255,230,190,0.12)'
    g.lineWidth = 1
    g.beginPath()
    for (let x = 0; x <= w; x += 8) g.lineTo(x, y - 1.5 + Math.abs(Math.sin((x / w) * Math.PI * 8)) * 4)
    g.stroke()
  }
  // Brackets holding the cables.
  for (let x = 0; x < w; x += w / 8) {
    const bx = x + w / 16
    g.fillStyle = '#3c3a35'
    g.fillRect(bx, h * 0.3, 6, h * 0.26)
    g.fillStyle = 'rgba(0,0,0,0.6)'
    g.fillRect(bx + 6, h * 0.3, 2, h * 0.26)
  }
  // A low pipe and the dark trackbed edge.
  g.fillStyle = '#121110'
  g.fillRect(0, h * 0.78, w, 10)
  g.fillStyle = 'rgba(255,240,200,0.08)'
  g.fillRect(0, h * 0.78, w, 2)
  return c
}

// --- Bullet hole decal.
export function paintHole(size = 64) {
  const c = cv(size)
  const g = c.getContext('2d')
  const m = size / 2
  const grad = g.createRadialGradient(m, m, 0, m, m, m)
  grad.addColorStop(0, 'rgba(0,0,0,1)')
  grad.addColorStop(0.18, 'rgba(10,8,6,1)')
  grad.addColorStop(0.3, 'rgba(40,32,24,0.85)')
  grad.addColorStop(0.55, 'rgba(30,24,16,0.35)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  const rnd = mulberry32(151)
  g.strokeStyle = 'rgba(15,12,8,0.6)'
  for (let i = 0; i < 7; i++) {
    const a = rnd() * Math.PI * 2
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(m + Math.cos(a) * 6, m + Math.sin(a) * 6)
    g.lineTo(m + Math.cos(a) * (12 + rnd() * 14), m + Math.sin(a) * (12 + rnd() * 14))
    g.stroke()
  }
  return c
}

// --- Muzzle flash star.
export function paintFlash(size = 128) {
  const c = cv(size)
  const g = c.getContext('2d')
  const m = size / 2
  const grad = g.createRadialGradient(m, m, 0, m, m, m)
  grad.addColorStop(0, 'rgba(255,255,240,1)')
  grad.addColorStop(0.2, 'rgba(255,220,140,0.9)')
  grad.addColorStop(0.5, 'rgba(255,140,40,0.35)')
  grad.addColorStop(1, 'rgba(255,100,20,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  g.translate(m, m)
  for (let i = 0; i < 7; i++) {
    g.rotate((Math.PI * 2) / 7 + i * 0.13)
    const s = g.createLinearGradient(0, 0, m, 0)
    s.addColorStop(0, 'rgba(255,240,200,0.9)')
    s.addColorStop(1, 'rgba(255,160,60,0)')
    g.fillStyle = s
    g.beginPath()
    g.moveTo(0, -3)
    g.lineTo(m * (0.6 + (i % 3) * 0.15), 0)
    g.lineTo(0, 3)
    g.fill()
  }
  return c
}

// --- Ping marker (a ring with a diamond).
export function paintPing(size = 128) {
  const c = cv(size)
  const g = c.getContext('2d')
  const m = size / 2
  g.strokeStyle = '#ffffff'
  g.lineWidth = 6
  g.beginPath()
  g.arc(m, m, m - 10, 0, Math.PI * 2)
  g.stroke()
  g.fillStyle = '#ffd34a'
  g.beginPath()
  g.moveTo(m, m - 18)
  g.lineTo(m + 14, m)
  g.lineTo(m, m + 18)
  g.lineTo(m - 14, m)
  g.closePath()
  g.fill()
  return c
}

// --- Signs ---------------------------------------------------------------------
const SIGN = '600 34px "Oswald", "Arial Narrow", Impact, sans-serif'

// Route map above the doors: a line with station dots and names.
export function paintRouteMap(w = 512, h = 96) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  g.fillStyle = '#e9e2c9'
  g.fillRect(0, 0, w, h)
  g.strokeStyle = '#9a8f6c'
  g.lineWidth = 3
  g.strokeRect(2, 2, w - 4, h - 4)
  const y = h * 0.42
  g.strokeStyle = '#c2272d'
  g.lineWidth = 8
  g.beginPath()
  g.moveTo(26, y)
  g.lineTo(w - 26, y)
  g.stroke()
  const names = ['Depot', 'Ashgrove', 'Kirov Sq.', 'Lantern', 'Old Mill', 'Harbor', 'Mercy', 'Terminal']
  g.font = '500 13px "Oswald", "Arial Narrow", sans-serif'
  g.textAlign = 'center'
  names.forEach((n, i) => {
    const x = 26 + (i * (w - 52)) / (names.length - 1)
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(x, y, 8, 0, 7)
    g.fill()
    g.strokeStyle = '#c2272d'
    g.lineWidth = 3
    g.stroke()
    g.fillStyle = '#2b2620'
    g.fillText(n, x, y + (i % 2 ? -16 : 28))
  })
  return c
}

// Door sticker: "do not lean" pictogram.
export function paintDoorSticker(size = 128) {
  const c = cv(size)
  const g = c.getContext('2d')
  g.fillStyle = '#e8e2cf'
  roundRect(g, 4, 4, size - 8, size - 8, 14)
  g.fill()
  g.strokeStyle = '#c2272d'
  g.lineWidth = 9
  g.beginPath()
  g.arc(size / 2, size / 2 - 8, 38, 0, 7)
  g.stroke()
  g.fillStyle = '#26221d'
  // Leaning figure.
  g.beginPath()
  g.arc(size / 2 - 6, size / 2 - 30, 7, 0, 7)
  g.fill()
  g.save()
  g.translate(size / 2 - 4, size / 2 - 8)
  g.rotate(0.35)
  g.fillRect(-5, -16, 10, 36)
  g.restore()
  g.fillRect(size / 2 + 12, size / 2 - 44, 5, 70)
  g.strokeStyle = '#c2272d'
  g.lineWidth = 8
  g.beginPath()
  g.moveTo(size / 2 - 26, size / 2 + 18)
  g.lineTo(size / 2 + 26, size / 2 - 34)
  g.stroke()
  g.fillStyle = '#26221d'
  g.font = '600 15px "Oswald", "Arial Narrow", sans-serif'
  g.textAlign = 'center'
  g.fillText('DO NOT LEAN', size / 2, size - 14)
  return c
}

// Car number plate / small enamel signs.
export function paintPlate(text, w = 256, h = 96, bg = '#1c1b19', fg = '#e9dfb8') {
  const c = cv(w, h)
  const g = c.getContext('2d')
  g.fillStyle = bg
  roundRect(g, 2, 2, w - 4, h - 4, 10)
  g.fill()
  g.strokeStyle = 'rgba(255,255,255,0.25)'
  g.lineWidth = 3
  g.stroke()
  g.fillStyle = fg
  g.font = SIGN
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, w / 2, h / 2 + 2)
  return c
}

// Advertising card for the frames on the end walls.
export function paintAd(seed, w = 256, h = 160) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  const rnd = mulberry32(seed)
  const palettes = [['#2f4b5e', '#e9d6a1'], ['#6b2f2a', '#f1e3c2'], ['#33452d', '#e8e0c8'], ['#4b3a5e', '#efe2d0']]
  const [bg, fg] = palettes[seed % palettes.length]
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  const grad = g.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, 'rgba(255,255,255,0.12)')
  grad.addColorStop(1, 'rgba(0,0,0,0.3)')
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  g.fillStyle = fg
  g.globalAlpha = 0.85
  g.beginPath()
  g.arc(w * 0.75, h * 0.45, 34 + rnd() * 10, 0, 7)
  g.fill()
  g.globalAlpha = 1
  const lines = [['RIDE SAFE', 'Mind the gap'], ['SLEEP WELL', 'Mattresses since 1961'], ['READ MORE', 'City library, late hours'], ['STAY AWAKE', 'Strong coffee. Strong nights.']][seed % 4]
  g.font = '700 30px "Oswald", "Arial Narrow", Impact, sans-serif'
  g.fillText(lines[0], 16, 50)
  g.font = '400 15px "Oswald", "Arial Narrow", sans-serif'
  g.fillText(lines[1], 16, 76)
  g.fillRect(16, h - 30, 70, 4)
  return c
}

// --- Passengers ----------------------------------------------------------------
// Jacket front: lapels over a shirt, sometimes a tie. 128x128, face +Z of the torso.
export function paintJacket(base, shirt, tie, seed) {
  const s = 128
  const c = cv(s)
  const g = mottle(c, base, 0.25, 4, seed, 3)
  const m = s / 2
  g.fillStyle = shirt
  g.beginPath()
  g.moveTo(m - 22, 0)
  g.lineTo(m + 22, 0)
  g.lineTo(m, 64)
  g.closePath()
  g.fill()
  if (tie) {
    g.fillStyle = tie
    g.beginPath()
    g.moveTo(m - 5, 4)
    g.lineTo(m + 5, 4)
    g.lineTo(m + 7, 52)
    g.lineTo(m, 60)
    g.lineTo(m - 7, 52)
    g.closePath()
    g.fill()
  }
  // Lapels.
  g.fillStyle = 'rgba(0,0,0,0.35)'
  g.beginPath()
  g.moveTo(m - 22, 0)
  g.lineTo(m - 34, 0)
  g.lineTo(m - 4, 78)
  g.lineTo(m, 64)
  g.closePath()
  g.fill()
  g.beginPath()
  g.moveTo(m + 22, 0)
  g.lineTo(m + 34, 0)
  g.lineTo(m + 4, 78)
  g.lineTo(m, 64)
  g.closePath()
  g.fill()
  // Buttons and a pocket.
  g.fillStyle = 'rgba(0,0,0,0.6)'
  for (const y of [86, 104]) {
    g.beginPath()
    g.arc(m + 3, y, 2.5, 0, 7)
    g.fill()
  }
  g.fillStyle = 'rgba(255,255,255,0.06)'
  g.fillRect(m + 20, 74, 24, 3)
  return c
}

// Newspaper page: masthead, columns of grey "text", a photo block.
export function paintNewspaper(seed = 3, w = 256, h = 192) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  const rnd = mulberry32(seed)
  g.fillStyle = '#d9d3c1'
  g.fillRect(0, 0, w, h)
  g.fillStyle = '#26231f'
  g.font = '700 22px Georgia, serif'
  g.fillText('THE EVENING LINE', 12, 26)
  g.fillRect(10, 33, w - 20, 2)
  g.fillStyle = '#6b665c'
  g.fillRect(14, 44, 90, 60)
  for (let col = 0; col < 3; col++) {
    for (let y = col === 0 ? 112 : 44; y < h - 10; y += 6) {
      g.fillStyle = `rgba(40,36,30,${0.45 + rnd() * 0.3})`
      g.fillRect(14 + col * 80, y, 60 + rnd() * 12, 2)
    }
  }
  return c
}

export function paintPages(w = 128, h = 96) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  g.fillStyle = '#e7dfc8'
  g.fillRect(0, 0, w, h)
  const rnd = mulberry32(161)
  for (let y = 10; y < h - 8; y += 5) {
    g.fillStyle = `rgba(50,44,36,${0.35 + rnd() * 0.25})`
    g.fillRect(8, y, w / 2 - 16 - rnd() * 8, 1.5)
    g.fillRect(w / 2 + 8, y, w / 2 - 16 - rnd() * 8, 1.5)
  }
  g.fillStyle = 'rgba(0,0,0,0.25)'
  g.fillRect(w / 2 - 1, 0, 2, h)
  return c
}

// Phone screen: a feed of blurry cards (emissive).
export function paintPhone(w = 64, h = 128) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  g.fillStyle = '#cfe6ff'
  g.fillRect(0, 0, w, h)
  const rnd = mulberry32(171)
  for (let y = 6; y < h; y += 26) {
    g.fillStyle = `hsl(${200 + rnd() * 40},60%,${55 + rnd() * 20}%)`
    g.fillRect(5, y, w - 10, 14)
    g.fillStyle = 'rgba(40,60,90,0.4)'
    g.fillRect(5, y + 17, w * 0.6, 3)
  }
  return c
}

// --- The next car seen through the gangway window: a warm, blurred interior
// (light panels receding down a barrel roof, benches, the far door).
export function paintNextCar(w = 128, h = 176) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  const bg = g.createLinearGradient(0, 0, 0, h)
  bg.addColorStop(0, '#3a2f1c')
  bg.addColorStop(0.35, '#8a7444')
  bg.addColorStop(0.62, '#6b5732')
  bg.addColorStop(1, '#1c160d')
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  // Vanishing point a little above centre; walls converge to it.
  const vx = w / 2
  const vy = h * 0.42
  g.fillStyle = 'rgba(30,22,12,0.55)'
  g.beginPath()
  g.moveTo(0, h)
  g.lineTo(vx - 10, vy + 14)
  g.lineTo(vx + 10, vy + 14)
  g.lineTo(w, h)
  g.fill()
  // Benches either side (rust orange).
  g.fillStyle = 'rgba(130,60,28,0.85)'
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(vx + s * w * 0.5, h * 0.86)
    g.lineTo(vx + s * 14, vy + 16)
    g.lineTo(vx + s * 12, vy + 20)
    g.lineTo(vx + s * w * 0.5, h * 0.98)
    g.fill()
  }
  // Light panels receding.
  for (let i = 0; i < 6; i++) {
    const k = 1 / (1 + i * 0.9)
    const y = vy - 46 * k
    const pw = 26 * k
    const grad = g.createRadialGradient(vx, y, 0, vx, y, pw * 1.8)
    grad.addColorStop(0, 'rgba(255,246,214,0.95)')
    grad.addColorStop(1, 'rgba(255,220,150,0)')
    g.fillStyle = grad
    g.fillRect(vx - pw * 2, y - pw, pw * 4, pw * 2)
  }
  // Far door.
  g.fillStyle = 'rgba(14,11,8,0.9)'
  g.fillRect(vx - 6, vy - 4, 12, 20)
  // Grime and blur.
  const rnd = mulberry32(77)
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(20,14,6,${rnd() * 0.12})`
    g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 6, 2 + rnd() * 6)
  }
  return c
}

// --- A figure standing behind the gangway glass: shoulders, a neck far too long,
// a head tipped over. Black with soft edges (it is seen through dirty glass).
export function paintSilhouette(w = 128, h = 200) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  g.filter = 'blur(2px)'
  g.fillStyle = 'rgba(6,4,3,0.92)'
  // Shoulders and chest.
  g.beginPath()
  g.moveTo(w * 0.04, h)
  g.quadraticCurveTo(w * 0.1, h * 0.66, w * 0.36, h * 0.62)
  g.lineTo(w * 0.64, h * 0.62)
  g.quadraticCurveTo(w * 0.92, h * 0.66, w * 0.96, h)
  g.fill()
  // Long thin neck bending to one side.
  g.lineWidth = w * 0.1
  g.lineCap = 'round'
  g.strokeStyle = 'rgba(6,4,3,0.92)'
  g.beginPath()
  g.moveTo(w * 0.5, h * 0.64)
  g.bezierCurveTo(w * 0.5, h * 0.42, w * 0.6, h * 0.3, w * 0.62, h * 0.2)
  g.stroke()
  // Head tipped over.
  g.save()
  g.translate(w * 0.64, h * 0.14)
  g.rotate(0.5)
  g.beginPath()
  g.ellipse(0, 0, w * 0.16, h * 0.08, 0, 0, Math.PI * 2)
  g.fill()
  g.restore()
  // Two faint eye glints.
  g.filter = 'blur(1px)'
  g.fillStyle = 'rgba(255,40,20,0.85)'
  for (const x of [0.58, 0.7]) {
    g.beginPath()
    g.arc(w * x, h * 0.15 + (x - 0.58) * 20, 2.2, 0, Math.PI * 2)
    g.fill()
  }
  return c
}

// --- The monster's true face (decal over the faceless head): skin splitting in
// cracks with dark red under them, veins, bruised sockets. RGBA.
export function paintMonsterSkin(size = 256) {
  const c = cv(size)
  const g = c.getContext('2d')
  const rnd = mulberry32(666)
  const m = size / 2
  // Bruised hollows around the eyes and the mouth.
  for (const [x, y, r] of [[0.29, 0.38, 0.2], [0.71, 0.38, 0.2], [0.5, 0.78, 0.28]]) {
    const grad = g.createRadialGradient(size * x, size * y, 0, size * x, size * y, size * r)
    grad.addColorStop(0, 'rgba(40,6,8,0.9)')
    grad.addColorStop(0.5, 'rgba(70,20,22,0.45)')
    grad.addColorStop(1, 'rgba(60,20,20,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, size, size)
  }
  // Veins: branching thin lines.
  const vein = (x, y, a, len, wdt, depth) => {
    if (depth > 4 || len < 4) return
    g.lineWidth = wdt
    g.strokeStyle = `rgba(${90 + rnd() * 40},${10 + rnd() * 10},${20 + rnd() * 20},${0.55 + rnd() * 0.3})`
    g.beginPath()
    g.moveTo(x, y)
    let px = x
    let py = y
    const steps = 5
    for (let i = 0; i < steps; i++) {
      a += (rnd() - 0.5) * 0.7
      px += (Math.cos(a) * len) / steps
      py += (Math.sin(a) * len) / steps
      g.lineTo(px, py)
    }
    g.stroke()
    vein(px, py, a + 0.5, len * 0.62, wdt * 0.7, depth + 1)
    if (rnd() < 0.6) vein(px, py, a - 0.6, len * 0.55, wdt * 0.65, depth + 1)
  }
  for (let i = 0; i < 10; i++) vein(m + (rnd() - 0.5) * size * 0.3, m + (rnd() - 0.5) * size * 0.3, rnd() * Math.PI * 2, size * 0.22, 2.6, 0)
  // Cracks: jagged black with a red core.
  for (let i = 0; i < 7; i++) {
    let x = rnd() * size
    let y = rnd() < 0.5 ? 0 : rnd() * size
    let a = rnd() * Math.PI * 2
    g.beginPath()
    g.moveTo(x, y)
    const pts = [[x, y]]
    for (let k = 0; k < 9; k++) {
      a += (rnd() - 0.5) * 1.4
      x += Math.cos(a) * size * 0.05
      y += Math.sin(a) * size * 0.05
      pts.push([x, y])
    }
    for (const [lw, col] of [[5, 'rgba(10,2,2,0.95)'], [1.6, 'rgba(170,20,16,0.95)']]) {
      g.lineWidth = lw
      g.strokeStyle = col
      g.beginPath()
      pts.forEach(([px, py], j) => (j ? g.lineTo(px, py) : g.moveTo(px, py)))
      g.stroke()
    }
  }
  return c
}

// --- Inside the monster's mouth: a throat going dark, wet red at the edges.
export function paintMaw(w = 64, h = 128) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  const grad = g.createRadialGradient(w / 2, h * 0.55, 2, w / 2, h * 0.55, h * 0.6)
  grad.addColorStop(0, '#000000')
  grad.addColorStop(0.45, '#140203')
  grad.addColorStop(0.8, '#4a0609')
  grad.addColorStop(1, '#6e0c10')
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  // Ridges of the throat.
  g.strokeStyle = 'rgba(120,20,24,0.35)'
  for (let i = 0; i < 7; i++) {
    g.lineWidth = 2
    g.beginPath()
    g.ellipse(w / 2, h * 0.55, w * (0.12 + i * 0.06), h * (0.08 + i * 0.07), 0, 0, Math.PI * 2)
    g.stroke()
  }
  return c
}

// --- Grime (run/dressing.js): RGBA decals painted once ------------------------------

// A dark wet stain on the runner: irregular blob with a darker rim.
export function paintStain(size = 128, seed = 11) {
  const c = cv(size)
  const g = c.getContext('2d')
  const rnd = mulberry32(seed)
  const m = size / 2
  for (let i = 0; i < 14; i++) {
    const x = m + (rnd() - 0.5) * size * 0.45
    const y = m + (rnd() - 0.5) * size * 0.45
    const r = size * (0.12 + rnd() * 0.2)
    const grad = g.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, 'rgba(14,10,6,0.55)')
    grad.addColorStop(0.7, 'rgba(20,14,8,0.35)')
    grad.addColorStop(1, 'rgba(20,14,8,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, size, size)
  }
  return c
}

// A dropped newspaper sheet, creased.
export function paintLitter(w = 128, h = 96, seed = 5) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  const rnd = mulberry32(seed)
  g.fillStyle = '#cfc6ad'
  g.beginPath()
  g.moveTo(4, 6)
  g.lineTo(w - 8, 2)
  g.lineTo(w - 3, h - 10)
  g.lineTo(10, h - 3)
  g.closePath()
  g.fill()
  g.fillStyle = 'rgba(40,36,30,0.75)'
  for (let y = 14; y < h - 12; y += 5) for (let x = 12; x < w - 14; x += 34) g.fillRect(x, y, 26 * (0.6 + rnd() * 0.4), 2)
  g.fillRect(14, 8, w * 0.5, 4)
  g.strokeStyle = 'rgba(60,50,40,0.5)'
  g.lineWidth = 1.5
  for (let i = 0; i < 3; i++) {
    g.beginPath()
    g.moveTo(rnd() * w, 0)
    g.lineTo(rnd() * w, h)
    g.stroke()
  }
  // Footprint grime.
  g.fillStyle = 'rgba(30,24,18,0.35)'
  g.beginPath()
  g.ellipse(w * 0.62, h * 0.55, 14, 24, 0.4, 0, Math.PI * 2)
  g.fill()
  return c
}

// A handprint smeared down glass (dirty, or dark red when bloody).
export function paintHand(bloody = false, size = 128) {
  const c = cv(size)
  const g = c.getContext('2d')
  // Seen against the black tunnel: a pale greasy smudge, or bright wet red.
  const col = bloody ? [170, 18, 14] : [205, 196, 178]
  const f = (a) => `rgba(${col[0]},${col[1]},${col[2]},${a})`
  g.fillStyle = f(bloody ? 0.85 : 0.42)
  // Palm.
  g.beginPath()
  g.ellipse(64, 74, 22, 26, 0, 0, Math.PI * 2)
  g.fill()
  // Fingers.
  for (const [x, y, len, a] of [[44, 50, 30, -0.35], [56, 42, 36, -0.1], [69, 41, 37, 0.06], [82, 48, 32, 0.25], [88, 78, 22, 1.0]]) {
    g.save()
    g.translate(x, y)
    g.rotate(a)
    g.beginPath()
    g.ellipse(0, -len / 2, 6, len / 2, 0, 0, Math.PI * 2)
    g.fill()
    g.restore()
  }
  // Drag marks down from the palm.
  g.fillStyle = f(bloody ? 0.45 : 0.2)
  for (const x of [52, 62, 72]) g.fillRect(x, 90, 6, 34)
  return c
}

// Four claw gouges in paint: dark grooves with a pale scraped edge.
export function paintScratches(w = 128, h = 192, seed = 7) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  const rnd = mulberry32(seed)
  for (let i = 0; i < 4; i++) {
    const x0 = 22 + i * 24 + rnd() * 6
    const pts = []
    for (let k = 0; k <= 8; k++) pts.push([x0 + Math.sin(k * 0.7 + i) * 4 + k * 3, 10 + (k / 8) * (h - 24)])
    for (const [lw, col] of [[7, 'rgba(225,215,185,0.55)'], [3.5, 'rgba(18,14,10,0.9)']]) {
      g.lineWidth = lw
      g.lineCap = 'round'
      g.strokeStyle = col
      g.beginPath()
      pts.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y)))
      g.stroke()
    }
  }
  return c
}

// A long dark-red smear (something dragged).
export function paintSmear(w = 256, h = 96, seed = 13) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  const rnd = mulberry32(seed)
  for (let i = 0; i < 40; i++) {
    const x = (i / 40) * w
    const y = h / 2 + Math.sin(i * 0.3) * 10 + (rnd() - 0.5) * 8
    const r = 18 * (1 - i / 50) + rnd() * 6
    const grad = g.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, `rgba(70,6,6,${0.6 * (1 - i / 48)})`)
    grad.addColorStop(1, 'rgba(60,4,4,0)')
    g.fillStyle = grad
    g.fillRect(x - r, y - r, r * 2, r * 2)
  }
  return c
}

// A bullet-star crack in glass: radial lines and a ring.
export function paintCrack(size = 192, seed = 3) {
  const c = cv(size)
  const g = c.getContext('2d')
  const rnd = mulberry32(seed)
  const m = size / 2
  g.strokeStyle = 'rgba(235,240,240,0.7)'
  g.lineWidth = 1.2
  for (let i = 0; i < 14; i++) {
    let a = (i / 14) * Math.PI * 2 + rnd() * 0.3
    let x = m
    let y = m
    g.beginPath()
    g.moveTo(x, y)
    const len = m * (0.5 + rnd() * 0.5)
    for (let s = 0; s < 6; s++) {
      a += (rnd() - 0.5) * 0.4
      x += (Math.cos(a) * len) / 6
      y += (Math.sin(a) * len) / 6
      g.lineTo(x, y)
    }
    g.stroke()
  }
  for (const r of [10, 24]) {
    g.beginPath()
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2
      const rr = r * (0.8 + rnd() * 0.4)
      i ? g.lineTo(m + Math.cos(a) * rr, m + Math.sin(a) * rr) : g.moveTo(m + rr, m)
    }
    g.stroke()
  }
  g.fillStyle = 'rgba(255,255,255,0.5)'
  g.beginPath()
  g.arc(m, m, 4, 0, Math.PI * 2)
  g.fill()
  return c
}

// --- The driver's cab seen through the last gangway window: a dark console, the
// windscreen with the headlight beam running down the tunnel, the rails shining.
export function paintCab(w = 128, h = 176) {
  const c = cv(w, h)
  const g = c.getContext('2d')
  g.fillStyle = '#07090a'
  g.fillRect(0, 0, w, h)
  // Windscreen: the tunnel lit by the headlights, converging to a point.
  const vx = w / 2
  const vy = h * 0.36
  const beam = g.createRadialGradient(vx, vy + 10, 2, vx, vy + 10, h * 0.5)
  beam.addColorStop(0, 'rgba(255,244,210,0.95)')
  beam.addColorStop(0.15, 'rgba(210,200,170,0.55)')
  beam.addColorStop(0.6, 'rgba(60,58,50,0.25)')
  beam.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = beam
  g.fillRect(6, 10, w - 12, h * 0.5)
  // Rails.
  g.strokeStyle = 'rgba(230,230,220,0.8)'
  g.lineWidth = 2
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(vx + s * 3, vy + 12)
    g.lineTo(vx + s * w * 0.42, h * 0.6)
    g.stroke()
  }
  // Tunnel ribs.
  g.strokeStyle = 'rgba(40,38,34,0.7)'
  for (let i = 1; i < 6; i++) {
    const k = i / 6
    g.lineWidth = 1 + k * 3
    g.strokeRect(vx - k * w * 0.48, vy - k * h * 0.28 + 10, k * w * 0.96, k * h * 0.5)
  }
  // Windscreen frame + console with a few lit gauges.
  g.fillStyle = '#0c0d0e'
  g.fillRect(0, h * 0.6, w, h * 0.4)
  g.fillRect(0, 0, 8, h)
  g.fillRect(w - 8, 0, 8, h)
  g.fillRect(0, 0, w, 10)
  for (const [x, y, col] of [[24, 0.7, '#ff3a20'], [44, 0.72, '#ffd040'], [86, 0.7, '#40ff80'], [104, 0.74, '#ff3a20']]) {
    g.fillStyle = col
    g.beginPath()
    g.arc(x, h * y, 3, 0, Math.PI * 2)
    g.fill()
  }
  // The driver's seat back, empty.
  g.fillStyle = '#16120f'
  g.fillRect(vx - 18, h * 0.62, 36, h * 0.38)
  return c
}

// The Conductor's portrait for the tutorial's dialogue box: a pale young conductor with dark
// bobbed hair, a navy peaked cap with a gold badge, a dark coat and a red tie, on a dusk backdrop.
export function paintConductor(size = 256) {
  const c = cv(size)
  const g = c.getContext('2d')
  const s = size / 256
  g.scale(s, s)
  const bg = g.createRadialGradient(128, 110, 20, 128, 128, 150)
  bg.addColorStop(0, '#5a5878')
  bg.addColorStop(1, '#1b1a26')
  g.fillStyle = bg
  g.fillRect(0, 0, 256, 256)
  // Coat and shoulders.
  g.fillStyle = '#1c2034'
  g.beginPath()
  g.moveTo(28, 256)
  g.quadraticCurveTo(40, 196, 92, 184)
  g.lineTo(164, 184)
  g.quadraticCurveTo(216, 196, 228, 256)
  g.fill()
  // Collar, shirt and tie.
  g.fillStyle = '#e9e6ea'
  g.beginPath()
  g.moveTo(104, 184)
  g.lineTo(128, 226)
  g.lineTo(152, 184)
  g.fill()
  g.fillStyle = '#a3182a'
  g.beginPath()
  g.moveTo(122, 196)
  g.lineTo(134, 196)
  g.lineTo(138, 240)
  g.lineTo(128, 252)
  g.lineTo(118, 240)
  g.fill()
  // Neck and face.
  g.fillStyle = '#e6dcdc'
  g.fillRect(114, 160, 28, 30)
  g.beginPath()
  g.ellipse(128, 128, 44, 50, 0, 0, Math.PI * 2)
  g.fill()
  // Hair: a dark bob framing the face, a fringe under the cap.
  g.fillStyle = '#1a1620'
  g.beginPath()
  g.moveTo(80, 92)
  g.quadraticCurveTo(64, 150, 78, 188)
  g.lineTo(98, 184)
  g.quadraticCurveTo(88, 140, 98, 104)
  g.closePath()
  g.fill()
  g.beginPath()
  g.moveTo(176, 92)
  g.quadraticCurveTo(192, 150, 178, 188)
  g.lineTo(158, 184)
  g.quadraticCurveTo(168, 140, 158, 104)
  g.closePath()
  g.fill()
  g.beginPath()
  g.moveTo(84, 96)
  g.lineTo(172, 96)
  g.lineTo(166, 118)
  g.lineTo(150, 108)
  g.lineTo(138, 122)
  g.lineTo(124, 108)
  g.lineTo(110, 122)
  g.lineTo(98, 110)
  g.lineTo(88, 122)
  g.closePath()
  g.fill()
  // Eyes (tired, half-lidded) and a small mouth.
  for (const x of [110, 146]) {
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.ellipse(x, 140, 9, 6, 0, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#4b2d5e'
    g.beginPath()
    g.arc(x, 141, 5, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#1a1620'
    g.fillRect(x - 10, 133, 20, 4)
  }
  g.strokeStyle = '#9b6f72'
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(122, 166)
  g.quadraticCurveTo(128, 169, 134, 166)
  g.stroke()
  // The peaked cap: crown, band, peak, gold badge.
  g.fillStyle = '#25305a'
  g.beginPath()
  g.moveTo(70, 82)
  g.quadraticCurveTo(128, 30, 192, 76)
  g.lineTo(184, 98)
  g.lineTo(74, 98)
  g.closePath()
  g.fill()
  g.fillStyle = '#141a33'
  g.fillRect(74, 88, 110, 12)
  g.fillStyle = '#0c0f1e'
  g.beginPath()
  g.moveTo(70, 98)
  g.quadraticCurveTo(122, 116, 176, 100)
  g.lineTo(184, 98)
  g.quadraticCurveTo(124, 124, 66, 102)
  g.closePath()
  g.fill()
  g.fillStyle = '#d9b24a'
  g.beginPath()
  g.arc(128, 74, 7, 0, Math.PI * 2)
  g.fill()
  return c
}

// The handheld scanner's screen. state: 'idle' | 'scan' (k 0..1 progress) | 'human' | 'monster'.
export function paintScanScreen(c, state, k = 0) {
  const g = c.getContext('2d')
  const w = c.width
  const h = c.height
  const red = state === 'monster'
  const ink = red ? '#ff4a3a' : state === 'scan' ? '#ffb347' : '#5dff8a'
  g.fillStyle = red ? '#2a0605' : '#041a0b'
  g.fillRect(0, 0, w, h)
  // Scanlines.
  g.fillStyle = 'rgba(0,0,0,0.35)'
  for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1)
  // Corner brackets.
  g.strokeStyle = ink
  g.lineWidth = 5
  const m = 16
  const l = 26
  for (const [x, y, dx, dy] of [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]]) {
    g.beginPath()
    g.moveTo(x, y + dy * l)
    g.lineTo(x, y)
    g.lineTo(x + dx * l, y)
    g.stroke()
  }
  g.fillStyle = ink
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (state === 'human') {
    g.font = 'bold 46px Oswald, Impact, sans-serif'
    g.fillText('HUMAN', w / 2, h / 2 - 12)
    g.font = '20px Oswald, Impact, sans-serif'
    g.fillText('SUBJECT IS NORMAL', w / 2, h / 2 + 28)
  } else if (red) {
    g.font = 'bold 24px Oswald, Impact, sans-serif'
    g.fillText('ANOMALY DETECTED', w / 2, 34)
    // A body outline in glitchy bars.
    g.globalAlpha = 0.75
    for (let y = 52; y < h - 40; y += 6) {
      const half = y < 80 ? 12 : y < 120 ? 34 : 22
      g.fillRect(w / 2 - half + Math.sin(y * 1.7) * 4, y, half * 2, 3)
    }
    g.globalAlpha = 1
    g.fillRect(28, h - 34, w - 56, 24)
    g.fillStyle = '#2a0605'
    g.font = 'bold 18px Oswald, Impact, sans-serif'
    g.fillText('NOT HUMAN', w / 2, h - 22)
  } else if (state === 'scan') {
    g.font = 'bold 30px Oswald, Impact, sans-serif'
    g.fillText('SCANNING', w / 2, h / 2 - 16)
    g.strokeRect(40, h / 2 + 14, w - 80, 18)
    g.fillRect(44, h / 2 + 18, (w - 88) * Math.max(0, Math.min(1, k)), 10)
  } else {
    g.font = 'bold 26px Oswald, Impact, sans-serif'
    g.fillText('READY', w / 2, h / 2 - 12)
    g.font = '17px Oswald, Impact, sans-serif'
    g.fillText('HOLD ON A PASSENGER', w / 2, h / 2 + 22)
  }
}
