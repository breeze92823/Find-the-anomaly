// Synthesised audio for the station lobby. No files: every sound is built from
// oscillators and noise on one AudioContext made on the first user gesture.
//
// Graph: voices -> bus (ui | sfx | amb) -> master lowpass (AUDIO.lowpass, so
// nothing is shrill) -> gentle compressor -> limiter -> out. One-shots go
// through voice(): a sound that played less than its own `gap` ago is skipped
// and no more than AUDIO.maxVoices sound at once, so rapid triggers never
// stack into a harsh, clipping pile.
import { AUDIO } from './config.js'

let ctx = null
let master = null
const bus = {}
const noise = {}
let voices = 0
const lastPlayed = new Map()
let muted = false
try {
  muted = localStorage.getItem(AUDIO.storageKey) === 'muted'
} catch {
  // Storage blocked.
}

function makeNoise(kind, seconds = 4) {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0
  let b0 = 0, b1 = 0, b2 = 0
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1
    if (kind === 'brown') {
      last = (last + 0.02 * w) / 1.02
      d[i] = last * 3.5
    } else if (kind === 'pink') {
      b0 = 0.997 * b0 + w * 0.029591
      b1 = 0.985 * b1 + w * 0.032534
      b2 = 0.95 * b2 + w * 0.048056
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.9
    } else d[i] = w * 0.5
  }
  const fade = 2048 // crossfade the seam so loops never click
  for (let i = 0; i < fade; i++) {
    const k = i / fade
    d[i] = d[i] * k + d[len - fade + i] * (1 - k)
  }
  return buf
}

function start() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume()
    return
  }
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return
  ctx = new AC()
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -18
  comp.knee.value = 12
  comp.ratio.value = 3
  comp.attack.value = 0.01
  comp.release.value = 0.25
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -3
  limiter.knee.value = 0
  limiter.ratio.value = 20
  limiter.attack.value = 0.002
  limiter.release.value = 0.1
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = AUDIO.lowpass
  lp.Q.value = 0.5
  master = ctx.createGain()
  master.gain.value = muted ? 0 : AUDIO.volume
  lp.connect(comp).connect(limiter).connect(master).connect(ctx.destination)
  for (const [name, level] of [['ui', AUDIO.ui], ['sfx', AUDIO.sfx], ['amb', AUDIO.ambience], ['step', AUDIO.footstep]]) {
    bus[name] = ctx.createGain()
    bus[name].gain.value = level
    bus[name].connect(lp)
  }
  noise.white = makeNoise('white', 2)
  noise.pink = makeNoise('pink', 6)
  noise.brown = makeNoise('brown', 6)
  startAmbience()
}

export function install() {
  const go = () => start()
  window.addEventListener('pointerdown', go, { capture: true })
  window.addEventListener('keydown', go, { capture: true })
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    if (document.hidden) ctx.suspend()
    else ctx.resume()
  })
}

export const isMuted = () => muted
export function toggleMuted() {
  muted = !muted
  try {
    localStorage.setItem(AUDIO.storageKey, muted ? 'muted' : 'on')
  } catch {
    // Ignore.
  }
  if (master) master.gain.setTargetAtTime(muted ? 0 : AUDIO.volume, ctx.currentTime, 0.08)
  return muted
}

// --- Building blocks ---------------------------------------------------------------
// Runs build(t, out) for a one-shot unless it is rate-limited or the voice pool is full.
// `out` is a gain node to connect sources to; `life` (s) frees the voice.
function voice(name, gap, life, busName, build, pan = 0) {
  if (!ctx || muted || ctx.state !== 'running') return
  const now = ctx.currentTime
  if (now - (lastPlayed.get(name) ?? -1) < gap) return
  if (voices >= AUDIO.maxVoices) return
  lastPlayed.set(name, now)
  voices++
  const out = ctx.createGain()
  let node = out
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner()
    p.pan.value = pan
    out.connect(p)
    node = p
  }
  node.connect(bus[busName])
  build(now + 0.005, out)
  setTimeout(() => {
    voices--
    out.disconnect()
  }, (life + 0.1) * 1000)
}

// Envelope: quick attack, exponential-ish decay (no clicks at either end).
function env(param, t, peak, attack, decay) {
  param.setValueAtTime(0.0001, t)
  param.linearRampToValueAtTime(peak, t + attack)
  param.setTargetAtTime(0.0001, t + attack, decay / 4)
}

function tone(out, t, freq, { type = 'sine', peak = 0.3, attack = 0.005, decay = 0.3, glide = 0 } = {}) {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (glide) o.frequency.exponentialRampToValueAtTime(freq * glide, t + decay)
  const g = ctx.createGain()
  env(g.gain, t, peak, attack, decay)
  o.connect(g).connect(out)
  o.start(t)
  o.stop(t + attack + decay + 0.1)
}

