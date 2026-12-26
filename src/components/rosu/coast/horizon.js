import * as T from 'three';
import { washMaterial } from './pigment.js';
import { buildSky } from './sky-paint.js';
import { HOME, randomSource } from './world.js';

// Everything here is laid out as seen from the middle of the beach.
const [midX, , midZ] = HOME.target;

// Each headland is lofted from its ridge down to its own shore, so ridges and
// waterlines are true curves. Only the side facing the beach is built.
// at: centre; half: half length; reach: ridge to shore; ridge: [along, height]
// from the left tip to the right as seen from the beach; haze: 0 near, 1 far.
const HEADLANDS = [
  { at: [111, -50], half: 43, reach: 20, height: 4.9, spurs: 7, seed: 3, wood: 1, haze: .20,
    ridge: [[-1, .02], [-.78, .20], [-.5, .36], [-.28, .50], [-.02, .62], [.22, .96], [.38, 1], [.6, .74], [.82, .42], [1, .02]] },
  { at: [83, -87], half: 33, reach: 16, height: 3.4, spurs: 6, seed: 9, wood: 1, haze: .27,
    ridge: [[-1, .02], [-.84, .24], [-.6, .40], [-.32, .92], [-.12, 1], [.12, .66], [.42, .72], [.7, .40], [1, .02]] },
  { at: [-51, -99], half: 28, reach: 14, height: 4.4, spurs: 5, seed: 17, wood: 1, haze: .20,
    ridge: [[-1, .02], [-.8, .30], [-.5, .52], [-.22, 1], [0, .90], [.3, .52], [.62, .36], [.86, .20], [1, .02]] },
  { at: [-101, 21], half: 42, reach: 20, height: 7, spurs: 7, seed: 29, wood: 1, haze: .15,
    ridge: [[-1, .02], [-.86, .20], [-.6, .34], [-.34, .56], [-.08, .94], [.08, 1], [.3, .70], [.52, .60], [.78, .30], [1, .02]] },
  { at: [62, 106], half: 38, reach: 22, height: 7, spurs: 7, seed: 41, wood: 1, haze: .20,
    ridge: [[-1, .02], [-.82, .26], [-.6, .60], [-.42, .72], [-.2, .58], [.1, .90], [.26, 1], [.5, .66], [.8, .34], [1, .02]] },
  // Farther ranges, seen between and above the near ones.
  { at: [186, -118], half: 78, reach: 34, height: 9.5, spurs: 8, seed: 53, wood: 0, haze: .70,
    ridge: [[-1, .02], [-.8, .22], [-.5, .42], [-.2, .84], [0, 1], [.24, .74], [.5, .80], [.8, .34], [1, .02]] },
  { at: [-146, -150], half: 52, reach: 28, height: 7.5, spurs: 6, seed: 61, wood: 0, haze: .70,
    ridge: [[-1, .02], [-.7, .40], [-.36, 1], [-.1, .82], [.2, .56], [.6, .40], [1, .02]] },
  { at: [-190, 92], half: 70, reach: 34, height: 11, spurs: 8, seed: 71, wood: 0, haze: .68,
    ridge: [[-1, .02], [-.7, .30], [-.4, .56], [-.1, .62], [.2, 1], [.44, .82], [.7, .40], [1, .02]] },
  { at: [32, 214], half: 66, reach: 34, height: 10.5, spurs: 7, seed: 83, wood: 0, haze: .70,
    ridge: [[-1, .02], [-.66, .46], [-.34, .90], [-.14, 1], [.2, .56], [.6, .44], [1, .02]] },
];
// Sea rocks off the points: x, z, half length, height.
const ROCKS = [[57, -101, 3.4, 1.5], [51.5, -103, 1.7, .8], [72, -73, 2.0, .9], [-72, -78, 2.8, 1.2], [-75.5, -74, 1.3, .6], [-93, -27, 2.4, 1.1], [94, 78, 3.0, 1.5], [98.5, 74, 1.5, .8], [22, 118, 2.2, 1.0]];

