// Canvas painters for the station lobby: floor tiles, wall panels, signs,
// boards and the framed cat pictures. Painted once at load (no image files).
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three'
import { fbm, heightToNormal, mulberry32 } from '../textures.js'

const FONT = 'Fredoka, "Arial Black", sans-serif'
const COND = '"Arial Narrow", "Roboto Condensed", Impact, sans-serif'

function cv(w, h = w) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

export function tex(c, { srgb = true, repeat = null, aniso = 8 } = {}) {
  const t = new CanvasTexture(c)
  if (srgb) t.colorSpace = SRGBColorSpace
  if (repeat) {
    t.wrapS = t.wrapT = RepeatWrapping
    t.repeat.set(repeat[0], repeat[1])
  }
  t.anisotropy = aniso
  return t
}

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

// --- Floor: one 2x2 block of square tiles per texture tile, each tile a slightly
// different shade with worn grime, separated by dark grout (normal map carves the joints).
export function paintFloor({ floor, grout }, size = 512) {
  const per = 2
  const cell = size / per
  const joint = 3
  const noise = fbm(size, 4, 5, 77)
  const fine = fbm(size, 32, 2, 78)
  const rand = mulberry32(31)
  const shades = Array.from({ length: per * per }, () => 0.86 + rand() * 0.22)
  const base = hexRgb(floor)
  const g = hexRgb(grout)
  const color = cv(size)
  const ctx = color.getContext('2d')
  const img = ctx.createImageData(size, size)
  const height = new Float32Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const lx = x % cell
      const ly = y % cell
      const edge = Math.min(lx, ly, cell - 1 - lx, cell - 1 - ly)
      const tile = Math.floor(y / cell) * per + Math.floor(x / cell)
      let r, gg, b, h
      if (edge < joint) {
        const k = 0.85 + fine[i] * 0.3
        r = g[0] * k
        gg = g[1] * k
        b = g[2] * k
        h = 0.15 + (edge / joint) * 0.4
      } else {
        const bevel = edge < joint + 3 ? 0.9 + (edge - joint) * 0.03 : 1
        const k = shades[tile] * (0.82 + noise[i] * 0.3) * (0.94 + fine[i] * 0.12) * bevel
        r = base[0] * k
        gg = base[1] * k
        b = base[2] * k
        h = edge < joint + 3 ? 0.55 + (edge - joint) * 0.15 : 1
        h -= fine[i] * 0.04
      }
      img.data[i * 4] = r
      img.data[i * 4 + 1] = gg
      img.data[i * 4 + 2] = b
      img.data[i * 4 + 3] = 255
      height[i] = h
    }
  }
  ctx.putImageData(img, 0, 0)
  // Rough map: grout dull, tiles slightly polished with smudges.
  const rough = cv(size)
  const rctx = rough.getContext('2d')
  const rimg = rctx.createImageData(size, size)
  for (let i = 0; i < size * size; i++) {
    const v = height[i] < 0.6 ? 235 : 120 + noise[i] * 90
    rimg.data[i * 4] = rimg.data[i * 4 + 1] = rimg.data[i * 4 + 2] = v
    rimg.data[i * 4 + 3] = 255
  }
  rctx.putImageData(rimg, 0, 0)
  return { color, normal: heightToNormal(height, size, 2.2), rough }
}