function burst(out, t, { kind = 'white', type = 'bandpass', freq = 1000, q = 1, peak = 0.3, attack = 0.003, decay = 0.12, sweep = 0 } = {}) {
  const s = ctx.createBufferSource()
  s.buffer = noise[kind]
  s.playbackRate.value = 0.9 + Math.random() * 0.2
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.setValueAtTime(freq, t)
  if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + decay)
  f.Q.value = q
  const g = ctx.createGain()
  env(g.gain, t, peak, attack, decay)
  s.connect(f).connect(g).connect(out)
  const off = Math.random() * (s.buffer.duration - 1)
  s.start(t, off)
  s.stop(t + attack + decay + 0.1)
}

// --- Ambience: room tone, ventilation, a slow mains hum and distant train passes ---
function loop(kind, filterType, freq, q, level) {
  const s = ctx.createBufferSource()
  s.buffer = noise[kind]
  s.loop = true
  const f = ctx.createBiquadFilter()
  f.type = filterType
  f.frequency.value = freq
  f.Q.value = q
  const g = ctx.createGain()
  g.gain.value = 0
  g.gain.setTargetAtTime(level, ctx.currentTime, 1.5) // fade in
  s.connect(f).connect(g).connect(bus.amb)
  s.start()
  return { g, f }
}

function startAmbience() {
  loop('brown', 'lowpass', 220, 0.6, 0.9) // the hall's low room tone
  const vent = loop('pink', 'bandpass', 700, 0.5, 0.18) // air handling
  // Slow drift on the vent so it breathes instead of droning.
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 0.07
  const depth = ctx.createGain()
  depth.gain.value = 0.06
  lfo.connect(depth).connect(vent.g.gain)
  lfo.start()
  // Soft 100 Hz light-fixture hum, barely there.
  const hum = ctx.createOscillator()
  hum.frequency.value = 100
  const hg = ctx.createGain()
  hg.gain.value = 0
  hg.gain.setTargetAtTime(0.025, ctx.currentTime, 2)
  hum.connect(hg).connect(bus.amb)
  hum.start()
}

// A train passing behind the platform wall: a swelling rumble that pans across,
// with soft wheel clacks over the joints.
export function distantTrain() {
  if (!ctx || ctx.state !== 'running') return
  const dir = Math.random() < 0.5 ? -1 : 1
  voice('train', 10, 11, 'amb', (t, out) => {
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null
    const s = ctx.createBufferSource()
    s.buffer = noise.brown
    s.loop = true
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.setValueAtTime(140, t)
    f.frequency.linearRampToValueAtTime(420, t + 4.5)
    f.frequency.linearRampToValueAtTime(140, t + 9.5)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(1.3, t + 4.5)
    g.gain.linearRampToValueAtTime(0.0001, t + 10)
    s.connect(f).connect(g)
    if (p) {
      p.pan.setValueAtTime(-0.7 * dir, t)
      p.pan.linearRampToValueAtTime(0.7 * dir, t + 10)
      g.connect(p).connect(out)
    } else g.connect(out)
    s.start(t)
    s.stop(t + 10.2)
    // Clacks: pairs of soft thumps, loudest as the train is nearest.
    for (let i = 0; i < 22; i++) {
      const at = t + 1.2 + i * 0.36 + (i % 2) * 0.09
      const near = 1 - Math.abs(at - t - 5) / 5
      burst(out, at, { kind: 'brown', type: 'lowpass', freq: 380, q: 0.8, peak: 0.35 * near * near, decay: 0.09 })
    }
  })
}

// --- One-shots ---------------------------------------------------------------------
let stepSide = 1
// Shoe on stone tile: a short mid tap plus a little low body, varied every step.
export function footstep(speed01 = 0.5) {
  stepSide = -stepSide
  voice('step', 0.12, 0.3, 'step', (t, out) => {
    const k = 0.75 + Math.random() * 0.35
    burst(out, t, { kind: 'pink', type: 'bandpass', freq: 900 + Math.random() * 500, q: 1.1, peak: (0.32 + speed01 * 0.25) * k, decay: 0.07 })
    burst(out, t, { kind: 'brown', type: 'lowpass', freq: 260, q: 0.7, peak: 0.5 * k, decay: 0.09 })
  }, stepSide * 0.08)
}

export function jump() {
  voice('jump', 0.2, 0.3, 'step', (t, out) => {
    burst(out, t, { kind: 'pink', type: 'lowpass', freq: 900, sweep: 1.6, peak: 0.16, attack: 0.02, decay: 0.16 })
  })
}

