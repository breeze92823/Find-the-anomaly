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
let verbIn = null
let hallIn = null // long hall reverb for the score and the stingers
let masterLP = null
let inRide = false
let wantMusic = false
let muted = false
// Phones and tablets: the audio thread has far less headroom. Past it the output
// stutters (buffers repeat: a "corrupted", overlapping sound) and can drop out for a
// while, so the graph is lighter there: equal-power panning instead of HRTF, a
// shorter hall, no oversampling, a smaller voice pool and bigger audio buffers.
const LITE = (() => {
  try {
    return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0
  } catch {
    return false
  }
})()
// iOS Safari has played contexts made at a non-hardware sample rate distorted, so the
// lower rate below is for the other phones/tablets (Android) only.
const IOS = (() => {
  try {
    return /iP(hone|ad|od)/.test(navigator.platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  } catch {
    return false
  }
})()
// Every voice is low-passed at AUDIO.lowpass (6.5 kHz) and nothing is synthesised above
// ~6 kHz, so a 24 kHz context (12 kHz Nyquist) sounds the same and halves the audio
// thread's work for every node (convolvers included). The browser resamples to the device.
const LITE_RATE = LITE && !IOS ? AUDIO.liteSampleRate : 0
const PAN_MODEL = LITE ? 'equalpower' : 'HRTF'
const MAX_VOICES = LITE ? AUDIO.liteVoices : AUDIO.maxVoices
const MAX_CRITICAL = LITE ? AUDIO.liteCritical : AUDIO.maxCritical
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
    // 'suspended' (autoplay, tab switch) or iOS 'interrupted' (call, overload): any tap brings it back.
    if (ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {})
    return
  }
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return
  try {
    ctx = new AC({ latencyHint: LITE ? 'playback' : 'interactive', ...(LITE_RATE ? { sampleRate: LITE_RATE } : {}) })
  } catch {
    try {
      ctx = new AC({ latencyHint: LITE ? 'playback' : 'interactive' })
    } catch {
      ctx = new AC()
    }
  }
  // The system may stop the context on its own (mobile audio focus, an underrun):
  // try to resume it as soon as the page is visible.
  ctx.addEventListener?.('statechange', () => {
    if (ctx.state !== 'running' && ctx.state !== 'closed' && !document.hidden) ctx.resume().catch(() => {})
  })
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -18
  comp.knee.value = 12
  comp.ratio.value = 3
  comp.attack.value = 0.01
  comp.release.value = 0.25
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -6
  limiter.knee.value = 2
  limiter.ratio.value = 20
  limiter.attack.value = 0.003
  limiter.release.value = 0.15
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = AUDIO.lowpass
  lp.Q.value = 0.5
  masterLP = lp
  master = ctx.createGain()
  master.gain.value = muted ? 0 : AUDIO.volume
  // Soft clipper last: when many sounds stack, peaks round off instead of
  // hard-clipping into crackle. It is exactly linear below SOFT_KNEE, so normal
  // levels pass untouched (the old full-range tanh curve coloured every sound).
  // The shaper only sees -1..1, so the signal is halved going in and the curve
  // maps that back up: it handles peaks up to 2.0 before the browser clamps.
  const pre = ctx.createGain()
  pre.gain.value = 0.5
  const clip = ctx.createWaveShaper()
  const SOFT_KNEE = 0.8
  const curve = new Float32Array(4097)
  for (let i = 0; i < curve.length; i++) {
    const x = ((i / (curve.length - 1)) * 2 - 1) * 2
    const a = Math.abs(x)
    const y = a <= SOFT_KNEE ? a : SOFT_KNEE + (1 - SOFT_KNEE) * Math.tanh((a - SOFT_KNEE) / (1 - SOFT_KNEE))
    curve[i] = Math.sign(x) * y
  }
  clip.curve = curve
  clip.oversample = LITE ? 'none' : '2x'
  lp.connect(comp).connect(limiter).connect(master).connect(pre).connect(clip).connect(ctx.destination)
  for (const [name, level] of [['ui', AUDIO.ui], ['sfx', AUDIO.sfx], ['amb', AUDIO.ambience], ['step', AUDIO.footstep], ['ride', AUDIO.ride], ['train', AUDIO.ride * AUDIO.train], ['music', AUDIO.music], ['scare', AUDIO.scare]]) {
    bus[name] = ctx.createGain()
    bus[name].gain.value = level
    bus[name].connect(lp)
  }
  // Small metal-box reverb for the wagon (shots, voices): synthetic impulse response.
  verbIn = ctx.createGain()
  // Phones: mono impulses (one convolution instead of two) and shorter tails; the
  // convolvers run all ride long (the score feeds the hall), so they are the graph's
  // biggest steady cost.
  const conv = ctx.createConvolver()
  conv.buffer = makeImpulse(LITE ? 0.5 : 0.75, 3.2)
  verbIn.connect(conv).connect(lp)
  hallIn = ctx.createGain()
  const hall = ctx.createConvolver()
  hall.buffer = makeImpulse(LITE ? 1.3 : 3.6, 2.4)
  hallIn.connect(hall).connect(lp)
  noise.white = makeNoise('white', 2)
  noise.pink = makeNoise('pink', 6)
  noise.brown = makeNoise('brown', 6)
  if (inRide) startRide()
  if (wantMusic) startMusic()
}

function makeImpulse(seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds)
  const chans = LITE ? 1 : 2
  const buf = ctx.createBuffer(chans, len, ctx.sampleRate)
  for (let ch = 0; ch < chans; ch++) {
    const d = buf.getChannelData(ch)
    for (let i = 0; i < len; i++) {
      const t = i / len
      // Dense early reflections off the steel walls, then a quick tail.
      const early = i < ctx.sampleRate * 0.03 ? 1.6 : 1
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * early
    }
  }
  return buf
}

export function install() {
  const go = () => start()
  window.addEventListener('pointerdown', go, { capture: true })
  window.addEventListener('keydown', go, { capture: true })
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    if (document.hidden) ctx.suspend().catch(() => {})
    else ctx.resume().catch(() => {})
  })
}

let ducked = false // an ad break is playing: silent without touching the player's own mute setting
export function duckForAd(on) {
  ducked = on
  if (master) master.gain.setTargetAtTime(muted || ducked ? 0 : AUDIO.volume, ctx.currentTime, 0.05)
}
export const isMuted = () => muted
export function toggleMuted() {
  muted = !muted
  try {
    localStorage.setItem(AUDIO.storageKey, muted ? 'muted' : 'on')
  } catch {
    // Ignore.
  }
  if (master) master.gain.setTargetAtTime(muted || ducked ? 0 : AUDIO.volume, ctx.currentTime, 0.08)
  return muted
}

