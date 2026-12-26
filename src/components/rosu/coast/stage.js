// Everything that draws the coast, without the page: renderer, light, builders
// and the per-frame update. scene.js adds input, scheduling and cleanup.
import * as T from 'three';
import { buildGround } from './ground.js';
import { buildHorizon } from './horizon.js';
import { sunbather } from './jerry.js';
import { buildMeadow } from './meadow.js';
import { buildPalms } from './palms.js';
import { paperRenderer } from './paper.js';
import { loadPigment } from './pigment.js';
import { buildSea } from './sea.js';
import { BeachShadow, tiled } from './shadows.js';
import { createBreeze, updateWind, windUniforms } from './wind.js';
import { HOME, SUN, landY } from './world.js';

// `detail` scales instance counts; builders may also read `tier`. Shadow texels
// are in metres; `thrift` says how often shadows are redrawn, see BeachShadow.
// scene.js moves the pixel ratio between the two limits; `sharpest` is the upper.
export const QUALITY = {
  high: { tier: 'high', detail: 1, shadowTexel: .014, thrift: 0, samples: 4, pixelRatio: 1.5, leastRatio: 1 },
  low: { tier: 'low', detail: .45, shadowTexel: .021, thrift: 1, samples: 4, pixelRatio: 2, leastRatio: .9 },
};

// Bundlers write NODE_ENV in; a page that loads these files as they are has none.
export const developing = (() => { try { return process.env.NODE_ENV !== 'production'; } catch { return true; } })();

// The sharpest a canvas of this size, in CSS pixels, is drawn. Only a phone's
// screen is small enough to go past 1.5; the steps keep an address bar that
// slides away from changing it.
export const sharpest = (quality, width, height) =>
  Math.min(window.devicePixelRatio, quality.pixelRatio, Math.max(1.5, Math.floor(4 * Math.sqrt(1.8e6 / (width * height))) / 4));

const breathe = () => new Promise(resolve => setTimeout(resolve));

// The paints splice themselves into three's Lambert, basic and depth shaders by
// name, and String.replace says nothing when a name is gone: the scene just
// turns white. Name the seams here once, so an upgrade of three stops with a
// message.
const SEAMS = {
  lambert: {
    vertexShader: ['void main() {', '#include <beginnormal_vertex>', '#include <normal_vertex>', '#include <begin_vertex>', '#include <project_vertex>'],
    fragmentShader: ['#include <map_fragment>', '#include <normal_fragment_begin>', '#include <opaque_fragment>', '#include <dithering_fragment>'],
  },
  basic: { fragmentShader: ['#include <color_fragment>'] },
  depth: { vertexShader: ['void main() {', '#include <begin_vertex>'] },
};
function checkSeams() {
  const gone = [];
  for (const [name, stages] of Object.entries(SEAMS)) for (const [stage, seams] of Object.entries(stages)) {
    for (const seam of seams) if (!T.ShaderLib[name]?.[stage]?.includes(seam)) gone.push(`${name}.${stage} ${seam}`);
  }
  if (!tiled && developing) gone.push('the call to getShadow for the sun');
  if (gone.length) throw new Error('three changed, and the coast paints into it by name. Missing: ' + gone.join(', '));
  if (!tiled) console.warn('coast: three changed its shadow lookup; using its own shadows');
}

// Everything the scene holds on the GPU, including textures that paints attach
// while compiling and that no material lists by itself.
function holdings(scene, renderer) {
  const all = new Set();
  scene.traverse(object => {
    if (object.isLight || object.isInstancedMesh) all.add(object);
    if (object.geometry) all.add(object.geometry);
    for (const material of [object.material, object.customDepthMaterial, object.customDistanceMaterial].flat()) {
      if (!material) continue;
      const { uniforms = {} } = renderer.properties.get(material);
      for (const value of [...Object.values(material), ...Object.values(uniforms).map(uniform => uniform?.value)])
        if (value?.isTexture) all.add(value.renderTarget ?? value);
      all.add(material);
    }
  });
  return all;
}

