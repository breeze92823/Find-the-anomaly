// GPU particle emitters for the lobby. Each emitter is one Points draw call;
// every particle's path is a closed-form function of time in the vertex
// shader (origin + velocity*t + gravity*t^2 + sway), so nothing is touched on
// the CPU per frame except a couple of uniforms. Looping emitters cycle
// forever (each particle on its own phase); burst emitters replay on demand.
import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, NormalBlending, Points, ShaderMaterial, Vector3 } from 'three'
import { paintSoftDot, paintSparkle } from '../textures.js'
import { tex } from './paint.js'

const vertex = /* glsl */ `
  attribute vec4 seed;
  uniform float uTime, uLife, uSize, uScale, uSway, uStart, uLoop;
  uniform vec3 uOrigin, uBox, uVel, uVelSpread, uGravity;
  uniform float uOpacity, uTwinkle;
  varying float vAlpha;
  varying float vTwinkle;
  void main() {
    float life = uLife * (0.6 + 0.4 * seed.w);
    float t = uLoop > 0.5 ? mod(uTime + seed.w * 97.0, life) : uTime - uStart - seed.w * 0.12;
    float k = t / life;
    vec3 p = uOrigin + (seed.xyz - 0.5) * uBox;
    vec3 v = uVel + (seed.zxy - 0.5) * 2.0 * uVelSpread;
    p += v * t + 0.5 * uGravity * t * t;
    p.x += sin(uTime * 0.6 + seed.x * 31.0) * uSway;
    p.z += cos(uTime * 0.5 + seed.y * 27.0) * uSway;
    vAlpha = (t < 0.0 || k > 1.0) ? 0.0 : smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.55, 1.0, k));
    vAlpha *= smoothstep(0.25, 1.1, -(modelViewMatrix * vec4(p, 1.0)).z); // no blobs right in front of the lens
    vTwinkle = 0.65 + 0.35 * sin(uTime * 6.0 + seed.y * 40.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (0.6 + 0.8 * seed.y) * uScale / max(-mv.z, 0.5);
    // A particle whose every pixel the fragment shader would discard (dead, not born yet, faded
    // at the lens: alpha x opacity x twinkle under its 0.003 cut, texture alpha <= 1) is moved
    // out of view instead of rasterising a whole sprite of discards. The cut is a hair stricter
    // than the fragment's, so nothing that would draw is dropped; it comes after the normal
    // path so live particles compute exactly as before: pixel-identical.
    if (vAlpha * uOpacity * mix(1.0, vTwinkle, uTwinkle) < 0.0029) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // outside the clip volume
      gl_PointSize = 0.0;
    }
  }`
const fragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uOpacity, uTwinkle;
  varying float vAlpha;
  varying float vTwinkle;
  void main() {
    vec4 tx = texture2D(uMap, gl_PointCoord);
    float a = tx.a * vAlpha * uOpacity * mix(1.0, vTwinkle, uTwinkle);
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor * tx.rgb, a);
  }`

let dotTex = null
let sparkTex = null
export function fxTextures() {
  dotTex ||= tex(paintSoftDot(64))
  sparkTex ||= tex(paintSparkle(64))
}

export function emitter(count, o) {
  const seeds = new Float32Array(count * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(count * 3), 3))
  geo.setAttribute('seed', new Float32BufferAttribute(seeds, 4))
  const mat = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    blending: o.normal ? NormalBlending : AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uStart: { value: -1e6 },
      uLoop: { value: o.burst ? 0 : 1 },
      uLife: { value: o.life },
      uSize: { value: o.size },
      uScale: { value: 400 },
      uSway: { value: o.sway ?? 0 },
      uOrigin: { value: new Vector3(...o.origin) },
      uBox: { value: new Vector3(...o.box) },
      uVel: { value: new Vector3(...(o.vel ?? [0, 0, 0])) },
      uVelSpread: { value: new Vector3(...(o.spread ?? [0, 0, 0])) },
      uGravity: { value: new Vector3(0, o.gravity ?? 0, 0) },
      uColor: { value: new Color(o.color).multiplyScalar(o.hdr ?? 1) },
      uOpacity: { value: o.opacity ?? 1 },
      uTwinkle: { value: o.twinkle ?? 0 },
      uMap: { value: o.sparkle ? sparkTex : dotTex },
    },
  })
  const pts = new Points(geo, mat)
  pts.frustumCulled = false // positions live in the shader
  pts.renderOrder = 4
  pts.userData.on = true // quality switch (setQuality); tickEmitter owns .visible
  if (o.burst) pts.visible = false // idle until fired
  return pts
}

// Every frame: advance the emitter's clock, and draw a burst emitter only while a burst plays.
// Idle, every particle of a burst is past its life (alpha 0), so skipping the draw call changes
// nothing on screen. A burst lasts at most uLife (+ 0.12 s seed delay) after uStart.
export function tickEmitter(p, time) {
  const u = p.material.uniforms
  u.uTime.value = time
  p.visible = p.userData.on && (u.uLoop.value > 0.5 || time - u.uStart.value <= u.uLife.value + 0.15)
}

// quality: preset.particles (0..1) scales every count.
export function createFx(scene, lobby, quality = 1) {
  dotTex ||= tex(paintSoftDot(64))
  sparkTex ||= tex(paintSparkle(64))
  const q = (n) => Math.max(4, Math.round(n * quality))
  const all = []
  const add = (p) => {
    scene.add(p)
    all.push(p)
    return p
  }

  // Dust hanging in the warm air of the whole hall.
  add(emitter(q(500), { origin: [0, 5.5, -2], box: [66, 10, 54], vel: [0.05, 0.02, 0], spread: [0.06, 0.04, 0.06], life: 26, size: 0.07, sway: 0.6, color: '#ffe0b0', opacity: 0.4, twinkle: 0.6 }))

  // Embers / heat motes rising off every platform bay.
  for (const b of lobby.bays) {
    add(emitter(q(60), { origin: [b.x, 0.2, b.z], box: [b.halfW * 2, 0.2, b.halfD * 2], vel: [0, 0.9, 0], spread: [0.15, 0.35, 0.15], life: 4.2, size: 0.09, sway: 0.15, color: '#ffab3a', hdr: 2.6, twinkle: 0.5 }))
  }

  // Gold glints around the chest; motes round the conductor's stage and the shop zone.
  const chestZone = lobby.zones.find((z) => z.id === 'chest')
  add(emitter(q(40), { origin: [chestZone.x + 3, 1.4, chestZone.z - 0.5], box: [3.4, 1.4, 2.6], vel: [0, 0.25, 0], spread: [0.1, 0.1, 0.1], life: 2.6, size: 0.16, color: '#ffd45a', hdr: 2.2, sparkle: true, twinkle: 1 }))
  const cond = lobby.zones.find((z) => z.id === 'conductor')
  add(emitter(q(36), { origin: [cond.x - 3.8, 0.4, cond.z], box: [6, 0.2, 6], vel: [0, 0.5, 0], spread: [0.1, 0.2, 0.1], life: 3.5, size: 0.1, color: '#ff5a3a', hdr: 2.2, sway: 0.2 }))

  // Bursts: coin sparkle shower (chest claim, purchases) and footstep-free land puff.
  const coinBurst = add(emitter(q(70), { burst: true, origin: [0, 0, 0], box: [0.6, 0.4, 0.6], vel: [0, 4.2, 0], spread: [2.2, 1.6, 2.2], gravity: -9, life: 1.3, size: 0.18, color: '#ffd24a', hdr: 2.4, sparkle: true, twinkle: 1 }))
  const puff = add(emitter(q(24), { burst: true, normal: true, origin: [0, 0, 0], box: [0.6, 0.05, 0.6], vel: [0, 0.35, 0], spread: [1.1, 0.15, 1.1], gravity: -0.2, life: 0.7, size: 0.32, color: '#8a7a6a', opacity: 0.35 }))

  let time = 0
  return {
    setQuality(next) {
      quality = next // counts are fixed at build; the dust is simply thinned via opacity
      for (const p of all) p.userData.on = next > 0.2 || p === coinBurst
      for (const p of all) tickEmitter(p, time)
    },
    resize(height, fov) {
      const scale = (height * 0.5) / Math.tan((fov * Math.PI) / 360)
      for (const p of all) p.material.uniforms.uScale.value = scale
    },
    burstCoins(x, y, z) {
      coinBurst.material.uniforms.uOrigin.value.set(x, y, z)
      coinBurst.material.uniforms.uStart.value = time
    },
    puff(x, y, z) {
      puff.material.uniforms.uOrigin.value.set(x, y + 0.05, z)
      puff.material.uniforms.uStart.value = time
    },
    update(dt) {
      time += dt
      for (const p of all) tickEmitter(p, time)
    },
  }
}