// --- Building blocks ---------------------------------------------------------------
// Runs build(t, out) for a one-shot unless it is rate-limited or the voice pool is full.
// `out` is a gain node to connect sources to; `life` (s) frees the voice.
// critical voices (the scares) ignore the pool limit, never the rate limit.
function voice(name, gap, life, busName, build, pan = 0, critical = false) {
  if (!ctx || muted || ctx.state !== 'running') return
  const now = ctx.currentTime
  if (now - (lastPlayed.get(name) ?? -1) < gap) return
  if (voices >= MAX_VOICES && !critical) return
  // Even the scares have a ceiling: past it a pile-up only turns into mush.
  if (voices >= MAX_VOICES + MAX_CRITICAL) return
  lastPlayed.set(name, now)
  voices++
  const out = ctx.createGain()
  // Auto-mix: each sound already playing pulls a new one down a little, so a burst of
  // stacked one-shots (shot + stinger + shriek + relay...) does not slam the limiter.
  out.gain.value = 1 / Math.sqrt(1 + AUDIO.stackDuck * (voices - 1))
  let node = out
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner()
    p.pan.value = pan
    out.connect(p)
    node = p
  }
  node.connect(bus[busName])
  build(now + 0.005, out)
  // Free the slot when it is done, but fade before disconnecting: a voice still
  // ringing (a long tail) must never be chopped off with a click.
  setTimeout(() => {
    voices = Math.max(0, voices - 1)
    if (!ctx) return
    out.gain.cancelScheduledValues(ctx.currentTime)
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.02)
    setTimeout(() => out.disconnect(), 200)
  }, (life + 0.1) * 1000)
}