// Wall: vertical boarded panels with faint grain, dark seams.
export function paintWall({ wall, wallDark }, w = 256, h = 512) {
  const c = cv(w, h)
  const ctx = c.getContext('2d')
  ctx.fillStyle = wall
  ctx.fillRect(0, 0, w, h)
  const rand = mulberry32(12)
  const boards = 4
  for (let b = 0; b < boards; b++) {
    const x = (b * w) / boards
    ctx.fillStyle = `rgba(0,0,0,${0.05 + rand() * 0.12})`
    ctx.fillRect(x, 0, w / boards, h)
    for (let s = 0; s < 40; s++) {
      ctx.strokeStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '90,60,40'},${0.05 + rand() * 0.08})`
      ctx.lineWidth = 1 + rand() * 2
      const gx = x + rand() * (w / boards)
      ctx.beginPath()
      ctx.moveTo(gx, 0)
      ctx.bezierCurveTo(gx + rand() * 6 - 3, h * 0.3, gx + rand() * 6 - 3, h * 0.7, gx + rand() * 4 - 2, h)
      ctx.stroke()
    }
    ctx.fillStyle = wallDark
    ctx.fillRect(x, 0, 4, h)
  }
  return c
}

// Spawn pad decal: the white rounded outline with a train-car pictogram (transparent background).
export function paintSpawnPad(size = 512) {
  const c = cv(size, size * 0.72)
  const ctx = c.getContext('2d')
  const W = c.width
  const H = c.height
  ctx.strokeStyle = '#f4f1ea'
  ctx.lineWidth = 26
  roundRect(ctx, 22, 22, W - 44, H - 44, 70)
  ctx.stroke()
  ctx.lineWidth = 10
  roundRect(ctx, 62, 62, W - 124, H - 124, 44)
  ctx.stroke()
  // Train pictogram.
  ctx.fillStyle = '#f4f1ea'
  const cx = W / 2
  const cy = H / 2
  roundRect(ctx, cx - 120, cy - 70, 240, 130, 34)
  ctx.fill()
  ctx.globalCompositeOperation = 'destination-out'
  roundRect(ctx, cx - 92, cy - 48, 76, 52, 10)
  ctx.fill()
  roundRect(ctx, cx + 16, cy - 48, 76, 52, 10)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx - 66, cy + 34, 12, 0, Math.PI * 2)
  ctx.arc(cx + 66, cy + 34, 12, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillRect(cx - 100, cy + 70, 30, 26)
  ctx.fillRect(cx + 70, cy + 70, 30, 26)
  // Scuffs: little bites out of the paint.
  const rand = mulberry32(5)
  ctx.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.2 + rand() * 0.5})`
    ctx.beginPath()
    ctx.arc(rand() * W, rand() * H, 1 + rand() * 3, 0, Math.PI * 2)
    ctx.fill()
  }
  return c
}

// Platform sign: black plate, coloured border, a title and a status line. Repainted live from the
// party state (lobby/index.js): "PLATFORM 3 / STEP IN TO START A PARTY", "JAYE'S PARTY /
// DECIDING...", "JAYE'S PARTY / HARD · 2/4 PLAYERS · OPEN". Text shrinks to fit.
export function paintPlatformSign(n, c = cv(512, 192), { title = `PLATFORM ${n}`, sub = 'STEP IN TO START A PARTY', edge = '#ffbf2a', subColor = '#ffcf5a' } = {}) {
  c.width = 512
  c.height = 192
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, 512, 192)
  ctx.fillStyle = '#0d0b0a'
  roundRect(ctx, 4, 4, 504, 184, 18)
  ctx.fill()
  ctx.strokeStyle = edge
  ctx.lineWidth = 7
  roundRect(ctx, 10, 10, 492, 172, 14)
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const fit = (text, weight, size, max) => {
    let px = size
    do ctx.font = `${weight} ${px--}px ${COND}`
    while (ctx.measureText(text).width > max && px > 14)
  }
  ctx.fillStyle = '#f5efe2'
  fit(title, 700, 64, 460)
  ctx.fillText(title, 256, 76)
  ctx.fillStyle = subColor
  fit(sub, 600, 32, 460)
  ctx.fillText(sub, 256, 136)
  return c
}

