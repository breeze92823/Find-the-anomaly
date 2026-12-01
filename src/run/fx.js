// Wagon effects: dust drifting through the lamp light, sparks streaking past the
// windows when the shoe arcs on the third rail, muzzle smoke, bullet impact
// dust + sparks, bullet-hole decals, the ping marker and the scanner sweep;
// the monster's black ichor when hit, and the embers, ash and smoke plume it
// burns away into (round-robin burst emitters so bursts overlap).
// Particles are the lobby's GPU emitters (one draw call each, no CPU per frame).
import { AdditiveBlending, Mesh, MeshBasicMaterial, PlaneGeometry, Sprite, SpriteMaterial, Vector3 } from 'three'
import { emitter, fxTextures, tickEmitter } from '../lobby/fx.js'
import { WAGON } from '../config.js'
import { paintHole, paintPing, tex } from './paint.js'

export function createRunFx(root, length, quality = 1) {
  fxTextures()
  const q = (n) => Math.max(4, Math.round(n * quality))
  const all = []
  const add = (p) => {
    root.add(p)
    all.push(p)
    return p
  }
  const W = WAGON.width
  // Dust in the air: drifts slowly toward the back of the car (the draught from the front door).
  add(emitter(q(420), { origin: [0, 1.6, 0], box: [W - 0.4, 2.9, length - 0.6], vel: [0, 0.01, 0.06], spread: [0.04, 0.03, 0.05], life: 22, size: 0.035, sway: 0.25, color: '#fff0cc', opacity: 0.55, twinkle: 0.7 }))
  // Fewer, bigger motes catching the light right under the panels.
  add(emitter(q(90), { origin: [0, 2.6, 0], box: [1.6, 0.8, length - 1], vel: [0, -0.02, 0.04], spread: [0.03, 0.02, 0.03], life: 16, size: 0.06, sway: 0.15, color: '#fff3d6', hdr: 1.4, opacity: 0.45, twinkle: 0.5 }))

  const sparks = add(emitter(q(60), { burst: true, origin: [0, 0, 0], box: [0.1, 0.1, 0.4], vel: [0, 1.2, 7], spread: [0.6, 1.6, 2.5], gravity: -9, life: 0.55, size: 0.05, color: '#ffd9a8', hdr: 3.5, sparkle: true, twinkle: 1 }))
  const smoke = add(emitter(q(22), { burst: true, normal: true, origin: [0, 0, 0], box: [0.05, 0.05, 0.05], vel: [0, 0.22, 0.25], spread: [0.18, 0.12, 0.18], gravity: 0.1, life: 1.8, size: 0.3, color: '#9a958a', opacity: 0.22 }))
  const dust = add(emitter(q(18), { burst: true, normal: true, origin: [0, 0, 0], box: [0.06, 0.06, 0.06], vel: [0, 0.4, 0], spread: [0.5, 0.4, 0.5], gravity: -1.5, life: 0.9, size: 0.16, color: '#8c8170', opacity: 0.4 }))
  const chips = add(emitter(q(14), { burst: true, origin: [0, 0, 0], box: [0.02, 0.02, 0.02], vel: [0, 1.4, 0], spread: [1.6, 1.4, 1.6], gravity: -9, life: 0.4, size: 0.035, color: '#ffcf8a', hdr: 3, sparkle: true }))

  // The monster: ichor spray on a hit, then embers + ash while it burns, a smoke plume at the end.
  const ichor = add(emitter(q(46), { burst: true, normal: true, origin: [0, 0, 0], box: [0.04, 0.04, 0.04], vel: [0, 0.7, 0], spread: [1.3, 1, 1.3], gravity: -7.5, life: 0.75, size: 0.05, color: '#250103', opacity: 0.95 }))
  const embers = [0, 1, 2].map(() => add(emitter(q(40), { burst: true, origin: [0, 0, 0], box: [0.4, 0.55, 0.4], vel: [0, 0.95, 0], spread: [0.4, 0.55, 0.4], gravity: 0.5, life: 1.7, size: 0.035, sway: 0.08, color: '#ff7426', hdr: 4, sparkle: true, twinkle: 1 })))
  const ash = [0, 1, 2].map(() => add(emitter(q(32), { burst: true, normal: true, origin: [0, 0, 0], box: [0.45, 0.6, 0.45], vel: [0, 0.4, 0], spread: [0.28, 0.22, 0.28], gravity: 0.12, life: 2.8, size: 0.13, sway: 0.14, color: '#0e0b0a', opacity: 0.8 })))
  const plume = add(emitter(q(44), { burst: true, normal: true, origin: [0, 0, 0], box: [0.5, 0.9, 0.5], vel: [0, 0.55, 0], spread: [0.32, 0.25, 0.32], gravity: 0.25, life: 3.4, size: 0.45, sway: 0.2, color: '#0a0807', opacity: 0.55 }))
  let burnIdx = 0

  // Bullet holes: a ring buffer of decals.
  const holeMat = new MeshBasicMaterial({ map: tex(paintHole()), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })
  const holeGeo = new PlaneGeometry(0.07, 0.07)
  const holes = []
  for (let i = 0; i < 24; i++) {
    const h = new Mesh(holeGeo, holeMat)
    h.visible = false
    h.renderOrder = 3
    root.add(h)
    holes.push(h)
  }
  let holeIdx = 0

  // Ping marker.
  const ping = new Sprite(new SpriteMaterial({ map: tex(paintPing()), depthTest: false, transparent: true, fog: false }))
  ping.scale.setScalar(0.3)
  ping.renderOrder = 10
  ping.visible = false
  root.add(ping)
  let pingT = 0

  // Scanner sweep: a glowing slice travelling down the car.
  const sweep = new Mesh(new PlaneGeometry(W, WAGON.roofHeight), new MeshBasicMaterial({ color: '#4fd8ff', transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: 2, fog: false }))
  sweep.position.y = WAGON.roofHeight / 2
  sweep.visible = false
  root.add(sweep)
  let sweepT = -1
  let sweepFrom = 0

  const local = new Vector3()
  const toLocal = (p) => local.copy(p).sub(root.position)
  let time = 0
  const fire = (e, p) => {
    e.material.uniforms.uOrigin.value.copy(toLocal(p))
    e.material.uniforms.uStart.value = time
  }

  return {
    resize(height, fov) {
      const scale = (height * 0.5) / Math.tan((fov * Math.PI) / 360)
      for (const p of all) p.material.uniforms.uScale.value = scale
    },
    setQuality(next) {
      all[1].userData.on = next > 0.4
      tickEmitter(all[1], time)
    },
    sparks: (p) => fire(sparks, p),
    ichor: (p) => fire(ichor, p),
    // One puff of the burn (embers, or ash once it is nearly gone).
    burn(p, ashOnly = false) {
      const i = burnIdx++ % 3
      if (!ashOnly) fire(embers[i], p)
      fire(ash[i], p)
    },
    plume: (p) => fire(plume, p),
    smoke: (p) => fire(smoke, p),
    // Bullet impact at world point p with world normal n.
    impact(p, n, hard = true) {
      fire(dust, p)
      if (hard) fire(chips, p)
      if (!hard) return
      const h = holes[holeIdx]
      holeIdx = (holeIdx + 1) % holes.length
      h.position.copy(toLocal(p)).addScaledVector(n, 0.004)
      h.lookAt(h.position.x + n.x, h.position.y + n.y, h.position.z + n.z)
      h.rotateZ(Math.random() * Math.PI)
      h.visible = true
    },
    ping(p) {
      ping.position.copy(toLocal(p))
      ping.visible = true
      pingT = 3
    },
    scan(fromZ) {
      sweepT = 0
      sweepFrom = fromZ
      sweep.visible = true
    },
    update(dt) {
      time += dt
      for (const p of all) tickEmitter(p, time) // idle bursts are not drawn
      if (pingT > 0) {
        pingT -= dt
        ping.material.opacity = Math.min(1, pingT)
        ping.scale.setScalar(0.28 + Math.sin(time * 6) * 0.02)
        if (pingT <= 0) ping.visible = false
      }
      if (sweepT >= 0) {
        sweepT += dt / 1.6
        const k = sweepT
        sweep.position.z = sweepFrom - k * (length * 1.1)
        sweep.material.opacity = 0.22 * Math.sin(Math.min(1, k) * Math.PI)
        if (k >= 1) {
          sweepT = -1
          sweep.visible = false
        }
      }
    },
  }
}
