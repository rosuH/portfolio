import * as T from 'three';
import { randomSource } from './world.js';

const TILE = 256, WRAP = TILE - 1;

// Two box passes each way stand in for a gaussian. The edges wrap, and the
// result is scaled to unit spread.
function blurred(source, radius) {
  let from = source, to = new Float32Array(source.length), spare = new Float32Array(source.length);
  for (let pass = 0; pass < 4; pass++) {
    const step = pass % 2 ? TILE : 1, next = TILE + 1 - step;
    for (let line = 0; line < TILE; line++) {
      const start = line * next;
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += from[start + (i & WRAP) * step];
      for (let i = 0; i < TILE; i++) {
        to[start + i * step] = sum;
        sum += from[start + (i + radius + 1 & WRAP) * step] - from[start + (i - radius & WRAP) * step];
      }
    }
    from = to; to = spare; spare = from;
  }
  let square = 0;
  for (let i = 0; i < from.length; i++) square += from[i] * from[i];
  const scale = 1 / Math.sqrt(square / from.length);
  for (let i = 0; i < from.length; i++) from[i] *= scale;
  return from;
}

// Cold-press paper and the ways of water on it, as one repeating tile.
// r: tooth, bumps of uneven size; g: granulation, pigment caught in clumps in
// the hollows; b: slow drift in how much water the wash carried; a: backruns,
// pale where water ran back into a drying wash, with a frilled darker rim.
function paperTile() {
  const rand = randomSource(5521), n = TILE * TILE, noise = new Float32Array(n);
  for (let i = 0; i < n; i++) noise[i] = rand() - .5;
  const fine = blurred(noise, 1), mid = blurred(noise, 2), broad = blurred(noise, 13);
  const run = new Float32Array(n);
  for (let k = 0; k < 9; k++) {
    const x = Math.floor(rand() * TILE), y = Math.floor(rand() * TILE), r = 16 + 30 * rand(), deep = .5 + .5 * rand(), reach = Math.ceil(r + 26);
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
      const at = (y + j & WRAP) * TILE + (x + i & WRAP);
      const inside = r - Math.sqrt(i * i + 1.5 * j * j) + 6.5 * broad[at] + 2.2 * mid[at];
      if (inside < -4) continue;
      const mark = deep * (inside > 0 ? .9 * Math.exp(-inside / 2.2) - .75 * Math.exp(-inside / 15) : .9 * Math.exp(inside / .8));
      if (Math.abs(mark) > Math.abs(run[at])) run[at] = mark;
    }
  }
  const data = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const tooth = 1.9 * noise[i] + .62 * fine[i] + .28 * mid[i], hollow = Math.max(0, -tooth);
    data[i * 4] = 128 + 44 * tooth;
    data[i * 4 + 1] = 128 + 62 * (hollow * (1 + .5 * broad[i + 9000 & n - 1]) - .38);
    data[i * 4 + 2] = 128 + 44 * broad[i];
    data[i * 4 + 3] = 128 + 120 * run[i];
  }
  const tile = new T.DataTexture(new Uint8Array(data.buffer), TILE, TILE);
  tile.wrapS = tile.wrapT = T.RepeatWrapping;
  tile.minFilter = tile.magFilter = T.LinearFilter;
  tile.needsUpdate = true;
  return tile;
}

const vertexShader = `varying vec2 st;
  void main(){st=position.xy*.5+.5;gl_Position=vec4(position,1.);}`;

// A small copy of the page. rgb: sunlit paint only, for a faint warm glow; sky and
// shade stay out, so nothing hazes over. a: how light the page is around here.
const glowShader = `
  varying vec2 st; uniform sampler2D page; uniform vec2 step1;
  void main(){
    vec4 sum=vec4(0.);
    for(int y=0;y<4;y++)for(int x=0;x<4;x++){
      vec3 c=texture2D(page,st+step1*(vec2(x,y)-1.5)).rgb;
      sum+=vec4(c*smoothstep(.50,.92,c.r)*smoothstep(-.02,.22,c.r-c.b),sqrt(dot(c,vec3(.25,.65,.10))));
    }
    gl_FragColor=sum/16.;
  }`;

const spreadShader = `
  varying vec2 st; uniform sampler2D page; uniform vec2 step1;
  void main(){
    vec4 sum=vec4(0.); float total=0.;
    for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
      vec2 o=vec2(x,y); float w=exp(-.28*dot(o,o));
      sum+=w*texture2D(page,st+step1*o*1.6); total+=w;
    }
    gl_FragColor=sum/total;
  }`;