// Pigment colours. color = rock, woodland, haze; uv = pigment load, sand.
// The land is laid in flat washes with ragged edges. Their pattern is measured
// as the beach sees it, so every headland is painted with the same brush.
const brushwork = `
  float blot(vec2 p) {
    vec2 c=floor(p), f=p-c; f=f*f*(3.-2.*f);
    vec4 h=fract(sin(vec4(c.x,c.x+1.,c.x,c.x+1.)*127.1+vec4(c.y,c.y,c.y+1.,c.y+1.)*311.7)*4375.8545);
    return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
  }
  // Across and up, in metres on a sheet 100 m away.
  vec2 seen(vec3 p) {
    vec2 way=p.xz-vec2(${midX},${midZ});
    return vec2(atan(way.y,-way.x),p.y/length(way))*100.;
  }
  // Tree crowns run together in shade; sun picks out the odd dab on top.
  vec3 woods(vec2 q,float light) {
    float mass=blot(q*vec2(.34,.80)+3.), dab=.7*blot(q*vec2(.72,1.35)+11.)+.3*blot(q*vec2(1.5,2.5)+5.);
    vec3 tone=mix(vec3(.330,.430,.455),vec3(.430,.520,.445),smoothstep(.30,.62,.5*mass+.5*dab));
    return mix(tone,vec3(.655,.680,.430),smoothstep(.48,.66,dab+.42*(light-.5)+.16*(mass-.5)));
  }
  // Distance is a warm veil that thickens towards the water; fog would turn
  // everything to cream.
  vec3 veiled(vec3 paint,float height,float haze) {
    vec3 air=mix(vec3(.900,.872,.820),vec3(.765,.805,.815),smoothstep(0.,4.5,height));
    return mix(paint,air,clamp(haze+.30*haze*(1.-smoothstep(0.,3.5,height)),0.,1.));
  }
`;
const landPaint = `
  float height=paperPosition.y, rock=vColor.r, load=brushUV.x, sand=brushUV.y, haze=vColor.b;
  vec2 q=seen(paperPosition);
  float broad=blot(q*vec2(.085,.22)), mid=blot(q*vec2(.30,.85)+7.), small=blot(q*vec2(1.0,1.9)+19.);
  float ragged=.6*mid+.4*small-.5;
  vec3 painted;
  if(haze>.5) {
    // A far range is one wet shape: blue on the ridge, a warmer plane where the
    // sun strikes, and a foot lost in the haze over the water.
    float struck=smoothstep(.10,.36,lightWash+.34*(broad-.5)+.20*ragged);
    painted=mix(vec3(.560,.640,.725),vec3(.715,.725,.735),.72*struck);
    painted+=vec3(.045,.016,-.018)*(broad-.5);
    painted=mix(painted,vec3(.735,.780,.785),.10+.72*(1.-smoothstep(-.4,4.4,height+3.*(mid-.5))));
  } else {
    float sun=smoothstep(.14,.30,lightWash+.16*ragged+.08*(load-.5));
    vec3 lit=mix(vec3(.880,.825,.625),vec3(.735,.745,.525),smoothstep(.36,.60,.5*load+.5*broad+.35*ragged));
    vec3 shade=mix(vec3(.600,.625,.665),vec3(.500,.560,.600),smoothstep(.30,.70,.6*load+.4*mid));
    lit=mix(lit,mix(vec3(.950,.850,.725),vec3(.850,.715,.625),load),rock);
    shade=mix(shade,mix(vec3(.690,.655,.705),vec3(.575,.560,.645),load),rock);
    lit=mix(lit,vec3(.975,.900,.770),sand); shade=mix(shade,vec3(.810,.765,.760),sand);
    // Gullies take a half tone before they fall into shade.
    painted=mix(shade,lit,.38*smoothstep(-.06,.14,lightWash+.16*ragged)+.62*sun);
    painted-=vec3(.050,.046,.032)*deposit(sun,.22,.20)*(1.-sand);
    float wood=smoothstep(.42,.50,vColor.g*2.-1.+.95*ragged)*step(.02,vColor.g-.5);
    painted=mix(painted,woods(q,sun),wood);
    painted=veiled(painted,height,haze);
    // Bare paper where the land meets the sea, broken here and there.
    float foam=(1.-smoothstep(.06,.22,height))*smoothstep(.30,.56,.5*load+.5*mid);
    painted=mix(painted,vec3(.950,.935,.875),foam*.62);
  }
`;
const canopyPaint = `
  vec3 painted=woods(seen(paperPosition),smoothstep(.06,.40,lightWash)*.7+.4*brushLocal.y);
  painted=veiled(painted,paperPosition.y,vColor.b);
`;