export function land(impact = 1) {
  voice('land', 0.15, 0.4, 'step', (t, out) => {
    const k = Math.min(1, 0.4 + impact * 0.6)
    burst(out, t, { kind: 'brown', type: 'lowpass', freq: 220, peak: 0.9 * k, decay: 0.16 })
    burst(out, t, { kind: 'pink', type: 'bandpass', freq: 800, q: 0.9, peak: 0.28 * k, decay: 0.08 })
  })
}

export function click() {
  voice('click', 0.05, 0.2, 'ui', (t, out) => {
    tone(out, t, 620, { type: 'triangle', peak: 0.22, decay: 0.07 })
    burst(out, t, { kind: 'pink', type: 'bandpass', freq: 1800, q: 2, peak: 0.08, decay: 0.02 })
  })
}

export function open() {
  voice('open', 0.15, 0.5, 'ui', (t, out) => {
    tone(out, t, 440, { type: 'sine', peak: 0.2, decay: 0.22 })
    tone(out, t + 0.07, 660, { type: 'sine', peak: 0.16, decay: 0.28 })
    burst(out, t, { kind: 'pink', type: 'bandpass', freq: 700, sweep: 2.2, q: 0.7, peak: 0.1, attack: 0.02, decay: 0.16 })
  })
}

export function close() {
  voice('close', 0.15, 0.4, 'ui', (t, out) => {
    tone(out, t, 600, { type: 'sine', peak: 0.16, decay: 0.16, glide: 0.7 })
  })
}

export function error() {
  voice('error', 0.25, 0.5, 'ui', (t, out) => {
    tone(out, t, 233, { type: 'triangle', peak: 0.22, decay: 0.16 })
    tone(out, t + 0.12, 196, { type: 'triangle', peak: 0.22, decay: 0.24 })
  })
}

// Coins: a few soft bell pings, pitch rising, kept under 2 kHz.
export function coins(count = 4) {
  voice('coins', 0.2, 1.2, 'sfx', (t, out) => {
    const notes = [784, 988, 1175, 1319, 1568]
    for (let i = 0; i < Math.min(count, notes.length); i++) {
      tone(out, t + i * 0.07, notes[i], { type: 'sine', peak: 0.16, decay: 0.45 })
      tone(out, t + i * 0.07, notes[i] * 2.01, { type: 'sine', peak: 0.03, decay: 0.2 })
    }
  })
}

export function purchase() {
  voice('purchase', 0.3, 1.2, 'sfx', (t, out) => {
    for (const [i, n] of [523, 659, 784, 1047].entries()) tone(out, t + i * 0.08, n, { type: 'triangle', peak: 0.15, decay: 0.4 })
  })
}

// Entering a zone: a soft two-note mallet.
export function zone() {
  voice('zone', 0.4, 0.8, 'sfx', (t, out) => {
    tone(out, t, 392, { type: 'sine', peak: 0.18, decay: 0.5 })
    tone(out, t + 0.09, 587, { type: 'sine', peak: 0.14, decay: 0.6 })
  })
}

// Countdown tick: wood block.
export function tick(final = false) {
  voice('tick', 0.3, 0.3, 'sfx', (t, out) => {
    tone(out, t, final ? 880 : 700, { type: 'sine', peak: 0.2, decay: 0.08, glide: 0.92 })
    burst(out, t, { kind: 'pink', type: 'bandpass', freq: 1200, q: 3, peak: 0.08, decay: 0.03 })
  })
}

// Station door chime ("ding-dong") + door hiss and slide.
export function doors(pan = 0) {
  voice('doors', 1, 2.2, 'sfx', (t, out) => {
    tone(out, t, 659, { type: 'sine', peak: 0.2, decay: 0.7 })
    tone(out, t + 0.45, 523, { type: 'sine', peak: 0.2, decay: 0.9 })
    burst(out, t + 0.9, { kind: 'pink', type: 'lowpass', freq: 2600, sweep: 0.3, q: 0.5, peak: 0.22, attack: 0.03, decay: 0.7 })
    burst(out, t + 1.05, { kind: 'brown', type: 'lowpass', freq: 300, peak: 0.4, attack: 0.05, decay: 0.5 })
  }, pan)
}

// Chest lid creak then a little shower of coins.
export function chest() {
  voice('chest', 0.5, 1.6, 'sfx', (t, out) => {
    burst(out, t, { kind: 'brown', type: 'bandpass', freq: 320, sweep: 1.5, q: 4, peak: 0.4, attack: 0.05, decay: 0.35 })
    for (let i = 0; i < 7; i++) {
      const n = 900 + Math.random() * 800
      tone(out, t + 0.3 + i * 0.06 + Math.random() * 0.03, n, { type: 'sine', peak: 0.08, decay: 0.25 })
    }
  })
}