// The red "DEPARTS IN 12" badge over a bay's sign.
export function paintDepart(c, text) {
  c.width = 512
  c.height = 128
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, 512, 128)
  ctx.fillStyle = '#c8241c'
  roundRect(ctx, 6, 10, 500, 108, 22)
  ctx.fill()
  ctx.strokeStyle = '#ff8a7a'
  ctx.lineWidth = 5
  roundRect(ctx, 12, 16, 488, 96, 18)
  ctx.stroke()
  ctx.fillStyle = '#fff3e8'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 66px ${COND}`
  ctx.fillText(text, 256, 66)
  return c
}

// Player counter "0/4" with a yellow underline (repainted when it changes).
export function paintCounter(c, text) {
  c.width = 256
  c.height = 128
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, 256, 128)
  ctx.fillStyle = '#f7f1e4'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 70px ${COND}`
  ctx.fillText(text, 128, 54)
  ctx.fillStyle = '#ffb21a'
  ctx.fillRect(68, 104, 120, 9)
  return c
}

// The "/// PLATFORM ///" banner.
export function paintBanner(text) {
  const c = cv(1024, 160)
  const ctx = c.getContext('2d')
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#ffb21a'
  ctx.font = `italic 700 64px ${COND}`
  ctx.fillText('///', 180, 70)
  ctx.fillText('///', 844, 70)
  ctx.fillStyle = '#f7f1e4'
  ctx.font = `700 84px ${COND}`
  ctx.fillText(text, 512, 72)
  ctx.fillStyle = '#ffb21a'
  ctx.fillRect(60, 140, 904, 8)
  return c
}