// Envelope: quick attack, exponential-ish decay, then a short fade to true zero
// before the source stops (setTargetAtTime alone leaves ~2% of the peak, which
// clicked when the oscillator was cut).
function env(param, t, peak, attack, decay) {
  param.setValueAtTime(0.0001, t)
  param.linearRampToValueAtTime(peak, t + attack)
  param.setTargetAtTime(0.0001, t + attack, decay / 4)
  param.setTargetAtTime(0, t + attack + decay, 0.012)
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

// --- Lobby: no constant background bed (no room tone, vent or hum), only the
// occasional distant train pass behind the platform wall ---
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
    g.gain.linearRampToValueAtTime(1.3 * AUDIO.lobbyTrain, t + 4.5)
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
      burst(out, at, { kind: 'brown', type: 'lowpass', freq: 380, q: 0.8, peak: 0.35 * AUDIO.lobbyTrain * near * near, decay: 0.09 })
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

// =====================================================================================
// The ride: everything heard inside the metro wagon. Continuous layers (rumble, wheel
// roar, traction motor whine, tunnel wind, lamp hum) follow the train's speed; rail
// joints, rattles, creaks, squeals, sparks and the riders' small noises are placed in
// 3D (HRTF panners) around the listener, which follows the camera.
// =====================================================================================
let ride = null

export function enterRide() {
  inRide = true
  if (!ctx) return // starts with the first gesture
  startRide()
}

export function exitRide() {
  inRide = false
  if (!ctx) return
  if (!ride) return
  retire(ride, 0.4, 2500, 'ride')
  ride = null
}

function startRide() {
  if (ride || !ctx) return
  clearFading('ride')
  const out = ctx.createGain()
  out.gain.value = 0.0001
  out.gain.setTargetAtTime(1, ctx.currentTime, 0.8)
  out.connect(bus.train)
  const stop = []
  const src = (kind) => {
    const s = ctx.createBufferSource()
    s.buffer = noise[kind]
    s.loop = true
    s.start(ctx.currentTime, Math.random() * 3)
    stop.push(s)
    return s
  }
  const filt = (type, freq, q = 0.7) => {
    const f = ctx.createBiquadFilter()
    f.type = type
    f.frequency.value = freq
    f.Q.value = q
    return f
  }
  const gain = (v) => {
    const g = ctx.createGain()
    g.gain.value = v
    return g
  }
  // Body rumble of the car on its bogies.
  const rumbleF = filt('lowpass', 110, 0.8)
  src('brown').connect(rumbleF).connect(gain(1.25)).connect(out)
  // Wheel / rail roar.
  const roarF = filt('bandpass', 320, 0.55)
  const roarG = gain(0.34)
  src('pink').connect(roarF).connect(roarG).connect(out)
  // Tunnel wind leaking through the door seals, breathing slowly.
  const windF = filt('bandpass', 1500, 0.45)
  const windG = gain(0.045)
  src('pink').connect(filt('highpass', 700)).connect(windF).connect(windG).connect(out)
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 0.11
  const lfoG = gain(0.025)
  lfo.connect(lfoG).connect(windG.gain)
  lfo.start()
  stop.push(lfo)
  // Traction motor: a low growl plus a faint inverter whine, both tracking speed.
  // Phones: these and the ballast hum below sit at -60 dB or lower under a train bus
  // that is barely audible already (and mostly below what phone speakers play), so
  // they are left out there rather than spending the audio thread on them.
  if (LITE) {
    ride = { out, stop, roarF, roarG, rumbleF, motor: null, whine: null, windF }
    return
  }
  const motor = ctx.createOscillator()
  motor.type = 'sawtooth'
  motor.frequency.value = 44
  const motorF = filt('lowpass', 340, 1.2)
  motor.connect(motorF).connect(gain(0.05)).connect(out)
  motor.start()
  const whine = ctx.createOscillator()
  whine.frequency.value = 620
  whine.connect(gain(0.0055)).connect(out)
  whine.start()
  stop.push(motor, whine)
  // Fluorescent ballast hum.
  const hum = ctx.createOscillator()
  hum.frequency.value = 100
  hum.connect(gain(0.018)).connect(out)
  const hum2 = ctx.createOscillator()
  hum2.frequency.value = 200
  hum2.connect(gain(0.005)).connect(out)
  hum.start()
  hum2.start()
  stop.push(hum, hum2)
  ride = { out, stop, roarF, roarG, rumbleF, motor, whine, windF }
}

// Speed in m/s (about 13..18): moves the roar, the motor pitch and the wind.
// Called per frame, applied ~8 times a second (the glides are 0.5 s+ anyway), so the
// params' automation timelines stay short.
let rideSpeedAt = 0
export function setRideSpeed(v) {
  if (!ride) return
  const t = ctx.currentTime
  if (t - rideSpeedAt < 0.12) return
  rideSpeedAt = t
  const k = v / 16
  ride.roarF.frequency.setTargetAtTime(220 + v * 9, t, 0.5)
  ride.roarG.gain.setTargetAtTime(0.22 + k * 0.14, t, 0.5)
  ride.rumbleF.frequency.setTargetAtTime(80 + v * 2.5, t, 0.5)
  ride.motor?.frequency.setTargetAtTime(30 + v * 1.0, t, 0.6)
  ride.whine?.frequency.setTargetAtTime(380 + v * 16, t, 0.6)
  ride.windF.frequency.setTargetAtTime(900 + v * 45, t, 0.8)
}

// The listener rides on the camera.
export function setListener(camera) {
  if (!ctx) return
  const e = camera.matrixWorld.elements
  const l = ctx.listener
  const fx = -e[8]
  const fy = -e[9]
  const fz = -e[10]
  // Plain values, never automation: an automated listener puts every panner on the
  // per-sample path, which (with a camera that sways every frame) overloaded the
  // audio thread on phones.
  if (l.positionX) {
    l.positionX.value = e[12]
    l.positionY.value = e[13]
    l.positionZ.value = e[14]
    l.forwardX.value = fx
    l.forwardY.value = fy
    l.forwardZ.value = fz
    l.upX.value = e[4]
    l.upY.value = e[5]
    l.upZ.value = e[6]
  } else {
    l.setPosition(e[12], e[13], e[14])
    l.setOrientation(fx, fy, fz, e[4], e[5], e[6])
  }
}

// A 3D source feeding `out`; returns the node to connect sources to.
function at(out, p, ref = 1.2, model = PAN_MODEL) {
  const pn = ctx.createPanner()
  pn.panningModel = LITE ? 'equalpower' : model
  pn.distanceModel = 'inverse'
  pn.refDistance = ref
  pn.rolloffFactor = 1
  pn.maxDistance = 60
  if (pn.positionX) {
    pn.positionX.value = p.x
    pn.positionY.value = p.y
    pn.positionZ.value = p.z
  } else pn.setPosition(p.x, p.y, p.z)
  pn.connect(out)
  return pn
}

function verb(out, amount) {
  if (!verbIn) return
  const g = ctx.createGain()
  g.gain.value = amount
  out.connect(g).connect(verbIn)
  setTimeout(() => g.disconnect(), 3000)
}

const rideOk = () => ctx && !muted && ctx.state === 'running' && ride

// Rail joint: each axle of both bogies strikes it in turn: "ta-tak ... ta-tak".
// front/rear: world positions under the two bogies; gap = metres between them; v = speed.
let joints = 0
export function railJoint(front, rear, gap, v, strength = 1) {
  if (!rideOk()) return
  const t0 = ctx.currentTime + 0.01
  const axle = 2.4 / v
  const hits = [[front, 0], [front, axle], [rear, gap / v], [rear, gap / v + axle]]
  if (joints >= 2) return
  joints++
  const out = ctx.createGain()
  out.connect(ride.out)
  const nodes = new Map([[front, at(out, front, 2.2, 'equalpower')], [rear, at(out, rear, 2.2, 'equalpower')]])
  for (const [p, dt] of hits) {
    const k = strength * (0.85 + Math.random() * 0.3)
    const node = nodes.get(p)
    burst(node, t0 + dt, { kind: 'brown', type: 'lowpass', freq: 260, q: 0.9, peak: 1.5 * k, attack: 0.002, decay: 0.12 })
    burst(node, t0 + dt, { kind: 'white', type: 'bandpass', freq: 1500 + Math.random() * 600, q: 5, peak: 0.07 * k, attack: 0.001, decay: 0.05 })
    burst(node, t0 + dt + 0.012, { kind: 'pink', type: 'bandpass', freq: 520, q: 2, peak: 0.25 * k, decay: 0.08 })
  }
  setTimeout(() => {
    joints--
    out.disconnect()
  }, (gap / v + 1.5) * 1000)
}

// Window / panel rattle near a position.
export function rattle(p) {
  if (!rideOk()) return
  voice('rattle', 0.6, 0.8, 'train', (t, out) => {
    const node = at(out, p)
    const s = ctx.createBufferSource()
    s.buffer = noise.white
    const f = ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.value = 1800 + Math.random() * 1500
    f.Q.value = 6
    const g = ctx.createGain()
    const am = ctx.createOscillator()
    am.frequency.value = 22 + Math.random() * 18
    const amG = ctx.createGain()
    amG.gain.value = 0.06
    am.connect(amG).connect(g.gain)
    env(g.gain, t, 0.06, 0.04, 0.5)
    s.connect(f).connect(g).connect(node)
    s.start(t, Math.random())
    s.stop(t + 0.7)
    am.start(t)
    am.stop(t + 0.7)
  })
}

// Metal body creak / groan as the car flexes.
export function creak(p) {
  if (!rideOk()) return
  voice('creak', 2, 1.4, 'train', (t, out) => {
    const node = at(out, p)
    const f0 = 140 + Math.random() * 120
    burst(node, t, { kind: 'brown', type: 'bandpass', freq: f0 * 2, sweep: 0.7, q: 7, peak: 0.6, attack: 0.08, decay: 0.7 })
    tone(node, t, f0, { type: 'sawtooth', peak: 0.012, attack: 0.1, decay: 0.6, glide: 0.85 })
  })
}

// Wheel flange squeal on a curve: thin, wavering, below the floor.
export function squeal(p, seconds = 3) {
  if (!rideOk()) return
  voice('squeal', 10, seconds + 0.5, 'train', (t, out) => {
    const node = at(out, p, 3)
    for (const [f, a] of [[2350, 0.016], [3120, 0.009], [4700, 0.004]]) {
      const o = ctx.createOscillator()
      o.frequency.value = f + Math.random() * 80
      const vib = ctx.createOscillator()
      vib.frequency.value = 5 + Math.random() * 3
      const vg = ctx.createGain()
      vg.gain.value = f * 0.006
      vib.connect(vg).connect(o.frequency)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(a, t + seconds * 0.3)
      g.gain.linearRampToValueAtTime(a * 0.6, t + seconds * 0.7)
      g.gain.linearRampToValueAtTime(0.0001, t + seconds)
      o.connect(g).connect(node)
      o.start(t)
      vib.start(t)
      o.stop(t + seconds + 0.05)
      vib.stop(t + seconds + 0.05)
    }
  })
}

// Pressure whoosh as a tunnel lamp / niche flicks past a side of the car.
export function whoosh(p) {
  if (!rideOk()) return
  voice('whoosh', 0.4, 0.8, 'train', (t, out) => {
    burst(at(out, p, 2), t, { kind: 'pink', type: 'bandpass', freq: 500, sweep: 2.2, q: 0.8, peak: 0.12, attack: 0.15, decay: 0.45 })
  })
}

// Third-rail arc outside: an electric crackle and a buzz.
export function sparks(p) {
  if (!rideOk()) return
  voice('sparks', 1.2, 1, 'train', (t, out) => {
    const node = at(out, p, 2)
    for (let i = 0; i < (LITE ? 7 : 16); i++) burst(node, t + Math.random() * 0.35, { kind: 'white', type: 'highpass', freq: 2500, q: 0.7, peak: 0.12 + Math.random() * 0.15, attack: 0.001, decay: 0.015 })
    tone(node, t, 100, { type: 'sawtooth', peak: 0.05, attack: 0.01, decay: 0.35 })
  })
}

// The tired light panel's ballast buzzing as it stutters.
export function lampBuzz(p) {
  if (!rideOk()) return
  voice('buzz', 0.15, 0.4, 'ride', (t, out) => {
    const node = at(out, p, 1.5)
    tone(node, t, 100, { type: 'sawtooth', peak: 0.05, attack: 0.005, decay: 0.12 })
    tone(node, t, 200, { type: 'square', peak: 0.012, attack: 0.005, decay: 0.08 })
  })
}

// Riders: cough, sniff, snore, phone tap, page turn, shifting in the seat.
export function rider(kind, p) {
  if (!rideOk()) return
  voice(`rider-${kind}`, 0.8, 1.4, 'ride', (t, out) => {
    const node = at(out, p, 0.9)
    verb(node, 0.2)
    if (kind === 'cough') {
      const n = 1 + Math.floor(Math.random() * 2)
      for (let i = 0; i < n; i++) {
        const at0 = t + i * 0.28
        burst(node, at0, { kind: 'pink', type: 'bandpass', freq: 650 + Math.random() * 200, q: 1.4, peak: 0.55, attack: 0.008, decay: 0.16 })
        burst(node, at0, { kind: 'brown', type: 'lowpass', freq: 380, q: 0.7, peak: 0.6, attack: 0.005, decay: 0.12 })
        tone(node, at0, 170 + Math.random() * 40, { type: 'triangle', peak: 0.04, decay: 0.1, glide: 0.8 })
      }
    } else if (kind === 'sniff') {
      burst(node, t, { kind: 'white', type: 'bandpass', freq: 2600, q: 1.2, peak: 0.14, attack: 0.05, decay: 0.2 })
    } else if (kind === 'snore') {
      const s = ctx.createBufferSource()
      s.buffer = noise.brown
      const f = ctx.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = 220
      f.Q.value = 2
      const g = ctx.createGain()
      env(g.gain, t, 0.5, 0.35, 0.8)
      const am = ctx.createOscillator()
      am.frequency.value = 28
      const amG = ctx.createGain()
      amG.gain.value = 0.3
      am.connect(amG).connect(g.gain)
      s.connect(f).connect(g).connect(node)
      s.start(t, Math.random())
      s.stop(t + 1.3)
      am.start(t)
      am.stop(t + 1.3)
    } else if (kind === 'tap') {
      for (let i = 0; i < 3; i++) burst(node, t + i * 0.14 + Math.random() * 0.05, { kind: 'white', type: 'bandpass', freq: 3000, q: 3, peak: 0.05, attack: 0.001, decay: 0.012 })
    } else if (kind === 'page') {
      burst(node, t, { kind: 'white', type: 'highpass', freq: 1800, q: 0.6, peak: 0.1, attack: 0.04, decay: 0.3 })
      burst(node, t + 0.22, { kind: 'pink', type: 'bandpass', freq: 1200, q: 1, peak: 0.08, attack: 0.005, decay: 0.08 })
    } else {
      burst(node, t, { kind: 'pink', type: 'lowpass', freq: 600, q: 0.7, peak: 0.25, attack: 0.08, decay: 0.35 })
      burst(node, t + 0.15, { kind: 'brown', type: 'bandpass', freq: 300, q: 3, peak: 0.25, attack: 0.04, decay: 0.3 })
    }
  })
}

// Footstep on the ribbed rubber runner: duller than the station tiles.
export function carpetStep(speed01 = 0.5, crouch = false) {
  stepSide = -stepSide
  voice('step', 0.12, 0.3, 'step', (t, out) => {
    const k = (0.7 + Math.random() * 0.35) * (crouch ? 0.5 : 1)
    burst(out, t, { kind: 'pink', type: 'bandpass', freq: 520 + Math.random() * 200, q: 0.9, peak: (0.3 + speed01 * 0.2) * k, decay: 0.06 })
    burst(out, t, { kind: 'brown', type: 'lowpass', freq: 200, q: 0.7, peak: 0.6 * k, decay: 0.11 })
    if (Math.random() < 0.15) burst(out, t + 0.03, { kind: 'brown', type: 'bandpass', freq: 380, q: 6, peak: 0.12, decay: 0.2 }) // floor panel flex
  }, stepSide * 0.06)
}

// The revolver: crack + body + sub thump, a long tunnel tail and a faint ring.
export function gunshot() {
  voice('shot', 0.1, 2.5, 'sfx', (t, out) => {
    verb(out, 0.9)
    burst(out, t, { kind: 'white', type: 'highpass', freq: 1400, q: 0.5, peak: 1.4, attack: 0.001, decay: 0.05 })
    burst(out, t, { kind: 'pink', type: 'lowpass', freq: 2400, sweep: 0.25, q: 0.6, peak: 1.6, attack: 0.001, decay: 0.3 })
    tone(out, t, 85, { type: 'sine', peak: 1.4, attack: 0.002, decay: 0.32, glide: 0.4 })
    burst(out, t + 0.04, { kind: 'brown', type: 'lowpass', freq: 500, q: 0.6, peak: 0.7, attack: 0.02, decay: 1.4 })
    tone(out, t + 0.05, 3400, { type: 'sine', peak: 0.012, attack: 0.05, decay: 1.6 })
  })
}

// Reload beats (viewmodel timeline): latch, swing, eject, insert, spin, close, cock.
export function reloadBeat(name) {
  voice(`reload-${name}`, 0.05, 1, 'sfx', (t, out) => {
    const click = (at0, f, peak, decay = 0.02) => burst(out, at0, { kind: 'white', type: 'bandpass', freq: f, q: 4, peak, attack: 0.001, decay })
    if (name === 'latch') click(t, 2400, 0.35)
    else if (name === 'swing') {
      burst(out, t, { kind: 'pink', type: 'bandpass', freq: 1400, sweep: 1.8, q: 2, peak: 0.18, attack: 0.01, decay: 0.12 })
      click(t + 0.1, 1900, 0.4)
    } else if (name === 'eject') {
      click(t, 1500, 0.3, 0.03)
      // Six brass cases tinkling down onto the runner.
      for (let i = 0; i < 6; i++) {
        const at0 = t + 0.12 + Math.random() * 0.35
        tone(out, at0, 2600 + Math.random() * 1800, { type: 'sine', peak: 0.05, decay: 0.12 })
        tone(out, at0 + 0.002, 5200 + Math.random() * 800, { type: 'sine', peak: 0.015, decay: 0.06 })
        burst(out, at0 + 0.25 + Math.random() * 0.2, { kind: 'brown', type: 'lowpass', freq: 500, peak: 0.12, decay: 0.05 })
      }
    } else if (name === 'insert') {
      for (let i = 0; i < 3; i++) click(t + i * 0.09, 1700 + i * 120, 0.22, 0.025)
    } else if (name === 'spin') {
      for (let i = 0; i < 9; i++) click(t + i * 0.025 + i * i * 0.002, 3000, 0.08, 0.01)
    } else if (name === 'close') {
      click(t, 2000, 0.6, 0.03)
      burst(out, t, { kind: 'brown', type: 'lowpass', freq: 600, peak: 0.35, decay: 0.06 })
    } else if (name === 'cock') {
      click(t, 2600, 0.4)
      click(t + 0.07, 3100, 0.5, 0.015)
    }
  })
}

export function ping() {
  voice('ping', 0.25, 0.8, 'ui', (t, out) => {
    tone(out, t, 880, { type: 'sine', peak: 0.16, decay: 0.25 })
    tone(out, t + 0.08, 1320, { type: 'sine', peak: 0.13, decay: 0.4 })
  })
}

export function scan() {
  voice('scan', 1, 1.8, 'sfx', (t, out) => {
    const o = ctx.createOscillator()
    o.type = 'triangle'
    o.frequency.setValueAtTime(180, t)
    o.frequency.exponentialRampToValueAtTime(1300, t + 1.2)
    const g = ctx.createGain()
    env(g.gain, t, 0.08, 0.2, 1.2)
    o.connect(g).connect(out)
    o.start(t)
    o.stop(t + 1.6)
    burst(out, t, { kind: 'pink', type: 'bandpass', freq: 400, sweep: 4, q: 3, peak: 0.12, attack: 0.3, decay: 1 })
  })
}

// Bullet hitting something in the car.
export function impact(p, soft = false) {
  if (!rideOk()) return
  voice('impact', 0.05, 0.6, 'ride', (t, out) => {
    const node = at(out, p, 1.5)
    if (soft) burst(node, t, { kind: 'brown', type: 'lowpass', freq: 400, peak: 0.6, decay: 0.12 })
    else {
      burst(node, t, { kind: 'white', type: 'bandpass', freq: 2200, q: 2, peak: 0.4, attack: 0.001, decay: 0.05 })
      tone(node, t, 1800 + Math.random() * 900, { type: 'sine', peak: 0.04, decay: 0.25 })
    }
  })
}

// =====================================================================================
// The hunt: the run's score and its scares. The score is generative: a low drone
// whose filter opens with tension, slow minor pads gliding between chords, a broken
// music box playing fragments far away (in the long hall reverb), and a tremolo
// string cluster that rises when time runs short. Scares go through the 'scare'
// bus as critical voices (never dropped by the voice pool), duck the ride, and can
// muffle the whole mix like a ringing in the ears.
// =====================================================================================
let music = null
const CHORDS = [
  [110, 130.81, 164.81], // A minor
  [87.31, 130.81, 174.61], // F
  [98, 116.54, 146.83], // G minor (flat, wrong)
  [82.41, 123.47, 155.56], // E, bent
]
const BOX = [440, 493.88, 523.25, 587.33, 659.25, 698.46, 830.61, 880] // A harmonic minor

function shaper(amount = 6) {
  const ws = ctx.createWaveShaper()
  const n = 1024
  const c = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    c[i] = Math.tanh(x * amount) / Math.tanh(amount)
  }
  ws.curve = c
  ws.oversample = LITE ? 'none' : '2x'
  return ws
}
function hall(node, amount) {
  if (!hallIn) return
  const g = ctx.createGain()
  g.gain.value = amount
  node.connect(g).connect(hallIn)
  setTimeout(() => g.disconnect(), 9000)
}
function osc(type, f) {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.value = f
  return o
}
function gainNode(v) {
  const g = ctx.createGain()
  g.gain.value = v
  return g
}
function filter(type, f, q = 0.7) {
  const b = ctx.createBiquadFilter()
  b.type = type
  b.frequency.value = f
  b.Q.value = q
  return b
}