const { smoothstep, lerp } = T.MathUtils;
const cell = (n, seed) => { const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, seed) {
  const i = Math.floor(x), f = x - i;
  return lerp(cell(i, seed), cell(i + 1, seed), f * f * (3 - 2 * f));
}
function along(points, u) {
  let i = 1;
  while (i < points.length - 1 && points[i][0] < u) i++;
  const [a, ha] = points[i - 1], [b, hb] = points[i];
  return lerp(ha, hb, smoothstep(u, a, b));
}

// Shape of one headland. s runs 0 at the ridge to 1 at the shore; negative is
// the far side. Returns local position plus what the ground is made of.
function landform({ half, reach, height, spurs, seed, ridge }) {
  // Spurs: rounded crests with sharp gullies between, uneven in width and size.
  const spurAt = (u, s) => {
    const lean = (.34 * (noise(u * 4 + 5, seed) - .5) + .07 * (noise(u * 7 + s * 4, seed + 12) - .5)) * s;
    const phase = (u + lean) * spurs / 2 + 1.0 * noise(u * 2.7 + 9, seed + 1);
    const crest = 1 - Math.abs(2 * (phase - Math.floor(phase)) - 1);
    const small = 1 - Math.abs(2 * ((phase * 2.7 + .3) % 1 + 1) % 2 - 1);
    return Math.sin(crest * Math.PI / 2) * (.55 + .65 * cell(Math.floor(phase), seed + 2)) + .16 * small;
  };
  return (u, s) => {
    const spur = spurAt(u, Math.max(0, s)), top = along(ridge, u) * height * (.93 + .10 * spur);
    const swell = Math.sqrt(Math.max(0, 1 - u * u));
    const width = reach * (.16 + .84 * swell) * (.62 + .44 * spur) * Math.min(1, .35 + top / height);
    // Points end in low cliffs, bays in sand.
    const point = smoothstep(spur, .35, .85), cliff = Math.min(top * .8, height * lerp(.03, .17, point) * (.7 + .6 * noise(u * 14, seed + 3)));
    let y;
    if (s <= 0) y = top * (1 - 1.5 * s * s) + .4 * top * s;
    else if (s < .84) {
      const d = 1 - s / .84;
      y = cliff + (top - cliff) * (.55 * d + .45 * d * d * (3 - 2 * d));
      y += top * .20 * (spur - .6) * Math.sin(Math.PI * Math.min(1, s / .84)) ** 1.2;
      y += height * .035 * (noise(u * 31 + s * 7, seed + 4) + noise(u * 13 - s * 9, seed + 5) - 1);
    } else y = lerp(cliff, -.5, smoothstep(s, .84, .84 + .16 * lerp(1.3, .62, point)));
    // Weather flutes the cliffs.
    const flute = .9 * (noise(u * half * .62, seed + 9) - .5) * point * smoothstep(s, .76, .86);
    const z = s * width + flute + reach * .20 * Math.sin(u * 2.2 + seed) - reach * .3;
    // Trees keep to the ridge and follow the damp gullies down.
    const wood = smoothstep(.5 * noise(u * 6, seed + 10) + .5 * noise(u * 19 + s * 5, seed + 11) - .30 * spur + .34 * (1 - 2.2 * Math.abs(s - .04)), .30, .46)
      * smoothstep(top / height, .12, .3) * (1 - smoothstep(s, .56, .76));
    return { x: u * half + (s > 0 ? half * .05 * (noise(u * 5, seed + 6) - .5) * s : 0), y, z, spur, point, wood };
  };
}

// Local axes: right as seen from the beach, up, towards the beach.
function frame([x, z]) {
  const far = Math.hypot(x - midX, z - midZ), f = [(midX - x) / far, (midZ - z) / far];
  return (p, y = p.y) => [x + f[1] * p.x + f[0] * p.z, y, z - f[0] * p.x + f[1] * p.z];
}

const ROWS = [-.5, -.16, 0, .12, .26, .40, .54, .68, .79, .85, .90, .95, 1.1];
const ROCK_ROWS = [-.6, 0, .25, .5, .72, .84, .92, 1.1];