const finishShader = `
  varying vec2 st; uniform sampler2D page,glow,tile; uniform vec2 dot1; uniform float ratio;
  const vec3 eye=vec3(.25,.65,.10);
  // A square root is close enough to display values for comparing neighbours.
  vec3 at(vec2 p){return sqrt(texture2D(page,p).rgb);}
  void main(){
    vec2 sheet=gl_FragCoord.xy/ratio;
    // Broad wet marks first, then the paper itself at two sizes and angles, so
    // the eye never finds the repeat.
    vec4 water=texture2D(tile,mat2(.96,.28,-.28,.96)*sheet/1130.+.37)-.5;
    vec4 near=texture2D(tile,sheet/256.)-.5;
    vec4 wide=texture2D(tile,mat2(.80,-.60,.60,.80)*sheet/391.+.61)-.5;
    float tooth=.85*near.r+.45*wide.r, grain=.90*near.g+.32*wide.g;

    // A brush never follows an outline exactly: shift it by about a pixel.
    vec2 hand=st+dot1*3.6*vec2(near.b,wide.b);
    // Edges are gone over firmly in one place and barely touched in the next.
    float press=clamp(.5+3.8*water.b+1.4*wide.b,0.,1.), brush=mix(1.15,2.3,press);
    vec3 here=at(hand), ring=vec3(0.), low=here, high=here; vec2 slope=vec2(0.);
    for(int i=0;i<8;i++){
      float a=.3927+.7854*float(i); vec2 o=vec2(cos(a),sin(a));
      vec3 c=at(hand+dot1*brush*o); ring+=.125*c; slope+=o*dot(c,eye); low=min(low,c); high=max(high,c);
    }
    // Multisampling leaves a few steps on hard edges. Smooth along the edge,
    // never across it, so leaves stay thin and sharp.
    float steep=length(slope);
    vec2 along=dot1*vec2(-slope.y,slope.x)/max(steep,1e-4)*.62;
    here=mix(here,.5*(at(hand+along)+at(hand-along)),.72*smoothstep(.12,.55,steep));
    // Moving the page softened it by a fraction of a pixel; firm it up again.
    here=clamp(here+.45*(here-ring),low,high);
    vec3 paint=sRGBTransferOETF(vec4(here*here,1.)).rgb;
    float light=dot(paint,eye);
    vec4 around=texture2D(glow,st);

    // From here on, more or less pigment in the same colour. load is relative.
    float load=.10*water.b+.05*wide.b;
    // Pigment pools just inside the darker side of a wash, where it dries last:
    // a thin line on the edge itself and a slow rise towards it.
    float line=max(dot(ring-here,eye)-.008,0.);
    load+=min(line*mix(1.2,6.5,press),.50);
    load+=.34*clamp(around.a-light-.03,0.,.34);
    // Backruns, and pigment settling in the hollows of the paper.
    float dark=1.-max(paint.r,max(paint.g,paint.b));
    load+=water.a*(.10+.22*dark);
    load+=grain*(.08+.15*smoothstep(.12,.62,dark));
    // Thin washes let the tooth of bare paper through.
    load-=tooth*.26*smoothstep(.45,.85,light);
    paint=pow(max(paint,vec3(.004)),vec3(1.+load));

    // Sober, warm-leaning pigments: neon mint and lime do not come in tubes.
    light=dot(paint,eye);
    float fresh=max(paint.g-paint.r,0.)*smoothstep(-.09,.08,paint.g-paint.b);
    paint+=fresh*vec3(.17,-.060,-.030);
    paint=mix(light*vec3(1.035,1.,.93),paint,.95);
    // Washes drift between warm and cool as they are mixed on the sheet.
    paint+=water.b*vec3(.030,.004,-.030);

    vec3 bloom=sRGBTransferOETF(vec4(around.rgb,1.)).rgb;
    paint+=(1.-paint)*bloom*vec3(.110,.086,.050);
    gl_FragColor=vec4(min(paint,vec3(.995,.984,.955)),1.);
  }`;

// Composite onto paper after the 3D pass. DOM type stays at native resolution.
// Everything here is sized in CSS pixels, so a phone, a retina screen and a
// lowered pixel ratio all show the same sheet.
export function paperRenderer(renderer, scene, camera, quality) {
  // The target stores sRGB, so blending and the multisample resolve both happen
  // in linear light and thin leaves keep even edges against the sky.
  const target = new T.WebGLRenderTarget(1, 1, { colorSpace: T.SRGBColorSpace, samples: quality.samples, resolveDepthBuffer: false });
  const small = { colorSpace: T.SRGBColorSpace, depthBuffer: false };
  const lit = new T.WebGLRenderTarget(1, 1, small), glow = new T.WebGLRenderTarget(1, 1, small);
  const tile = paperTile();
  const size = new T.Vector2();
  const triangle = new T.BufferGeometry();
  triangle.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));

  function pass(fragmentShader, uniforms) {
    const material = new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms, vertexShader, fragmentShader });
    const sheet = new T.Mesh(triangle, material);
    sheet.frustumCulled = false;
    return sheet;
  }
  const gather = pass(glowShader, { page: { value: target.texture }, step1: { value: new T.Vector2() } });
  const spread = pass(spreadShader, { page: { value: lit.texture }, step1: { value: new T.Vector2() } });
  const finish = pass(finishShader, {
    page: { value: target.texture }, glow: { value: glow.texture }, tile: { value: tile },
    dot1: { value: new T.Vector2() }, ratio: { value: 1 },
  });
  const steps = [[target, scene], [lit, gather], [glow, spread], [null, finish]];

  function fit() {
    renderer.getDrawingBufferSize(size);
    const ratio = renderer.getPixelRatio(), { uniforms } = finish.material;
    if (target.width === size.x && target.height === size.y && uniforms.ratio.value === ratio) return;
    const w = Math.max(1, Math.round(size.x / ratio / 8)), h = Math.max(1, Math.round(size.y / ratio / 8));
    target.setSize(size.x, size.y); lit.setSize(w, h); glow.setSize(w, h);
    gather.material.uniforms.step1.value.set(.25 / w, .25 / h);
    spread.material.uniforms.step1.value.set(1 / w, 1 / h);
    uniforms.dot1.value.set(ratio / size.x, ratio / size.y);
    uniforms.ratio.value = ratio;
  }

  return {
    render() {
      fit();
      for (const [into, what] of steps) {
        renderer.setRenderTarget(into);
        renderer.render(what, camera);
      }
    },
    // Programs depend on the target they draw into, so compile each with its own.
    async compile() {
      const waits = steps.map(([into, what]) => {
        renderer.setRenderTarget(into);
        return renderer.compileAsync(what, camera);
      });
      renderer.setRenderTarget(null);
      await Promise.all(waits);
    },
    dispose() {
      for (const thing of [target, lit, glow, tile, triangle, gather.material, spread.material, finish.material]) thing.dispose();
    },
  };
}