export function musicStart() {
  wantMusic = true
  if (ctx) startMusic()
}
export function musicStop() {
  wantMusic = false
  if (!music) return
  retire(music, 0.6, 3500)
  music = null
}

// Fades a continuous layer ({ out, stop }) out and frees it. Only one fading copy
// per kind is kept: a newer one cuts the older at once, so restarts never stack.
const fading = new Map()
function retire(layer, tc, ms, kind = layer === ride ? 'ride' : 'music') {
  const old = fading.get(kind)
  if (old) kill(old)
  fading.set(kind, layer)
  layer.out.gain.cancelScheduledValues(ctx.currentTime)
  layer.out.gain.setTargetAtTime(0.0001, ctx.currentTime, tc)
  layer.timer = setTimeout(() => {
    kill(layer)
    if (fading.get(kind) === layer) fading.delete(kind)
  }, ms)
}
function kill(layer) {
  clearTimeout(layer.timer)
  for (const n of layer.stop) {
    try {
      n.stop()
    } catch {
      // Already stopped.
    }
  }
  layer.out.disconnect()
}
// A new layer starting: the faded-out copy of the same kind goes quickly.
function clearFading(kind) {
  const old = fading.get(kind)
  if (!old) return
  fading.delete(kind)
  old.out.gain.cancelScheduledValues(ctx.currentTime)
  old.out.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05)
  clearTimeout(old.timer)
  old.timer = setTimeout(() => kill(old), 300)
}
function startMusic() {
  if (music || !ctx) return
  clearFading('music')
  const out = gainNode(0.0001)
  out.gain.setTargetAtTime(1, ctx.currentTime, 2.5)
  out.connect(bus.music)
  const send = gainNode(0.55)
  out.connect(send)
  if (hallIn) send.connect(hallIn)
  const stop = []
  // Drone.
  const droneF = filter('lowpass', 200, 3)
  const droneG = gainNode(LITE ? 0.26 : 0.16) // one voice on phones: a little louder
  // Phones: one saw (the detuned twin and the 27.5 Hz sub are lost on phone speakers).
  for (const [t, f] of LITE ? [['sawtooth', 55]] : [['sawtooth', 55], ['sawtooth', 55.35], ['sine', 27.5]]) {
    const o = osc(t, f)
    o.connect(droneF)
    o.start()
    stop.push(o)
  }
  droneF.connect(droneG).connect(out)
  const lfo = osc('sine', 0.045)
  const lfoG = gainNode(70)
  lfo.connect(lfoG).connect(droneF.frequency)
  lfo.start()
  stop.push(lfo)
  // Pads.
  const padF = filter('lowpass', 850, 0.5)
  const padG = gainNode(0.03)
  const swell = osc('sine', 0.07)
  const swellG = gainNode(0.018)
  swell.connect(swellG).connect(padG.gain)
  swell.start()
  stop.push(swell)
  const pad = CHORDS[0].map((f) => {
    const o = osc('triangle', f)
    o.connect(padF)
    o.start()
    stop.push(o)
    return o
  })
  padF.connect(padG).connect(out)
  // Tension strings: a minor-second cluster with a nervous tremolo.
  const tensionG = gainNode(0)
  const strF = filter('bandpass', 1300, 0.9)
  const trem = gainNode(0.5)
  const tremL = osc('sine', 7.3)
  const tremLG = gainNode(0.5)
  tremL.connect(tremLG).connect(trem.gain)
  tremL.start()
  stop.push(tremL)
  for (const f of [329.63, 349.23, 659.25 * 1.003]) {
    const o = osc('sawtooth', f)
    o.connect(strF)
    o.start()
    stop.push(o)
  }
  strF.connect(trem).connect(tensionG).connect(out)
  music = { out, stop, pad, droneF, tensionG, chordT: 11, chord: 0, boxT: 5, tension: 0, cutUntil: 0 }
}