// Shop roof sign.
export function paintShopSign() {
  const c = cv(512, 128)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#ffb81f'
  roundRect(ctx, 6, 6, 500, 116, 26)
  ctx.fill()
  ctx.fillStyle = '#2a1608'
  roundRect(ctx, 20, 18, 472, 92, 18)
  ctx.fill()
  ctx.fillStyle = '#ffcd3c'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 76px ${FONT}`
  ctx.fillText('SHOP', 256, 68)
  return c
}

// Menu board above the counter: chalkboard with tiny item rows.
export function paintMenuBoard() {
  const c = cv(256, 192)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#121212'
  ctx.fillRect(0, 0, 256, 192)
  ctx.strokeStyle = '#6b4a22'
  ctx.lineWidth = 10
  ctx.strokeRect(5, 5, 246, 182)
  ctx.font = `700 26px ${FONT}`
  ctx.fillStyle = '#ffd35a'
  ctx.fillText('MENU', 86, 40)
  ctx.font = `500 16px ${FONT}`
  const rows = ['Flashlight ..... 150', 'Lantern ......... 400', 'Polaroid ........ 650', 'Gold Ticket .. 1200']
  rows.forEach((r, i) => {
    ctx.fillStyle = i % 2 ? '#e8e2d2' : '#cfe8d0'
    ctx.fillText(r, 24, 76 + i * 28)
  })
  return c
}

// The red and gold Conductor Bundle poster.
export function paintConductorBoard() {
  const c = cv(512, 640)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#f1a51c'
  ctx.fillRect(0, 0, 512, 640)
  ctx.fillStyle = '#9b0f14'
  ctx.fillRect(18, 18, 476, 604)
  const grad = ctx.createLinearGradient(0, 0, 0, 640)
  grad.addColorStop(0, 'rgba(255,80,60,0.25)')
  grad.addColorStop(1, 'rgba(0,0,0,0.35)')
  ctx.fillStyle = grad
  ctx.fillRect(18, 18, 476, 604)
  // Title plate.
  ctx.fillStyle = '#1a0606'
  ctx.fillRect(40, 44, 432, 92)
  ctx.strokeStyle = '#f1a51c'
  ctx.lineWidth = 4
  ctx.strokeRect(44, 48, 424, 84)
  ctx.fillStyle = '#ffd36a'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `italic 700 50px Georgia, serif`
  ctx.fillText('CONDUCTOR BUNDLE', 256, 92)
  // Two item panels.
  for (const [x, label] of [[44, 'COAT'], [270, 'HAT + WHISTLE']]) {
    ctx.fillStyle = '#140808'
    ctx.fillRect(x, 168, 198, 300)
    ctx.strokeStyle = '#7a1a1a'
    ctx.strokeRect(x + 4, 172, 190, 292)
    ctx.fillStyle = '#ffcf5a'
    ctx.font = `700 22px ${FONT}`
    ctx.fillText(label, x + 99, 196)
    ctx.fillStyle = '#e8dcc0'
    ctx.font = `500 15px ${FONT}`
    for (let i = 0; i < 6; i++) {
      ctx.globalAlpha = 0.65
      ctx.fillRect(x + 22, 232 + i * 34, 120 - (i % 3) * 22, 10)
      ctx.globalAlpha = 1
    }
  }
  ctx.fillStyle = '#ffcf5a'
  ctx.font = `700 34px ${FONT}`
  ctx.fillText('2,500 COINS', 256, 530)
  ctx.fillStyle = '#f7efe0'
  ctx.font = `500 22px ${FONT}`
  ctx.fillText('Talk to The Conductor', 256, 580)
  return c
}

// The yellow-on-black Daily Quests panel.
export function paintQuestsSign() {
  const c = cv(256, 400)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#ffb81f'
  ctx.fillRect(0, 0, 256, 400)
  ctx.fillStyle = '#0f0c0a'
  ctx.fillRect(14, 14, 228, 372)
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.font = `italic 700 46px ${COND}`
  ctx.fillText('DAILY', 128, 82)
  ctx.fillText('QUESTS', 128, 136)
  // Clipboard icon.
  ctx.strokeStyle = '#ffb81f'
  ctx.lineWidth = 8
  roundRect(ctx, 80, 176, 96, 120, 12)
  ctx.stroke()
  ctx.fillStyle = '#ffb81f'
  ctx.fillRect(104, 166, 48, 20)
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(98, 206 + i * 28, 14, 10)
    ctx.fillRect(120, 208 + i * 28, 40, 6)
  }
  ctx.font = `italic 700 28px ${COND}`
  ctx.fillText('QUESTS', 128, 350)
  return c
}

// The leaderboard wall screen; `boards` = [{ title, icon, rows: [[name, value]] }].
export function paintLeaderboard(boards) {
  const W = 1536
  const H = 900
  const c = cv(W, H)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#100c0a'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#f5efe2'
  ctx.font = `700 76px ${COND}`
  ctx.textBaseline = 'middle'
  ctx.fillText('LEADERBOARDS', 150, 90)
  // Crown.
  ctx.strokeStyle = '#ffb21a'
  ctx.lineWidth = 7
  ctx.beginPath()
  ctx.moveTo(52, 118)
  ctx.lineTo(48, 62)
  ctx.lineTo(78, 92)
  ctx.lineTo(98, 56)
  ctx.lineTo(118, 92)
  ctx.lineTo(148, 62)
  ctx.lineTo(140, 118)
  ctx.closePath()
  ctx.stroke()
  ctx.fillStyle = '#ffb21a'
  ctx.fillRect(40, 150, W - 80, 6)
  const colW = (W - 100) / boards.length
  boards.forEach((b, i) => {
    const x = 50 + i * colW
    ctx.fillStyle = '#1b1310'
    roundRect(ctx, x + 6, 186, colW - 12, H - 220, 18)
    ctx.fill()
    ctx.strokeStyle = '#3a2416'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = '#ffb21a'
    ctx.font = `700 34px ${COND}`
    ctx.textAlign = 'center'
    ctx.fillText(`${b.icon}  ${b.title}`, x + colW / 2, 236)
    ctx.fillRect(x + 30, 268, colW - 60, 3)
    b.rows.forEach(([name, value], r) => {
      const y = 320 + r * 104
      ctx.fillStyle = r % 2 ? '#20160f' : '#271a11'
      roundRect(ctx, x + 22, y - 38, colW - 44, 80, 14)
      ctx.fill()
      ctx.fillStyle = ['#ffcf3a', '#e6e6e6', '#e08a3c', '#9a8f84', '#9a8f84'][r]
      ctx.beginPath()
      ctx.arc(x + 62, y + 2, 22, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#1a0f08'
      ctx.font = `700 28px ${FONT}`
      ctx.fillText(String(r + 1), x + 62, y + 4)
      ctx.textAlign = 'left'
      ctx.fillStyle = '#f2ece0'
      ctx.font = `600 27px ${FONT}`
      const max = colW - 220
      let n = name
      while (ctx.measureText(n).width > max && n.length > 3) n = n.slice(0, -1)
      ctx.fillText(n === name ? n : n + '…', x + 98, y + 4)
      ctx.textAlign = 'right'
      ctx.fillStyle = '#ffd36a'
      ctx.font = `700 27px ${FONT}`
      ctx.fillText(value, x + colW - 38, y + 4)
      ctx.textAlign = 'center'
    })
  })
  return c
}

// A cartoon cat with its mouth open, for the framed wall pictures.
export function paintCat(seed = 1) {
  const c = cv(256, 224)
  const ctx = c.getContext('2d')
  const rand = mulberry32(seed)
  const bg = ctx.createRadialGradient(128, 100, 10, 128, 112, 170)
  bg.addColorStop(0, '#d8b48a')
  bg.addColorStop(1, '#5b3a24')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 256, 224)
  const fur = rand() < 0.5 ? '#e7a25a' : '#d98a3e'
  // Ears.
  ctx.fillStyle = fur
  for (const s of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(128 + s * 30, 70)
    ctx.lineTo(128 + s * 78, 18)
    ctx.lineTo(128 + s * 86, 96)
    ctx.fill()
    ctx.fillStyle = '#f3b8a8'
    ctx.beginPath()
    ctx.moveTo(128 + s * 44, 70)
    ctx.lineTo(128 + s * 74, 36)
    ctx.lineTo(128 + s * 78, 86)
    ctx.fill()
    ctx.fillStyle = fur
  }
  // Head + white muzzle.
  ctx.beginPath()
  ctx.ellipse(128, 120, 86, 76, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#f7efe4'
  ctx.beginPath()
  ctx.ellipse(128, 150, 54, 48, 0, 0, Math.PI * 2)
  ctx.fill()
  // Stripes.
  ctx.strokeStyle = 'rgba(140,70,20,0.6)'
  ctx.lineWidth = 6
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath()
    ctx.moveTo(128 + i * 18, 50)
    ctx.lineTo(128 + i * 12, 78)
    ctx.stroke()
  }
  // Squinting eyes.
  ctx.strokeStyle = '#2a1a10'
  ctx.lineWidth = 7
  ctx.lineCap = 'round'
  for (const s of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(128 + s * 26, 108)
    ctx.quadraticCurveTo(128 + s * 44, 96, 128 + s * 60, 108)
    ctx.stroke()
  }
  // Open mouth + tongue.
  ctx.fillStyle = '#5a1212'
  ctx.beginPath()
  ctx.ellipse(128, 160, 28, 30, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#e86a7a'
  ctx.beginPath()
  ctx.ellipse(128, 176, 18, 12, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#e88b8b'
  ctx.beginPath()
  ctx.moveTo(118, 126)
  ctx.lineTo(138, 126)
  ctx.lineTo(128, 138)
  ctx.fill()
  // Varnish + vignette so it reads as an old print.
  const v = ctx.createRadialGradient(128, 112, 60, 128, 112, 170)
  v.addColorStop(0, 'rgba(0,0,0,0)')
  v.addColorStop(1, 'rgba(20,8,0,0.55)')
  ctx.fillStyle = v
  ctx.fillRect(0, 0, 256, 224)
  return c
}

// Yellow/black hazard stripes (chest bands, platform edges).
export function paintHazard(w = 256, h = 64, a = '#ffbe1a', b = '#151210') {
  const c = cv(w, h)
  const ctx = c.getContext('2d')
  ctx.fillStyle = a
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = b
  for (let x = -h; x < w + h; x += h) {
    ctx.beginPath()
    ctx.moveTo(x, h)
    ctx.lineTo(x + h / 2, h)
    ctx.lineTo(x + h, 0)
    ctx.lineTo(x + h / 2, 0)
    ctx.fill()
  }
  return c
}

// Floating marker icon disc (shop bag / gift) with a "FREE" style caption below.
export function paintMarker(kind, caption = '') {
  const c = cv(256, caption ? 320 : 256)
  const ctx = c.getContext('2d')
  ctx.fillStyle = 'rgba(30,20,10,0.55)'
  ctx.beginPath()
  ctx.arc(128, 120, 100, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#ffc94a'
  ctx.lineWidth = 10
  ctx.stroke()
  // Pointer under the disc.
  ctx.fillStyle = '#ffc94a'
  ctx.beginPath()
  ctx.moveTo(112, 216)
  ctx.lineTo(144, 216)
  ctx.lineTo(128, 238)
  ctx.fill()
  ctx.strokeStyle = '#ffe7a8'
  ctx.lineWidth = 9
  ctx.lineJoin = 'round'
  if (kind === 'bag') {
    roundRect(ctx, 86, 92, 84, 72, 10)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(128, 92, 20, Math.PI, 0)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(110, 122)
    ctx.lineTo(146, 122)
    ctx.stroke()
  } else {
    roundRect(ctx, 82, 104, 92, 64, 6)
    ctx.stroke()
    ctx.strokeRect(76, 86, 104, 20)
    ctx.beginPath()
    ctx.moveTo(128, 86)
    ctx.lineTo(128, 168)
    ctx.moveTo(128, 86)
    ctx.bezierCurveTo(100, 54, 88, 84, 128, 86)
    ctx.moveTo(128, 86)
    ctx.bezierCurveTo(156, 54, 168, 84, 128, 86)
    ctx.stroke()
  }
  // Red notification dot.
  ctx.fillStyle = '#e8322e'
  ctx.beginPath()
  ctx.arc(196, 40, 20, 0, Math.PI * 2)
  ctx.fill()
  if (caption) {
    ctx.font = `700 46px ${FONT}`
    ctx.textAlign = 'center'
    ctx.lineWidth = 8
    ctx.strokeStyle = '#1a0f05'
    ctx.strokeText(caption, 128, 288)
    ctx.fillStyle = '#ffffff'
    ctx.fillText(caption, 128, 288)
  }
  return c
}

// Soft floor glow (radial) used under lamps and at the platform bays.
export function paintGlow(size = 128) {
  const c = cv(size)
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.4, 'rgba(255,255,255,0.45)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  return c
}

// Vertical fade (bright bottom -> clear top) for the light columns rising from the bays.
export function paintRise(w = 32, h = 256) {
  const c = cv(w, h)
  const ctx = c.getContext('2d')
  const g = ctx.createLinearGradient(0, h, 0, 0)
  g.addColorStop(0, 'rgba(255,255,255,0.9)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.35)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  return c
}

// Fern frond leaf (alpha) for the planters.
export function paintFrond(w = 128, h = 256) {
  const c = cv(w, h)
  const ctx = c.getContext('2d')
  ctx.strokeStyle = '#1f5a1c'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(w / 2, h)
  ctx.quadraticCurveTo(w / 2 + 6, h / 2, w / 2, 4)
  ctx.stroke()
  for (let i = 0; i < 14; i++) {
    const t = i / 14
    const y = h - 14 - t * (h - 30)
    const len = (1 - t) * w * 0.42 + 6
    for (const s of [-1, 1]) {
      ctx.fillStyle = i % 2 ? '#2f7a2a' : '#3d8f33'
      ctx.beginPath()
      ctx.moveTo(w / 2, y)
      ctx.quadraticCurveTo(w / 2 + s * len * 0.6, y - 16, w / 2 + s * len, y - 6)
      ctx.quadraticCurveTo(w / 2 + s * len * 0.5, y + 2, w / 2, y + 6)
      ctx.fill()
    }
  }
  return c
}
