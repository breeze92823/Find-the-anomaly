import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { BLOOM } from './config.js'

// Optional bloom, so the neon lane rails, the waterfall, the VIP gate and the
// particles glow like the reference. The scene renders into a half-float
// target (HDR, before tone mapping); the bloom pass only picks up what is
// brighter than BLOOM.threshold, which ordinary sunlit surfaces stay under,
// so materials opt in by going HDR (emissive or a colour scaled above 1).
// A horror pass (off unless a scare drives it: chromatic split, lens warp,
// tearing, red bleed) sits after the bloom. OutputPass then applies the
// renderer's tone mapping + sRGB. Off on the lighter graphics presets: there
// the plain renderer.render path is used (the DOM scare overlay still works).
const HorrorShader = {
  uniforms: { tDiffuse: { value: null }, uAmount: { value: 0 }, uTear: { value: 0 }, uRed: { value: 0 }, uTime: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uAmount, uTear, uRed, uTime;
    varying vec2 vUv;
    float h(float n) { return fract(sin(n) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      uv = 0.5 + c * (1.0 - uAmount * 0.12 * r2 * 4.0); // lens pull toward the centre
      // Horizontal tearing in a few bands.
      float band = floor(uv.y * 24.0 + floor(uTime * 18.0) * 7.0);
      float tear = step(0.82, h(band + floor(uTime * 23.0))) * (h(band * 1.7) - 0.5) * 0.06 * uTear;
      uv.x += tear;
      vec2 dir = c * uAmount * 0.022 + vec2(tear * 0.4, 0.0);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + dir).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - dir).b;
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(lum * 1.25, lum * 0.32, lum * 0.26), uRed);
      gl_FragColor = vec4(col, 1.0);
    }`,
}
export function createPostFx(renderer, scene, camera) {
  let composer = null
  let bloom = null
  let pass = null
  let horror = null
  let enabled = false
  let samples = 0 // MSAA samples of the scene target (the preset's; adaptive quality may lower them)
  let presetSamples = 0
  let bloomOn = true // adaptive quality can switch the bloom pass off, keeping MSAA + tone mapping
  const scare = { amount: 0, tear: 0, red: 0, time: 0 }
  const size = new Vector2()

  // Bloom's last step normally blends the glow additively back into the scene target (src x
  // srcAlpha + dst). That target is the 4x MSAA one, so the blend runs per sample and forces a
  // second full-screen MSAA resolve: ~2/3 of the bloom's GPU time. While no pass sits between
  // bloom and output (the horror pass is off), that blend is skipped and the output pass adds
  // the same glow (rgb x alpha, same texture, same UVs) right before tone mapping instead.
  // During a scare the original path runs, since the horror pass needs the glowing image.
  // Not bit-exact: the old blend rounded scene + glow to half float per MSAA sample; this adds in
  // full precision, so ~1-3% of pixels come out 1/255 apart (measured; never more). Invisible.
  let deferBlend = false
  let foldBloom = true // dev switch (__game.postfx.foldBloom) for A/B checks
  let output = null
  function build() {
    composer?.dispose()
    bloom?.dispose()
    output?.dispose()
    renderer.getSize(size)
    const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples })
    composer = new EffectComposer(renderer, target)
    pass = new RenderPass(scene, camera)
    composer.addPass(pass)
    bloom = new UnrealBloomPass(new Vector2(size.x, size.y), BLOOM.strength, BLOOM.radius, BLOOM.threshold)
    bloom.enabled = bloomOn
    const b = bloom
    const quadRender = b.fsQuad.render.bind(b.fsQuad)
    b.fsQuad.render = (r) => {
      if (deferBlend && b.fsQuad.material === b.blendMaterial) return // the output pass adds it
      quadRender(r)
    }
    composer.addPass(bloom)
    horror = new ShaderPass(HorrorShader)
    horror.enabled = false
    composer.addPass(horror)
    output = new OutputPass()
    output.uniforms.tBloom = { value: bloom.renderTargetsHorizontal[0].texture }
    output.uniforms.uBloomAdd = { value: 0 }
    output.material.fragmentShader = output.material.fragmentShader
      .replace('uniform sampler2D tDiffuse;', `uniform sampler2D tDiffuse;
uniform sampler2D tBloom;
uniform float uBloomAdd;`)
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = texture2D( tDiffuse, vUv );\n\t\t\tif ( uBloomAdd > 0.5 ) { vec4 bl = texture2D( tBloom, vUv ); gl_FragColor.rgb += bl.rgb * bl.a; }')
    if (!output.material.fragmentShader.includes('tBloom, vUv')) output.uniforms.tBloom.value = null // three changed: fall back below
    composer.addPass(output)
    composer.setPixelRatio(renderer.getPixelRatio())
    composer.setSize(size.x, size.y)
  }

  return {
    get bloom() {
      return bloom // for tuning from the dev console
    },
    get foldBloom() {
      return foldBloom
    },
    set foldBloom(v) {
      foldBloom = !!v
    },
    get active() {
      return enabled && !!composer // the composer path (it does the antialiasing itself)
    },
    // preset: a graphicsPreset() result (bloom + antialias decide the setup).
    configure(preset) {
      enabled = !!preset.bloom
      if (!enabled) {
        composer?.dispose()
        composer = null
        bloom = null
        horror = null
        return
      }
      presetSamples = samples = preset.antialias ? 4 : 0
      bloomOn = true
      build()
    },
    // Adaptive quality (perf.js): fewer MSAA samples (never more than the preset's) and the
    // bloom pass on/off. Resolution is never touched.
    setLoad({ msaa = presetSamples, bloom: wantBloom = true } = {}) {
      if (!composer) return
      const next = Math.min(msaa, presetSamples)
      bloomOn = wantBloom
      if (bloom) bloom.enabled = wantBloom
      if (next !== samples) {
        samples = next
        build()
      }
    },
    setSize(w, h) {
      if (!composer) return
      composer.setPixelRatio(renderer.getPixelRatio())
      composer.setSize(w, h)
    },
    // Scare distortion (0..1 each); costs nothing while all are 0.
    setHorror(amount, tear = 0, red = 0) {
      scare.amount = amount
      scare.tear = tear
      scare.red = red
    },
    // Swaps the scene drawn (lobby <-> wagon).
    setScene(next) {
      scene = next
      if (pass) pass.scene = next
    },
    render() {
      if (horror) {
        const on = scare.amount + scare.tear + scare.red > 0.003
        horror.enabled = on
        if (on) {
          const u = horror.uniforms
          u.uAmount.value = scare.amount
          u.uTear.value = scare.tear
          u.uRed.value = scare.red
          u.uTime.value = performance.now() / 1000
        }
      }
      if (enabled && composer) {
        const fold = foldBloom && !horror.enabled && bloom.enabled && !!output.uniforms.tBloom.value
        deferBlend = fold
        output.uniforms.uBloomAdd.value = fold ? 1 : 0
        composer.render()
      }
      else renderer.render(scene, camera)
    },
  }
}