// Per frame from the run: tension 0..1 (time running out, the monster near).
export function musicUpdate(dt, tension) {
  if (!music || !ctx) return
  const m = music
  const t = ctx.currentTime
  m.tension += (tension - m.tension) * Math.min(1, dt * 0.8)
  // ~8 updates a second, not one per frame (long glides; keeps the timelines short).
  if (t - (m.paramAt ?? 0) >= 0.12) {
    m.paramAt = t
    m.tensionG.gain.setTargetAtTime(m.tension * 0.045, t, 0.4)
    m.droneF.frequency.setTargetAtTime(170 + m.tension * 520, t, 0.6)
  }
  m.chordT -= dt
  if (m.chordT <= 0) {
    m.chordT = 9 + Math.random() * 5
    m.chord = (m.chord + 1) % CHORDS.length
    CHORDS[m.chord].forEach((f, i) => m.pad[i].frequency.setTargetAtTime(f * (1 + (Math.random() - 0.5) * 0.006), t, 1.4))
  }
  m.boxT -= dt
  if (m.boxT <= 0 && t > m.cutUntil) {
    m.boxT = 9 + Math.random() * 10 + m.tension * 12
    musicBox()
  }
}

// A few notes of a music box somewhere down the train: slow, a little out of tune.
function musicBox() {
  if (!music || muted) return
  const n = 3 + Math.floor(Math.random() * 4)
  let at0 = ctx.currentTime + 0.05
  let idx = Math.floor(Math.random() * BOX.length)
  const out = gainNode(1)
  out.connect(music.out)
  hall(out, 1.4)
  for (let i = 0; i < n; i++) {
    idx = Math.max(0, Math.min(BOX.length - 1, idx + Math.floor(Math.random() * 5) - 2))
    let f = BOX[idx] * Math.pow(2, (Math.random() - 0.5) * 0.02)
    if (Math.random() < 0.12) f *= Math.pow(2, 1 / 12) // the wrong note
    for (const [mul, peak, dec] of [[1, 0.05, 1.7], [2.76, 0.012, 0.6], [5.4, 0.004, 0.3]]) {
      const o = osc('sine', f * mul)
      const g = ctx.createGain()
      env(g.gain, at0, peak, 0.004, dec)
      o.connect(g).connect(out)
      o.start(at0)
      o.stop(at0 + dec + 0.2)
    }
    at0 += 0.34 + Math.random() * 0.22 + (i === n - 2 ? 0.25 : 0)
  }
  setTimeout(() => out.disconnect(), (at0 - ctx.currentTime + 3) * 1000)
}