// The renderer compiles paints ahead of time but not the depth materials its
// shadow pass swaps in, so lend those to the casters for one compile. Casters
// without one get ours, because three never frees the one it would make.
async function compileShadows(scene, camera, renderer) {
  const plain = new T.MeshDepthMaterial(), seen = new Set(), waits = [];
  const { fog } = scene, flip = { [T.FrontSide]: T.BackSide, [T.BackSide]: T.FrontSide, [T.DoubleSide]: T.DoubleSide };
  const target = new T.WebGLRenderTarget(1, 1);
  renderer.setRenderTarget(target);
  scene.fog = null; // the shadow pass has none, and fog is part of a program's key
  scene.traverse(caster => {
    const { material } = caster;
    if (!caster.castShadow || !material || Array.isArray(material)) return;
    const depth = caster.customDepthMaterial ??= plain;
    const side = material.shadowSide ?? flip[material.side], key = [depth.uuid, side, caster.isInstancedMesh].join();
    if (seen.has(key)) return;
    seen.add(key);
    depth.side = side; depth.needsUpdate = true;
    caster.material = depth;
    waits.push(renderer.compileAsync(caster, camera, scene));
    caster.material = material;
  });
  scene.fog = fog;
  renderer.setRenderTarget(null);
  target.dispose();
  await Promise.all(waits);
}

// Visitors get no word from three when their driver turns a shader down: the
// layer is just missing, or the page is black. Ask once all have been compiled.
function checkPrograms(renderer) {
  const gl = renderer.getContext();
  if (gl.isContextLost()) return;
  const refused = renderer.info.programs.filter(({ program }) => !gl.getProgramParameter(program, gl.LINK_STATUS));
  if (refused.length) throw new Error('coast: this GPU refuses ' + refused.map(({ name, type }) => name || type).join(', '));
}

/**
 * Build the coast on a canvas. An aborted `signal` stops between builders and
 * frees what exists so far.
 */
export async function createStage(canvas, { tier = 'high', signal } = {}) {
  checkSeams();
  const quality = QUALITY[tier];
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  // The canvas may have carried an earlier renderer, which shares its context.
  renderer.resetState();
  // Reading back every shader's log holds the first frame up for visitors.
  renderer.debug.checkShaderErrors = developing;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(HOME.fov, 1, .12, 1100);
  scene.fog = new T.FogExp2(0xf1e1c6, .0037);
  // Lavender from the sky, peach back from the sand.
  scene.add(new T.HemisphereLight(0xdde6ff, 0xdcbd98, 1.15));
  const sun = new T.DirectionalLight(0xffedd3, 2.3);
  sun.position.copy(SUN);
  sun.castShadow = true; sun.shadow = new BeachShadow(quality.shadowTexel, Math.min(renderer.capabilities.maxTextureSize, 4096));
  sun.shadow.thrift = quality.thrift;
  scene.add(sun, sun.target);

  let pigment, paper, now = 0;
  function dispose() {
    for (const thing of [...holdings(scene, renderer), paper, pigment]) thing?.dispose();
    renderer.dispose();
  }
  try {
    pigment = await loadPigment();
    const uniforms = { time: { value: 0 }, ...windUniforms };
    const context = { renderer, pigment, quality, uniforms, boxes: sun.shadow.tiles };
    const updates = [];
    // One builder per task, so page input stays responsive while the coast loads.
    for (const build of [buildHorizon, buildGround, buildSea, buildPalms, buildMeadow]) {
      signal?.throwIfAborted();
      const { object, update } = await build(context);
      scene.add(...[object].flat());
      if (update) updates.push(update);
      await breathe();
    }
    const jerry = await sunbather(landY, pigment);
    jerry.name = 'jerry'; scene.add(jerry);
    await breathe();
    signal?.throwIfAborted();

    paper = paperRenderer(renderer, scene, camera, quality);
    await breathe();
    // Have every program and image ready before the first frame, a task at a time.
    await paper.compile();
    await compileShadows(scene, camera, renderer);
    checkPrograms(renderer);
    for (const thing of holdings(scene, renderer)) {
      signal?.throwIfAborted();
      if (!thing.isTexture) continue;
      renderer.initTexture(thing);
      await breathe();
    }
    signal?.throwIfAborted();

    const breeze = createBreeze();
    return {
      renderer, scene, camera, quality, dispose,
      animate(t) {
        now = uniforms.time.value = t;
        updateWind(breeze, t);
        for (const update of updates) update(t);
      },
      // Spend less on shadows from now on; `level` as in BeachShadow.
      spare(level) { sun.shadow.thrift = Math.max(sun.shadow.thrift, level); },
      render() {
        sun.shadow.schedule(now);
        paper.render();
      },
      resize(width, height, pixelRatio = sharpest(quality, width, height)) {
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(width, height, false);
        camera.aspect = width / height; camera.updateProjectionMatrix();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
