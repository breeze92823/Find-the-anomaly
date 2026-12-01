import { Frustum, Matrix4, ShaderChunk, Sphere } from 'three'

// Light culling in the shaders (lobby lamps, bay glows, the wagon's panel lights, the torch).
// three.js runs the full BRDF (diffuse + GGX specular, plus sheen/clearcoat where used) for every
// point and spot light on every pixel, even where the light's range cut-off has already made its
// colour exactly 0 (getPointLightInfo / getSpotLightInfo set `directLight.visible` for that).
// With 15 lamps in the lobby most pixels sit in range of only a few, so skipping the invisible
// ones saves most of the lighting work while every pixel comes out the same: a skipped light
// would have added colour x 0. Must run before any material compiles (imported first in main.js).
const CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );'
const src = ShaderChunk.lights_fragment_begin
const at = (from) => src.indexOf(CALL, from)
const point = at(src.indexOf('NUM_POINT_LIGHTS > 0'))
const spot = at(src.indexOf('NUM_SPOT_LIGHTS > 0'))
if (point > 0 && spot > point) {
  const guard = `if ( directLight.visible ) { ${CALL} }`
  ShaderChunk.lights_fragment_begin = src.slice(0, point) + guard + src.slice(point + CALL.length, spot) + guard + src.slice(spot + CALL.length)
} else if (import.meta.env.DEV) {
  console.warn('lightcull: three.js lights_fragment_begin changed, culling not applied')
}
export const lightCullApplied = point > 0 && spot > point

// Tried and dropped (measured): skipping the shadow lookup on surfaces facing away from the
// light (dotNL <= 0, where the light adds exactly 0) was pixel-identical but no faster in the
// lobby and ~3 ms slower in the wagon (the branch hurts the shadow-tap scheduling). Shadows are
// already cheap here: the shadow-map pass costs ~0.1 ms in the lobby, ~0.8 ms in a ride.
// Also tried and dropped: a static shadow cache (static casters baked once, blitted into the map
// each frame, moving casters drawn on top). Pixel-identical, but the 2048^2 colour + depth blit
// costs ~2.3 ms, more than drawing the ~53k static shadow triangles it saves.

// Per frame, on the CPU: a point light whose whole range (its `distance` sphere) lies outside the
// camera's view cannot light any pixel on screen, so it is set to intensity 0 for this frame only
// (restored right after rendering). The shader guard above then skips it for every pixel at once,
// and the light count, and so the compiled shaders, never change. Pixel-identical by construction
// (checked: 0 changed pixels across several lobby views).
const frustum = new Frustum()
const viewProj = new Matrix4()
const sphere = new Sphere()
export function createLightCuller() {
  const lights = new WeakMap() // scene -> { list, at }
  const off = [] // [light, intensity] switched off this frame
  let frame = 0
  function pointLights(scene) {
    let e = lights.get(scene)
    if (!e || frame - e.at > 120) {
      // Lights are added at build time; a slow re-scan catches any added later.
      const list = []
      scene.traverse((o) => o.isPointLight && o.distance > 0 && list.push(o))
      lights.set(scene, (e = { list, at: frame }))
    }
    return e.list
  }
  return {
    before(scene, camera) {
      frame++
      if (!lightCullApplied) return
      camera.updateMatrixWorld()
      viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert())
      frustum.setFromProjectionMatrix(viewProj)
      for (const l of pointLights(scene)) {
        if (l.intensity === 0 || !l.visible) continue
        sphere.center.setFromMatrixPosition(l.matrixWorld)
        sphere.radius = l.distance
        if (!frustum.intersectsSphere(sphere)) {
          off.push(l, l.intensity)
          l.intensity = 0
        }
      }
    },
    after() {
      for (let i = 0; i < off.length; i += 2) off[i].intensity = off[i + 1]
      off.length = 0
    },
  }
}