// Silence the score for a moment (a scare lands in the hole it leaves).
export function musicCut(seconds = 2.5) {
  if (!music || !ctx) return
  const t = ctx.currentTime
  const g = music.out.gain
  g.cancelScheduledValues(t)
  g.setTargetAtTime(0.0001, t, 0.03)
  g.setTargetAtTime(1, t + seconds, 1.6)
  music.cutUntil = t + seconds + 2
}

// Pull the ride noise down under a scare, then let it back.
function duckRide(level, seconds) {
  if (!bus.ride) return
  const t = ctx.currentTime
  for (const [b, full] of [[bus.ride, AUDIO.ride], [bus.train, AUDIO.ride * AUDIO.train]]) {
    b.gain.cancelScheduledValues(t)
    b.gain.setTargetAtTime(full * level, t, 0.04)
    b.gain.setTargetAtTime(full, t + seconds, 1.2)
  }
}

// The world goes dull and distant (ringing ears), then comes back.
export function muffle(seconds = 2, freq = 700) {
  if (!masterLP || !ctx) return
  const t = ctx.currentTime
  const f = masterLP.frequency
  f.cancelScheduledValues(t)
  f.setTargetAtTime(freq, t, 0.05)
  f.setTargetAtTime(AUDIO.lowpass, t + seconds, seconds * 0.4)
}

const scareOk = () => ctx && !muted && ctx.state === 'running'

// Bones: a run of small sharp crunches (the monster's neck working).
export function boneCrack(p, k = 1) {
  if (!scareOk()) return
  voice('bone', 0.12, 0.6, 'scare', (t, out) => {
    const node = p ? at(out, p, 1.1) : out
    verb(node, 0.25)
    const n = 2 + Math.floor(Math.random() * 3)
    let at0 = t
    for (let i = 0; i < n; i++) {
      burst(node, at0, { kind: 'white', type: 'bandpass', freq: 1700 + Math.random() * 1700, q: 3, peak: 0.55 * k, attack: 0.001, decay: 0.014 })
      burst(node, at0, { kind: 'brown', type: 'lowpass', freq: 320, q: 1, peak: 0.6 * k, attack: 0.001, decay: 0.04 })
      at0 += 0.025 + Math.random() * 0.05
    }
  }, 0, true)
}

// The head whipping back into place.
export function neckSnap(p) {
  if (!scareOk()) return
  voice('snap', 0.4, 0.5, 'scare', (t, out) => {
    const node = at(out, p, 1.2)
    burst(node, t, { kind: 'white', type: 'bandpass', freq: 2600, q: 2, peak: 0.7, attack: 0.001, decay: 0.02 })
    burst(node, t + 0.01, { kind: 'brown', type: 'lowpass', freq: 260, peak: 0.9, attack: 0.001, decay: 0.07 })
    burst(node, t, { kind: 'pink', type: 'bandpass', freq: 900, sweep: 2, q: 1.5, peak: 0.2, attack: 0.01, decay: 0.12 })
  }, 0, true)
}

// A creature shriek: detuned saws through vocal formants, a rasp, a sub roar, all
// driven into soft clipping. p = world position (null = in your face).
export function shriek(p, seconds = 1.6, big = false) {
  if (!scareOk()) return
  duckRide(big ? 0.15 : 0.4, seconds + 0.3)
  voice(big ? 'shriek-big' : 'shriek', 0.5, seconds + 1, 'scare', (t, out) => {
    const node = p ? at(out, p, 2.2) : out
    verb(node, 0.6)
    hall(node, big ? 0.5 : 0.35)
    const sum = gainNode(1)
    const ws = shaper(big ? 9 : 5)
    const post = gainNode(0.0001)
    sum.connect(ws).connect(post).connect(node)
    const g = post.gain
    g.setValueAtTime(0.0001, t)
    g.linearRampToValueAtTime(big ? 0.95 : 0.7, t + 0.03)
    g.setTargetAtTime(big ? 0.75 : 0.5, t + 0.15, 0.3)
    g.setTargetAtTime(0.0001, t + seconds - 0.3, 0.12)
    const formants = [[850, 4, 1], [1750, 6, 0.7], [2900, 8, 0.45]].map(([f, q, a]) => {
      const b = filter('bandpass', f, q)
      b.frequency.setValueAtTime(f, t)
      b.frequency.linearRampToValueAtTime(f * 1.25, t + 0.25)
      b.frequency.linearRampToValueAtTime(f * 0.85, t + seconds)
      b.connect(gainNode(a)).connect(sum)
      return b
    })
    const vib = osc('sine', 11 + Math.random() * 4)
    const vibG = gainNode(18)
    vib.connect(vibG)
    vib.start(t)
    vib.stop(t + seconds + 0.1)
    for (const f0 of [360, 523, 698, 940]) {
      const o = osc('sawtooth', f0 * (0.96 + Math.random() * 0.08))
      const base = o.frequency.value
      o.frequency.setValueAtTime(base * 0.7, t)
      o.frequency.exponentialRampToValueAtTime(base * 1.35, t + 0.22)
      o.frequency.exponentialRampToValueAtTime(base * 0.62, t + seconds)
      vibG.connect(o.frequency)
      for (const b of formants) o.connect(b)
      o.start(t)
      o.stop(t + seconds + 0.1)
    }
    // Rasp: noise chopped at a growl rate.
    const ns = ctx.createBufferSource()
    ns.buffer = noise.white
    const nf = filter('bandpass', 2400, 0.9)
    const ng = gainNode(0.35)
    const am = osc('square', 31)
    const amG = gainNode(0.3)
    am.connect(amG).connect(ng.gain)
    ns.connect(nf).connect(ng).connect(sum)
    ns.start(t, Math.random())
    ns.stop(t + seconds + 0.1)
    am.start(t)
    am.stop(t + seconds + 0.1)
    // Sub roar.
    const sub = osc('sawtooth', big ? 62 : 75)
    sub.frequency.setValueAtTime(big ? 62 : 75, t)
    sub.frequency.exponentialRampToValueAtTime(big ? 41 : 55, t + seconds)
    const subF = filter('lowpass', 260, 1)
    sub.connect(subF).connect(gainNode(big ? 0.9 : 0.5)).connect(sum)
    sub.start(t)
    sub.stop(t + seconds + 0.1)
  }, 0, true)
}

