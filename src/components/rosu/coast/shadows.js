// The sun's shadow: which part of the beach is mapped how finely, when it is
// redrawn, and how the paints read it.
import * as T from 'three';
import { SUN } from './world.js';

// The orbit always circles the same spot, so the shadow boxes are
// fixed to the beach instead of following the camera and texels never swim.
// Seen from the sun, one fine box holds the two near palms, the sunbather and
// the dune that fills the home view; a coarse one holds the whole beach. Both
// live in one map. Units are metres across the light.
const toSun = SUN.clone().normalize();
const across = new T.Vector3(0, 1, 0).cross(toSun).normalize();
const upward = toSun.clone().cross(across);
const box = (x, y, coarser) => ({ x, y, w: x[1] - x[0], h: y[1] - y[0], coarser });
const NEAR = box([-15.8, 2.8], [-9.8, 7.8], 1), FAR = box([-42, 8], [-31.5, 31.5], 4);
const DEPTH = [-52, 54], DEEP = DEPTH[1] - DEPTH[0];
// The share of the near box, along each edge, over which the far one takes over.
const SEAM = .05;

// Shadow casters live here: three's shadow pass looks into it, the camera does not.
const SHADE = 1;
// A caster for one box: cheap geometry that only its own box ever draws. `paint`
// is never seen, but three takes the sides that cast from it.
export function shadeMesh(geometry, paint, depth, tile) {
  const mesh = new T.Mesh(geometry, paint);
  mesh.customDepthMaterial = depth;
  mesh.castShadow = true;
  mesh.layers.set(SHADE);
  mesh.intersectsFrustum = frustum => frustum === tile.frustum;
  return mesh;
}

// What one box sees. Three asks it which casters to draw.
class Tile extends T.Frustum {
  constructor({ x, y, w, h, coarser }, sheet, left, inner) {
    super();
    Object.assign(this, { x, y, inner, frustum: this, drawn: -Infinity });
    this.camera = new T.OrthographicCamera(x[0], x[1], y[1], y[0], 0, DEEP);
    this.camera.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(across, upward, toSun));
    this.camera.position.copy(toSun).multiplyScalar(DEPTH[1]);
    this.camera.updateMatrixWorld();
    this.view = new T.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.rect = new T.Vector4(left / sheet.w, 0, w / coarser / sheet.w, h / coarser / sheet.h);
  }
  // Can something this big throw a shadow into the box?
  reaches(centre, radius) {
    const u = centre.dot(across), v = centre.dot(upward), { x, y } = this;
    return u + radius > x[0] && u - radius < x[1] && v + radius > y[0] && v - radius < y[1];
  }
  // A shadow keeps its place across the light, so a caster that lies wholly in
  // the fine box would be drawn into the coarse one for nothing.
  intersectsSphere({ center, radius }) {
    if (!this.reaches(center, radius)) return false;
    if (!this.inner) return true;
    const u = center.dot(across), v = center.dot(upward), { x, y, w, h } = this.inner;
    return u - radius < x[0] + SEAM * w || u + radius > x[1] - SEAM * w || v - radius < y[0] + SEAM * h || v + radius > y[1] - SEAM * h;
  }
}

export class BeachShadow extends T.LightShadow {
  constructor(texel, limit) {
    super(new T.OrthographicCamera());
    this.autoUpdate = false;
    // Three's own sampler knows one box only, so give it the middle of the beach.
    const boxes = tiled ? [NEAR, FAR] : [box([-20, 7], [-19, 12], 1.6)];
    const sheet = { w: 0, h: 0 };
    for (const { w, h, coarser } of boxes) { sheet.w += w / coarser; sheet.h = Math.max(sheet.h, h / coarser); }
    // Small GPUs stop at 4096 or even 2048 texels. Let texels grow, or three
    // would squeeze one side only.
    texel = Math.max(texel, sheet.w / limit, sheet.h / limit);
    this.mapSize.set(Math.round(sheet.w / texel), Math.round(sheet.h / texel));
    // Only three's own sampler asks for a radius, in texels. Biases are metres
    // turned into map depth.
    this.radius = 2;
    this.bias = -.022 / DEEP;
    this.normalBias = .018;
    // The casters' layer.
    this.camera.layers.enable(SHADE);
    let left = 0;
    this.tiles = boxes.map((shape, i) => {
      const tile = new Tile(shape, sheet, left, i ? boxes[0] : null);
      left += shape.w / shape.coarser;
      return tile;
    });
    this.matrix.makeScale(.5, .5, .5).setPosition(.5, .5, .5).multiply(this.tiles[0].view);
    this.due = [...this.tiles];
    this.thrift = 0;
  }
  updateMatrices() {}
  getViewportCount() { return this.due.length; }
  getCamera(i = 0) { return this.due[i].camera; }
  getFrustum(i = 0) { return this.due[i]; }
  getViewport(i) { return this.due[i].rect; }

  // How overdue a box is; 1 is time for a new one. Only the breeze moves a
  // shadow: casters are picked by place, so the view never changes one. Frames
  // come 33 ms apart at rest, so there every frame counts.
  wait({ drawn }, t) {
    return this.thrift < 2 || drawn === -Infinity ? Math.abs(t - drawn) / .025 : 0;
  }
  // `thrift` 0 draws every box that is due, 1 only the most overdue, so the two
  // take turns at any frame rate and neither starves. 2 keeps the shadows as
  // they were last drawn.
  schedule(t) {
    const { tiles, due } = this;
    due.length = 0;
    let worst = 1, pick = null;
    for (const tile of tiles) {
      const wait = this.wait(tile, t);
      if (wait < 1) continue;
      // After a jump, or before the first frame, nothing old is worth showing.
      if (this.thrift === 0 || !this.map || wait > 25) due.push(tile);
      else if (wait >= worst) { worst = wait; pick = tile; }
    }
    if (pick) due.push(pick);
    if (!due.length) return;
    for (const tile of due) tile.drawn = t;
    this.needsUpdate = true;
    if (!this.map) return;
    // Clearing one tile must leave the other alone.
    const { rect } = due[0], { x: w, y: h } = this.mapSize;
    this.map.scissorTest = due.length < tiles.length;
    this.map.scissor.set(Math.round(rect.x * w), 0, Math.ceil(rect.z * w), Math.ceil(rect.w * h));
  }
}

