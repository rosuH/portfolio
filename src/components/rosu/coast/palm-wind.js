// How a palm moves. Trunks, fronds, nuts and their shadows all share this code,
// so a crown can never drift off its trunk or its silhouette on the sand.
import * as T from 'three';
import { lens, windUniforms } from './wind.js';

const breezeGLSL = `
  uniform float windTime, windGust, pixel;
  uniform vec3 windDir;
  // Trunks give a little at the top. 'lift' runs from 0 at the root to 1 at the crown.
  vec3 trunkSway(float lift, float phase) {
    float lean = (.022 + .10 * windGust) * (.8 + .2 * sin(windTime * 1.3 + phase));
    return windDir * lean * lift * lift;
  }
`;

// Paints are spliced into three's shaders by name. A name that three has changed
// must stop the scene, not leave it white.
export function splice(source, find, put) {
  if (!source.includes(find)) throw new Error('three changed: no ' + find);
  return source.replace(find, () => put);
}

// Swap a material's vertex stage for `grow()`, which sets `grown` (world
// position) and `grownNormal`. Depth materials skip the normal.
export function growing(material, name, vertex) {
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, windUniforms, lens);
    const painted = !material.isMeshDepthMaterial;
    let { vertexShader: code, fragmentShader: paint } = shader;
    code = splice(code, 'void main() {', `${painted ? '#define PAINTED\nattribute float veil;\nvarying float vVeil;\n' : ''}${breezeGLSL}${vertex}\nvoid main() {\n grow();`);
    code = splice(code, '#include <begin_vertex>', `vec3 transformed = grown;${painted ? ' vVeil = veil;' : ''}`);
    if (painted) {
      code = splice(code, '#include <beginnormal_vertex>', 'vec3 objectNormal = grownNormal;');
      // A tree the camera is about to enter thins out as a whole. Every layer of
      // it covers the same samples of a pixel, so it fades like one sheet.
      paint = 'varying float vVeil;\n' + splice(paint, '#include <dithering_fragment>', `
        gl_FragColor.a = vVeil + (fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) - .5) * .24 * step(vVeil, .999);`);
    }
    shader.vertexShader = code; shader.fragmentShader = paint;
  };
  material.customProgramCacheKey = () => key.call(material) + '|palm-' + name;
  return material;
}

export function growingShadow(name, vertex) {
  return growing(new T.MeshDepthMaterial({ side: T.DoubleSide }), name, vertex);
}

// Per-tree data of one level of detail, refilled when the view changes. `slots`
// maps an attribute to its size and holds at most `most` instances.
export function swayingMesh(geometry, paint, slots, most) {
  for (const [name, size] of Object.entries(slots)) {
    geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(most * size), size).setUsage(T.DynamicDrawUsage));
  }
  geometry.instanceCount = 0;
  const mesh = new T.Mesh(geometry, paint);
  // Bounds of the unplaced geometry say nothing about where the shader puts it.
  mesh.frustumCulled = false;
  // Coverage costs a phone its early depth test, so ask for it only in a fade.
  mesh.fading = false;
  mesh.onBeforeRender = () => { paint.alphaToCoverage = mesh.fading; };
  mesh.onAfterRender = () => { paint.alphaToCoverage = false; };
  return mesh;
}