function loft(target, spec, columns, rows) {
  const shape = landform(spec), place = frame(spec.at), start = target.position.length / 3, bare = spec.bare ?? 0;
  for (let j = 0; j < rows.length; j++) for (let i = 0; i <= columns; i++) {
    const u = -1 + 2 * i / columns, s = rows[j], p = shape(u, s);
    target.position.push(...place(p));
    const rock = Math.max(bare, smoothstep(s, .72, .85) * lerp(.15, 1, p.point), .4 * smoothstep(p.spur, .9, 1.2) * smoothstep(s, .1, .5));
    target.color.push(rock, .5 + .5 * p.wood * (1 - bare), spec.haze);
    const load = .5 * noise(u * 9 + s * 3, spec.seed + 7) + .5 * noise(u * 23 - s * 5, spec.seed + 8);
    target.uv.push(load, smoothstep(s, .80, .88) * (1 - p.point) * (1 - bare));
    if (i && j) { const n = start + j * (columns + 1) + i, m = n - columns - 1; target.index.push(n, m, n - 1, m, m - 1, n - 1); }
  }
}

function buildHeadlands({ quality }) {
  const target = { position: [], color: [], uv: [], index: [] }, fine = quality.tier === 'high' ? 1 : .6;
  for (const spec of HEADLANDS) loft(target, spec, Math.round((spec.wood ? 116 : 64) * fine), ROWS);
  ROCKS.forEach(([x, z, half, height], i) => loft(target, {
    at: [x, z], half, height, reach: half * .8, spurs: 3, seed: 100 + i, haze: .16, bare: 1,
    ridge: [[-1, .02], [-.6, .5 + .3 * cell(i, 1)], [-.1 + .4 * cell(i, 2), 1], [.62, .45], [1, .02]],
  }, 18, ROCK_ROWS));
  const geometry = new T.BufferGeometry();
  for (const [name, size] of [['position', 3], ['color', 3], ['uv', 2]]) geometry.setAttribute(name, new T.Float32BufferAttribute(target[name], size));
  geometry.setIndex(target.index); geometry.computeVertexNormals();
  // Light the slopes as if they were steeper: planes read from far away.
  const normal = geometry.attributes.normal;
  for (let i = 0; i < normal.count; i++) normal.setY(i, normal.getY(i) * .55);
  geometry.normalizeNormals();
  const group = new T.Group();
  group.name = 'headlands';
  group.add(new T.Mesh(geometry, washMaterial(landPaint, null, brushwork)), woodland(quality));
  for (const mesh of group.children) mesh.material.fog = false;
  return group;
}

// The woods are painted on the land. A few low domes break the skyline, where
// a painted edge would give the smooth ridge away.
function woodland({ detail }) {
  const rand = randomSource(77), dome = new T.SphereGeometry(1, 7, 3, 0, Math.PI * 2, 0, Math.PI * .5);
  dome.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(dome.attributes.position.count * 3).fill(1), 3));
  const near = HEADLANDS.filter(spec => spec.wood), length = near.reduce((sum, spec) => sum + spec.half, 0);
  const woods = new T.InstancedMesh(dome, washMaterial(canopyPaint, null, brushwork), Math.round(270 * (.5 + .5 * detail)));
  const seat = new T.Object3D(), tint = new T.Color();
  let n = 0;
  near.forEach((spec, k) => {
    const shape = landform(spec), place = frame(spec.at);
    const until = k === near.length - 1 ? woods.count : n + Math.round(woods.count * spec.half / length);
    for (let tries = 0; n < until && tries < 6000; tries++) {
      const u = -.94 + 1.88 * rand(), s = -.05 + .24 * rand() ** 1.6, p = shape(u, s);
      if (p.wood < .35 + .5 * rand()) continue;
      const size = (.42 + .60 * rand() ** 1.5) * (.55 + .45 * p.wood) * (.62 + .07 * spec.height);
      seat.position.set(...place(p, p.y - size * .22));
      seat.rotation.y = rand() * 6.283;
      seat.scale.set(size * (1.05 + .4 * rand()), size * (.75 + .45 * rand()), size * 1.1);
      seat.updateMatrix();
      woods.setMatrixAt(n, seat.matrix); woods.setColorAt(n++, tint.setRGB(rand(), .8, spec.haze));
    }
  });
  woods.count = n;
  return woods;
}

export async function buildHorizon(context) {
  return { object: [await buildSky(context), buildHeadlands(context)] };
}
