import { ADAPTIVE_QUALITY } from './config.js'

// Adaptive quality: when frames run slow, step down through costs that are cheap to lose, one
// level at a time, and climb back once the device has headroom again. The canvas resolution
// (pixel ratio) is NEVER changed: only how often shadow maps are redrawn, the MSAA samples of the
// bloom path, and the bloom pass itself.
//
// Levels (ADAPTIVE_QUALITY.levels) are cumulative; 0 = the preset as is. A level that changes
// nothing on this setup (MSAA / bloom on a phone, where the bloom path is off) is skipped.
// A drop that does not make frames faster (a 30 fps cap: iOS Low Power Mode, a throttled tab, a
// 30 Hz screen) is undone and the levels below are not tried again, so quality is never traded
// for nothing. Stepping back up waits longer after each bounce, so it never oscillates.
export function createAdaptiveQuality({ renderer, postfx, setNeonBloom }) {
  const C = ADAPTIVE_QUALITY
  let preset = null
  let level = 0
  let floor = C.levels.length - 1 // the lowest level still worth trying
  let frameAvg = 1000 / 60
  let wait = C.warmup
  let holdBase = C.every // wait before a step up (doubles after each drop)
  let upHold = 0
  let dropFrom = null // { level, ms } before the last drop, until judged
  let frame = 0
  let shadowEvery = 1

  // What a level means on this setup.
  function effective(l) {
    const L = C.levels[l]
    const composer = postfx.active
    return {
      shadowEvery: preset?.shadows ? Math.max(L.shadowEvery ?? 1, preset.shadowEvery ?? 1) : 1,
      msaa: composer ? (L.msaa ?? 4) : 4,
      bloom: composer ? L.bloom !== false : true,
    }
  }
  const same = (a, b) => a.shadowEvery === b.shadowEvery && a.msaa === b.msaa && a.bloom === b.bloom

  function apply() {
    const e = effective(level)
    shadowEvery = e.shadowEvery
    renderer.shadowMap.autoUpdate = shadowEvery === 1
    renderer.shadowMap.needsUpdate = true
    if (postfx.active) {
      postfx.setLoad({ msaa: e.msaa, bloom: e.bloom })
      setNeonBloom(e.bloom)
    }
    frameAvg = 1000 / 60 // judge the new level on its own frames
  }

  // The nearest level in direction dir that actually changes something here.
  function step(from, dir) {
    const now = effective(from)
    for (let l = from + dir; l >= 0 && l < C.levels.length; l += dir) if (!same(effective(l), now)) return l
    return from
  }

  return {
    get level() {
      return level
    },
    get frameMs() {
      return frameAvg
    },
    // A new graphics preset: start again from its full quality.
    reset(next) {
      preset = next
      level = 0
      floor = C.levels.length - 1
      dropFrom = null
      holdBase = C.every
      wait = C.warmup
      apply()
    },
    // Redraw the shadow maps on the next frame (scene switch).
    invalidate() {
      renderer.shadowMap.needsUpdate = true
    },
    // Call before rendering: throttled shadow refresh.
    beforeRender() {
      if (shadowEvery > 1 && ++frame % shadowEvery === 0) renderer.shadowMap.needsUpdate = true
    },
    // Call after rendering with the frame delta in seconds.
    update(dt) {
      if (!C.enabled || dt <= 0) return
      frameAvg += (Math.min(dt, 0.1) * 1000 - frameAvg) * 0.05
      if ((wait -= dt) > 0) return
      wait = C.every
      if (dropFrom) {
        const helped = frameAvg < dropFrom.ms * 0.92
        dropFrom = helped ? null : dropFrom
        if (!helped) {
          floor = dropFrom.level // that cost was not the bottleneck: stay at or above this level
          level = dropFrom.level
          dropFrom = null
          return apply()
        }
      }
      if (frameAvg > C.slowMs) {
        const next = step(level, 1)
        if (next !== level && next <= floor) {
          dropFrom = { level, ms: frameAvg }
          holdBase = Math.min(holdBase * 2, C.maxHold)
          upHold = holdBase
          level = next
          apply()
        }
      } else if (frameAvg < C.fastMs && level > 0) {
        if ((upHold -= C.every) > 0) return
        upHold = holdBase
        level = step(level, -1)
        apply()
      }
    },
  }
}