// Its body burning: crackle, hiss and a low roar.
export function burn(p) {
  if (!scareOk()) return
  voice('burn', 0.3, 1.2, 'scare', (t, out) => {
    const node = at(out, p, 1.4)
    for (let i = 0; i < 9; i++) burst(node, t + Math.random() * 0.45, { kind: 'white', type: 'highpass', freq: 3200, q: 0.7, peak: 0.08 + Math.random() * 0.1, attack: 0.001, decay: 0.012 })
    burst(node, t, { kind: 'pink', type: 'lowpass', freq: 520, q: 0.8, peak: 0.35, attack: 0.08, decay: 0.6 })
    burst(node, t, { kind: 'white', type: 'highpass', freq: 5000, q: 0.5, peak: 0.05, attack: 0.1, decay: 0.5 })
  }, 0, true)
}

// Orchestral horror hit ('hit'), or the crescendo that comes before one ('swell').
export function stinger(kind = 'hit') {
  if (!scareOk()) return
  voice(`sting-${kind}`, 0.6, 5, 'scare', (t, out) => {
    hall(out, 0.8)
    if (kind === 'swell') {
      const g = gainNode(0.0001)
      g.connect(out)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.5, t + 1.1)
      g.gain.setTargetAtTime(0.0001, t + 1.12, 0.02)
      for (const f of [220, 233.08, 311.13, 329.63, 440]) {
        const o = osc('sawtooth', f)
        o.frequency.setValueAtTime(f, t)
        o.frequency.linearRampToValueAtTime(f * 1.06, t + 1.1)
        o.connect(filter('lowpass', 2400)).connect(gainNode(0.08)).connect(g)
        o.start(t)
        o.stop(t + 1.3)
      }
      burst(g, t, { kind: 'pink', type: 'bandpass', freq: 600, sweep: 5, q: 0.8, peak: 0.6, attack: 1, decay: 0.15 })
      return
    }
    const lp = filter('lowpass', 4200, 0.8)
    lp.frequency.setValueAtTime(4200, t)
    lp.frequency.exponentialRampToValueAtTime(380, t + 2.6)
    const g = gainNode(0.0001)
    env(g.gain, t, 0.9, 0.006, 3.2)
    lp.connect(shaper(3)).connect(g).connect(out)
    for (const f of [55, 58.27, 82.41, 87.31, 110, 116.54, 164.81, 174.61]) {
      const o = osc('sawtooth', f * (1 + (Math.random() - 0.5) * 0.004))
      o.connect(gainNode(0.11)).connect(lp)
      o.start(t)
      o.stop(t + 3.6)
    }
    burst(out, t, { kind: 'white', type: 'highpass', freq: 900, q: 0.5, peak: 0.6, attack: 0.002, decay: 0.4 })
    tone(out, t, 46, { type: 'sine', peak: 1.1, attack: 0.004, decay: 1.4, glide: 0.55 })
  }, 0, true)
}

// The lights: relays dropping out (power dies with a falling whine), or coming back.
export function relay(on) {
  if (!scareOk()) return
  voice(on ? 'relay-on' : 'relay-off', 0.15, 1.5, 'scare', (t, out) => {
    verb(out, 0.4)
    burst(out, t, { kind: 'white', type: 'bandpass', freq: 2200, q: 3, peak: 0.35, attack: 0.001, decay: 0.02 })
    burst(out, t, { kind: 'brown', type: 'lowpass', freq: 220, q: 1, peak: on ? 0.4 : 0.9, attack: 0.002, decay: 0.16 })
    if (on) {
      tone(out, t + 0.02, 100, { type: 'sawtooth', peak: 0.03, attack: 0.2, decay: 0.5 })
      tone(out, t + 0.05, 2600, { type: 'sine', peak: 0.015, decay: 0.25 })
    } else tone(out, t, 140, { type: 'sawtooth', peak: 0.06, attack: 0.005, decay: 0.9, glide: 0.25 })
  }, 0, true)
}

// A heart lost: a body blow, tinnitus, the world muffled for a moment.
export function heartLoss() {
  if (!scareOk()) return
  muffle(2.4, 600)
  duckRide(0.2, 2)
  voice('heart-loss', 0.5, 3.5, 'scare', (t, out) => {
    tone(out, t, 62, { type: 'sine', peak: 1.3, attack: 0.003, decay: 0.7, glide: 0.5 })
    burst(out, t, { kind: 'brown', type: 'lowpass', freq: 300, q: 0.8, peak: 1.2, attack: 0.002, decay: 0.35 })
    tone(out, t + 0.05, 3600, { type: 'sine', peak: 0.045, attack: 0.08, decay: 3 })
  }, 0, true)
}

// One heartbeat (lub-dub); k = loudness 0..1.
export function heartbeat(k = 1) {
  if (!scareOk()) return
  voice('heartbeat', 0.25, 0.8, 'scare', (t, out) => {
    tone(out, t, 56, { type: 'sine', peak: 0.9 * k, attack: 0.008, decay: 0.16, glide: 0.7 })
    burst(out, t, { kind: 'brown', type: 'lowpass', freq: 140, peak: 0.5 * k, attack: 0.005, decay: 0.1 })
    tone(out, t + 0.24, 49, { type: 'sine', peak: 0.65 * k, attack: 0.008, decay: 0.2, glide: 0.7 })
  }, 0, true)
}

// A breathy whisper that turns into a low laugh, right behind you.
export function whisper(p) {
  if (!scareOk()) return
  voice('whisper', 2, 3.4, 'scare', (t, out) => {
    const node = at(out, p, 0.6)
    verb(node, 0.3)
    const ns = ctx.createBufferSource()
    ns.buffer = noise.white
    const g = gainNode(0.0001)
    // Syllables.
    let a = t
    g.gain.setValueAtTime(0.0001, t)
    for (let i = 0; i < 6; i++) {
      const len = 0.08 + Math.random() * 0.12
      g.gain.setValueAtTime(0.0001, a)
      g.gain.linearRampToValueAtTime(0.5 + Math.random() * 0.3, a + len * 0.3)
      g.gain.linearRampToValueAtTime(0.0001, a + len)
      a += len + 0.04 + Math.random() * 0.08
    }
    for (const [f, q, k] of [[700, 6, 1], [1250, 8, 0.8], [2600, 9, 0.5]]) {
      const b = filter('bandpass', f * (0.9 + Math.random() * 0.2), q)
      ns.connect(b).connect(gainNode(k)).connect(g)
    }
    g.connect(node)
    ns.start(t, Math.random())
    ns.stop(a + 0.1)
    // The laugh: low, breathy, falling.
    const l0 = a + 0.1
    const lo = osc('sawtooth', 150)
    lo.frequency.setValueAtTime(150, l0)
    lo.frequency.exponentialRampToValueAtTime(92, l0 + 1)
    const lf = filter('bandpass', 620, 3)
    const lg = gainNode(0.0001)
    lg.gain.setValueAtTime(0.0001, t)
    for (let i = 0; i < 5; i++) {
      const s0 = l0 + i * 0.19
      lg.gain.setValueAtTime(0.0001, s0)
      lg.gain.linearRampToValueAtTime(0.16 * (1 - i * 0.15), s0 + 0.03)
      lg.gain.linearRampToValueAtTime(0.0001, s0 + 0.15)
    }
    lo.connect(lf).connect(lg).connect(node)
    lo.start(l0)
    lo.stop(l0 + 1.1)
  }, 0, true)
}