// three 0.187 dropped PCFSoftShadowMap, and its PCF spins five samples per pixel,
// which leaves grain in a wide penumbra. Read the two boxes with even tents
// instead, small where something touches the sand and wide under high fronds.
// Each fetch blends 2x2 texels, so weights and offsets that depend on the place
// within a texel give a tent of 3, 5 or 7 texels exactly, without any banding.
const f = n => n.toFixed(6);
const TENTS = {
  tent3: [16, ['3.-2.*s', '1.+2.*s'], ['(2.-s)/w0-1.', 's/w1+1.']],
  tent5: [144, ['4.-3.*s', 'vec2(7.)', '1.+3.*s'], ['(3.-2.*s)/w0-2.', '(3.+s)/w1', 's/w2+2.']],
  tent7: [2704, ['6.-5.*s', '28.-11.*s', '17.+11.*s', '1.+5.*s'], ['(5.-4.*s)/w0-3.', '(16.-4.*s)/w1-1.', '(5.+7.*s)/w2+1.', 's/w3+3.']],
};
const tent = name => {
  const [total, weights, places] = TENTS[name], each = weights.map((_, i) => i);
  return `
  float ${name}(sampler2DShadow map,vec4 tile,vec2 uv,float z,vec2 texel){
    vec2 at=(tile.zw+uv*tile.xy)/texel, base=floor(at+.5), s=at+.5-base, low=tile.zw+.75*texel, high=tile.zw+tile.xy-.75*texel;
    ${each.map(i => `vec2 w${i}=${weights[i]}, p${i}=(base-.5+${places[i]})*texel;`).join(' ')}
    return (${each.flatMap(i => each.map(j => `w${i}.x*w${j}.y*texture(map,vec3(clamp(vec2(p${i}.x,p${j}.y),low,high),z))`)).join('+')})/${f(total)};
  }`;
};
const SHEET = { w: NEAR.w + FAR.w / FAR.coarser, h: Math.max(NEAR.h, FAR.h / FAR.coarser) };
const boxedShadow = `
  const vec4 nearTile=vec4(${f(NEAR.w / SHEET.w)},${f(NEAR.h / SHEET.h)},0.,0.);
  const vec4 farTile=vec4(${f(FAR.w / FAR.coarser / SHEET.w)},${f(FAR.h / FAR.coarser / SHEET.h)},${f(NEAR.w / SHEET.w)},0.);
  ${Object.keys(TENTS).map(tent).join('')}
  float beachShadow(sampler2DShadow shadowMap,vec2 shadowMapSize,float shadowIntensity,float shadowBias,float shadowRadius,vec4 shadowCoord){
    vec2 uv=shadowCoord.xy, texel=1./shadowMapSize, inside=min(uv,1.-uv);
    float z=min(shadowCoord.z+shadowBias,1.), shadow=1.;
    float close=smoothstep(.004,${f(SEAM)},min(inside.x,inside.y));
    vec2 wide=(uv*vec2(${f(NEAR.w)},${f(NEAR.h)})+vec2(${f(NEAR.x[0] - FAR.x[0])},${f(NEAR.y[0] - FAR.y[0])}))/vec2(${f(FAR.w)},${f(FAR.h)});
    if(close>0.){
      // Does anything block the sun from more than a metre up? Coarse texels
      // answer for the whole neighbourhood, so the soft edge starts outside it.
      float high=1.-smoothstep(.55,1.,tent3(shadowMap,farTile,wide,z-${f(1.1 / DEEP)},texel));
      // A phone's texels are half as large again, so smaller tents reach as far.
      bool rich=shadowMapSize.x>1800.;
      shadow=0.;
      if(high<1.) shadow+=(1.-high)*(rich ? tent5(shadowMap,nearTile,uv,z,texel) : tent3(shadowMap,nearTile,uv,z,texel));
      if(high>0.) shadow+=high*(rich ? tent7(shadowMap,nearTile,uv,z,texel) : tent5(shadowMap,nearTile,uv,z,texel));
    }
    if(close<1.){
      vec2 within=min(wide,1.-wide);
      float shade=min(within.x,within.y)>0. ? tent3(shadowMap,farTile,wide,z,texel) : 1.;
      shadow=mix(shade,shadow,close);
    }
    return mix(1.,shadow,shadowIntensity);
  }
`;
const { ShaderChunk: chunks } = T;
// Teach three's shaders to read both boxes. Where that no longer fits, say so
// in development; a visitor gets three's own plain shadows instead.
function teach() {
  if (chunks.shadowmap_pars_fragment.includes('beachShadow')) return true;
  const call = 'getShadow( directionalShadowMap', stock = chunks.lights_fragment_begin;
  if (!stock.includes(call) || !chunks.shadowmap_pars_fragment.includes('sampler2DShadow directionalShadowMap')) return false;
  chunks.lights_fragment_begin = stock.replace(call, 'beachShadow( directionalShadowMap');
  chunks.shadowmap_pars_fragment += `
    #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF)
      ${boxedShadow}
    #endif`;
  return true;
}
export const tiled = teach();