// An innocent rider hit: a body thud and a gasp.
export function riderHit(p) {
  if (!scareOk()) return
  voice('rider-hit', 0.2, 1, 'scare', (t, out) => {
    const node = at(out, p, 1)
    verb(node, 0.3)
    burst(node, t, { kind: 'brown', type: 'lowpass', freq: 380, q: 0.8, peak: 1, attack: 0.002, decay: 0.12 })
    burst(node, t + 0.05, { kind: 'pink', type: 'bandpass', freq: 1000, sweep: 1.4, q: 2.2, peak: 0.45, attack: 0.02, decay: 0.28 })
    tone(node, t + 0.05, 210, { type: 'triangle', peak: 0.05, attack: 0.02, decay: 0.25, glide: 0.7 })
  }, 0, true)
}

// The door ahead: latch released, pneumatic hiss, a long groan as it swings.
export function doorOpen(p) {
  if (!scareOk()) return
  voice('door-open', 1, 2.6, 'scare', (t, out) => {
    const node = at(out, p, 1.6)
    verb(node, 0.5)
    burst(node, t, { kind: 'white', type: 'bandpass', freq: 1900, q: 3, peak: 0.5, attack: 0.001, decay: 0.03 })
    burst(node, t + 0.06, { kind: 'brown', type: 'lowpass', freq: 280, peak: 0.8, attack: 0.002, decay: 0.12 })
    burst(node, t + 0.12, { kind: 'white', type: 'highpass', freq: 2600, q: 0.6, peak: 0.25, attack: 0.04, decay: 0.8 })
    burst(node, t + 0.25, { kind: 'brown', type: 'bandpass', freq: 340, sweep: 0.55, q: 9, peak: 0.9, attack: 0.15, decay: 1.6 })
    tone(node, t + 0.25, 92, { type: 'sawtooth', peak: 0.02, attack: 0.2, decay: 1.4, glide: 0.75 })
    burst(node, t + 1.9, { kind: 'brown', type: 'lowpass', freq: 200, peak: 0.5, attack: 0.003, decay: 0.15 })
  }, 0, true)
}

// A door slamming shut, metal ringing.
export function doorSlam(p) {
  if (!scareOk()) return
  voice('door-slam', 0.5, 2, 'scare', (t, out) => {
    const node = p ? at(out, p, 1.6) : out
    verb(node, 0.8)
    burst(node, t, { kind: 'brown', type: 'lowpass', freq: 240, peak: 1.4, attack: 0.002, decay: 0.3 })
    burst(node, t, { kind: 'white', type: 'bandpass', freq: 1500, q: 1.5, peak: 0.5, attack: 0.001, decay: 0.06 })
    for (const f of [181, 413, 657, 1123]) tone(node, t, f, { type: 'sine', peak: 0.04, attack: 0.002, decay: 1.2 })
  }, 0, true)
}

// The wagon number card: a deep, distorted brass-like hit.
export function titleBoom() {
  if (!scareOk()) return
  voice('title', 1, 4, 'scare', (t, out) => {
    hall(out, 0.6)
    const lp = filter('lowpass', 140, 1.5)
    lp.frequency.setValueAtTime(140, t)
    lp.frequency.linearRampToValueAtTime(700, t + 0.25)
    lp.frequency.exponentialRampToValueAtTime(110, t + 2.6)
    const g = gainNode(0.0001)
    env(g.gain, t, 0.55, 0.05, 2.6)
    lp.connect(shaper(4)).connect(g).connect(out)
    for (const f of [41.2, 61.7, 82.4, 41.4]) {
      const o = osc('sawtooth', f)
      o.connect(lp)
      o.start(t)
      o.stop(t + 3)
    }
  }, 0, true)
}

// End of the run: a long fall into the dark.
export function gameOver() {
  if (!scareOk()) return
  voice('game-over', 2, 6, 'scare', (t, out) => {
    hall(out, 1)
    for (const f of [110, 116.5, 164.8]) tone(out, t, f, { type: 'sawtooth', peak: 0.05, attack: 0.4, decay: 4, glide: 0.5 })
    tone(out, t, 41, { type: 'sine', peak: 0.8, attack: 0.05, decay: 3, glide: 0.6 })
    burst(out, t, { kind: 'pink', type: 'lowpass', freq: 1400, sweep: 0.2, q: 0.6, peak: 0.5, attack: 0.6, decay: 3 })
  }, 0, true)
}

// Barely-there whispering from one rider (the Whisperer): breath shaped into
// syllables, no laugh. Only audible close by.
export function murmur(p) {
  if (!scareOk()) return
  voice('murmur', 1.5, 3, 'scare', (t, out) => {
    const node = at(out, p, 0.35)
    const ns = ctx.createBufferSource()
    ns.buffer = noise.white
    const g = gainNode(0.0001)
    g.gain.setValueAtTime(0.0001, t)
    let a = t
    const n = 4 + Math.floor(Math.random() * 5)
    for (let i = 0; i < n; i++) {
      const len = 0.07 + Math.random() * 0.14
      g.gain.setValueAtTime(0.0001, a)
      g.gain.linearRampToValueAtTime(0.22 + Math.random() * 0.15, a + len * 0.35)
      g.gain.linearRampToValueAtTime(0.0001, a + len)
      a += len + 0.03 + Math.random() * 0.09
    }
    for (const [f, q, k] of [[650, 7, 1], [1150, 9, 0.8], [2500, 10, 0.5]]) {
      const b = filter('bandpass', f * (0.9 + Math.random() * 0.2), q)
      ns.connect(b).connect(gainNode(k)).connect(g)
    }
    g.connect(node)
    ns.start(t, Math.random())
    ns.stop(a + 0.1)
  }, 0, true)
}

// One light panel dying (a rolling blackout): a relay clunk up in the roof and the
// ballast winding down.
export function lampOff(p) {
  if (!scareOk()) return
  voice('lamp-off', 0.06, 0.8, 'scare', (t, out) => {
    const node = at(out, p, 1.6)
    verb(node, 0.4)
    burst(node, t, { kind: 'white', type: 'bandpass', freq: 2000, q: 3, peak: 0.25, attack: 0.001, decay: 0.02 })
    burst(node, t, { kind: 'brown', type: 'lowpass', freq: 240, q: 1, peak: 0.6, attack: 0.002, decay: 0.12 })
    tone(node, t, 120, { type: 'sawtooth', peak: 0.03, attack: 0.004, decay: 0.5, glide: 0.3 })
  }, 0, true)
}
