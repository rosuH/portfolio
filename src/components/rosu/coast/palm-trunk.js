// Everything on a coconut palm that is not leaf: the ringed trunk with its
// root boss, the fibre sheath under the crown, and bunches of nuts. One mesh
// per kind of tree, instanced where the kind repeats.
import * as T from 'three';
import { growing, growingShadow, swayingMesh } from './palm-wind.js';
import { shadeMesh } from './shadows.js';
import { washMaterial } from './pigment.js';
import { randomSource } from './world.js';

const trunkVertex = `
  attribute vec4 limb;   // leaf-scar count, lift (0 root, 1 crown), metres above the sand, kind
  attribute vec2 around; // unit vector round the trunk
  attribute vec4 seat;   // foot of the tree, phase
  attribute vec3 pose;   // cos and sin of the bearing, scale
  vec3 grown, grownNormal;
  #ifdef PAINTED
    varying vec4 vLimb;
    varying vec3 vAround;
  #endif
  vec3 turned(vec3 p) { return vec3(p.x * pose.x + p.z * pose.y, p.y, p.z * pose.x - p.x * pose.y); }
  void grow() {
    grown = seat.xyz + turned(position) * pose.z + trunkSway(limb.y, seat.w);
    #ifdef PAINTED
      grownNormal = turned(normal);
      vLimb = limb; vAround = vec3(around, seat.w);
    #endif
  }
`;

const trunkPaint = `
  vec3 eye = normalize(vViewPosition), sunward = directionalLights[0].direction;
  vec3 skyUp = normalize(mat3(viewMatrix) * vec3(0., 1., 0.));
  float sky = .5 + .5 * dot(normal, skyUp), kind = vLimb.w, height = vLimb.z;
  float wash = textureLod(pigmentMap, vec2(height * .11 + vAround.z, dot(vAround.xy, vec2(.11, .07))), 4.).r - .5;
  // Leaf shadows arrive soft; a narrow ramp gives them a wet painted edge, which
  // the brush lets wander up and down the trunk.
  float light = smoothstep(.08, .34, lightWash * 1.6 + .42 * wash);
  // Sand throws warm light back into the side turned from the sun.
  float bounce = smoothstep(.15, .95, -dot(normal, sunward)) * (1. - .55 * vLimb.y);
  float under = smoothstep(.80, 1., vLimb.y);

  vec3 painted;
  if (kind < .5) {
    vec3 shade = mix(vec3(.462, .432, .482), vec3(.600, .550, .565), clamp(sky + 1.6 * wash, 0., 1.));
    shade = mix(shade, vec3(.690, .570, .530), clamp(.75 * bounce + .9 * wash, 0., 1.));
    vec3 lit = mix(vec3(.775, .640, .530), vec3(.925, .805, .640), smoothstep(.20, .95, lightWash * 1.6 + .9 * wash));
    // Each fallen leaf left a scar. Some bite deep, others have almost healed,
    // and none quite closes the circle.
    float scar = vLimb.x, id = floor(scar + .5), gap = scar - id, soft = fwidth(scar);
    float own = fract(sin(id * 12.99 + vAround.z) * 437.58);
    float lap = textureLod(pigmentMap, vAround.xy * .10 + id * vec2(.37, .61), 4.).g;
    float depth = mix(.30, 1., own) * mix(.45, 1., smoothstep(.40, .56, lap)) * (1. - smoothstep(.25, .8, soft));
    float groove = smoothstep(-.10 - .14 * lap - soft, -.03, gap) * (1. - smoothstep(-.01, .01 + soft, gap));
    float lip = smoothstep(-.01, .01 + soft, gap) * (1. - smoothstep(.10, .30 + soft, gap));
    // Bands between scars differ a little, as if each were its own wash.
    float band = fract(sin(floor(scar) * 78.23 + vAround.z) * 91.7) - .5;
    painted = mix(shade, lit, light) - vec3(.050, .045, .030) * deposit(light, .30, .22);
    painted *= (1. + .110 * band * (1. - smoothstep(.3, .9, soft)));
    painted -= groove * depth * mix(vec3(.125, .125, .095), vec3(.255, .250, .190), light);
    painted += lip * depth * mix(vec3(.050, .045, .045), vec3(.060, .060, .055), light);
    // Upright checks in the bark, drawn only where the eye is close enough.
    float turn = dot(vAround.xy, vec2(.93, .57)) + .06 * vAround.x * vAround.y;
    float check = washAt(vec2(height * .40, turn + floor(scar) * .37)).g, span = fract(scar);
    painted -= .060 * smoothstep(.36, .46, span) * (1. - smoothstep(.62, .74, span)) * smoothstep(-.12, .20, wash) * smoothstep(.52, .74, check) * (1. - smoothstep(.002, .010, fwidth(height)));
    painted = mix(painted, painted * vec3(.74, .80, .88), under * .7);
    painted *= mix(vec3(.62, .60, .70), vec3(1.), smoothstep(.0, 1., (vColor.r - .7) / .3));
    // The foot takes up sand, so the trunk grows out of the beach.
    float dust = 1. - smoothstep(.04, .26, height + .35 * wash);
    painted = mix(painted, mix(vec3(.640, .560, .600), vec3(.955, .800, .610), light), .62 * dust);
  } else {
    vec3 local = vColor.rgb;
    float turn = .5 + .5 * dot(normal, sunward);
    painted = local * mix(vec3(.50, .60, .68), vec3(.92, .98, .94), clamp(.75 * sky + .35 * turn - .08, 0., 1.));
    painted = mix(painted, local * vec3(1.16, 1.10, .94), light);
    painted += .10 * bounce * vec3(.9, .7, .4);
    // One soft window of sky, one warm glint of sun.
    painted += vec3(.055, .070, .060) * smoothstep(.80, 1., dot(normal, normalize(skyUp + .7 * eye - .5 * sunward)));
    painted += vec3(.12, .10, .05) * smoothstep(.86, .97, dot(normal, normalize(sunward + eye))) * light;
    if (kind > 1.5) {
      // Woven fibre: two sets of strands crossing on the slant.
      float girdle = 1.2 * atan(vAround.y, vAround.x), over = washAt(vec2(height * 1.1 + girdle, height * 3.1 - girdle * 1.3)).g;
      float under_ = washAt(vec2(height * 1.1 - girdle, height * 3.1 + girdle * 1.3)).r;
      painted *= .86 + .26 * smoothstep(.35, .70, .5 * (over + under_));
    }
  }
`;

const TAU = Math.PI * 2;

// Collects shaped pieces into one indexed geometry with smooth normals.
function sculptor() {
  const position = [], limb = [], around = [], color = [], index = [];
  // Rings of points, each closing on itself. `ring(i)` returns a point maker.
  function rings(count, sides, ring, close = false) {
    const first = position.length / 3;
    for (let i = 0; i < count; i++) {
      const at = ring(i);
      for (let j = 0; j < sides; j++) {
        const a = TAU * j / sides, p = at(a, j);
        position.push(p.x, p.y, p.z); limb.push(...p.limb); around.push(Math.cos(a), Math.sin(a));
        color.push(p.color.r, p.color.g, p.color.b);
        const n = first + i * sides + j, k = j === sides - 1 ? n + 1 - sides : n + 1;
        if (i) index.push(n - sides, n, k - sides, k - sides, n, k);
      }
    }
    if (close) for (let j = 2; j < sides; j++) index.push(first + (count - 1) * sides, first + (count - 1) * sides + j, first + (count - 1) * sides + j - 1);
  }
  function geometry() {
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
    g.setAttribute('limb', new T.Float32BufferAttribute(limb, 4));
    g.setAttribute('around', new T.Float32BufferAttribute(around, 2));
    g.setAttribute('color', new T.Float32BufferAttribute(color, 3));
    g.setIndex(index); g.computeVertexNormals();
    return g;
  }
  return { rings, geometry };
}

const display = hex => new T.Color().setHex(parseInt(hex.slice(1), 16), T.LinearSRGBColorSpace);
const plain = display('#ffffff'), fibre = display('#a98a63'), stalk = display('#a9a860');

// How finely to model. `barks` counts rows per leaf scar, `every` skips scars;
// a level without roots or stalks leaves them out. The last one casts shadows:
// it stands a hair inside the bark, so the trunk never shades itself.
const DETAIL = {
  fine: { sides: 24, barks: 3, every: 1, roots: [9, 148], sheath: [10, 30], stalk: [8, 7], nut: [11, 18] },
  plain: { sides: 14, barks: 2, every: 1, roots: [6, 74], sheath: [6, 15], stalk: [4, 4], nut: [7, 10] },
  far: { sides: 8, barks: 1, every: 1, sheath: [4, 8], nut: [5, 6] },
  shade: { sides: 7, barks: 1, every: 8, inset: .014, sheath: [3, 7], nut: [4, 5] },
};

/**
 * A kind of palm: its trunk line and the one set of dimensions every level of
 * detail is built from, so scars, roots and nuts stay put as the level changes.
 */
export function palmKind({ seed, height, leanX, leanZ, bunches }) {
  const rand = randomSource(seed), many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  // The stem leaves the sand almost upright, leans out, then lifts to the light.
  const line = u => {
    const s = .10 * u + .90 * u * u * (2.2 - 1.2 * u), sway = .035 * Math.sin(TAU * u);
    return new T.Vector3(leanX * s + leanZ * sway, height * u, leanZ * s - leanX * sway);
  };
  const turned = rand() * 6.28, keel = rand() * 6.28;
  const girth = (h, a) => {
    const u = Math.max(0, h) / height;
    return .132 + .088 * (1 - u) ** 1.3 + .155 * Math.exp(-Math.max(-.02, h) * 4.4) + .004 * Math.cos(3 * a + keel);
  };
  const apart = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  // Leaf scars. A palm has good years and bad ones, so the spacing wanders and
  // two scars may nearly touch. None is level, and none circles the trunk: each
  // bites over an arc and heals at both ends, a third of them almost entirely.
  const scars = [];
  for (let h = .24, slow = .5, tiltX = 0, tiltZ = 0; h < height - .12;) {
    slow += (rand() - slow) * .45;
    const pace = .055 + .080 * Math.sin(Math.PI * h / height), pair = scars.length > 2 && rand() < .16;
    const step = pace * (pair ? .42 : .55 + .75 * slow + .45 * rand());
    // Neighbours lean alike, or the bands between them would cross.
    const most = .24 * step, lean = .05 * Math.sqrt(rand()), way = rand() * TAU;
    tiltX += T.MathUtils.clamp(lean * Math.cos(way) - tiltX, -most, most);
    tiltZ += T.MathUtils.clamp(lean * Math.sin(way) - tiltZ, -most, most);
    const healed = rand() < .34;
    scars.push({ h, step, tiltX, tiltZ, middle: rand() * TAU, half: Math.PI * (healed ? .10 + .16 * rand() : .40 + .38 * rand()) });
    h += step;
  }

  const roots = many(37, k => ({ a: (k + .7 * rand()) * TAU / 37, wide: .060 + .055 * rand(), from: .13 + .15 * rand() ** 1.5, thick: .014 + .020 * rand() }));
  const frays = many(30, rand);
  // Nuts hang on short stalks from the axils of the older leaves: three round
  // the stalk, then more tucked into the gaps below.
  const top = line(1), greens = ['#8fa552', '#7d9a4e', '#a3ad55', '#6f9150'].map(display), ochre = display('#cf9a45');
  const clusters = many(bunches, b => {
    const bearing = turned + b * TAU / bunches + (rand() - .5) * .5, out = new T.Vector3(Math.cos(bearing), 0, Math.sin(bearing));
    const reach = .36 + .08 * rand(), drop = .30 + .14 * rand();
    const path = t => top.clone().addScaledVector(out, .10 + reach * Math.sin(t * 1.5)).add(new T.Vector3(0, -.06 + .16 * t - (drop + .16) * t * t, 0));
    const end = path(1), size = .104 * (.93 + .12 * rand()), turn0 = rand() * 6.28;
    const nuts = many(5 + Math.floor(rand() * 2), n => {
      const tier = Math.floor(n / 3), a0 = turn0 + n * TAU / 3 + tier * TAU / 6, spread = size * (tier ? .95 : 1.20);
      return {
        a0, own: size * (.92 + .13 * rand()), turn: rand() * 6.28,
        c: end.clone().add(new T.Vector3(Math.cos(a0) * spread, -.05 - tier * size * 1.62 - .05 * rand(), Math.sin(a0) * spread)),
        skin: (b === 1 && n > 0 ? ochre : greens[Math.floor(rand() * greens.length)]).clone().multiplyScalar(.94 + .12 * rand()),
        tiltX: Math.cos(a0) * -.22 + (rand() - .5) * .16, tiltZ: Math.sin(a0) * -.22 + (rand() - .5) * .16,
      };
    });
    return { out, path, nuts };
  });

  function build(level) {
    const { sides, barks, every, roots: boss, sheath, stalk: stem, nut, inset = 0 } = DETAIL[level], { rings, geometry } = sculptor();
    // Rows sit just below a scar, on it and above it. Where the scar has healed
    // they close up, so the bark runs on and the paint finds nothing to draw.
    const rows = [{ h: -.30, scar: -1.6 }, { h: .12, scar: -.5 }];
    scars.forEach((mark, i) => {
      if (i % every) return;
      const { h, step } = mark;
      if (barks === 1) rows.push({ h, scar: i });
      else {
        rows.push({ h, scar: i - .26, mark, off: -Math.min(.024, .24 * step) });
        if (barks > 2) rows.push({ h, scar: i, mark, off: 0, swell: 1.024 });
        rows.push({ h, scar: i + .42, mark, off: .40 * step });
      }
    });
    rows.push({ h: height, scar: scars.length + .5 });
    rings(rows.length, sides, i => {
      const { h, scar, mark, off, swell = 1 } = rows[i], c = line(h / height);
      return a => {
        let r = girth(h, a) - inset, y = h;
        if (mark) {
          const open = 1 - T.MathUtils.smoothstep(apart(a, mark.middle), mark.half - .30, mark.half + .30);
          r *= 1 + (swell - 1) * open;
          y += mark.tiltX * Math.cos(a) + mark.tiltZ * Math.sin(a) + off * open;
        }
        return { x: c.x + r * Math.cos(a), y, z: c.z + r * Math.sin(a), limb: [scar, Math.max(0, h / height), y, 0], color: plain };
      };
    });

    // Short roots swell out of the boss and dive into the sand. Colour carries
    // the shade that gathers between them. (Trees are planted 5 cm deep.)
    if (boss) rings(...boss, i => {
      const h = .32 - .54 * (1 - i / (boss[0] - 1)) ** 1.2, c = line(Math.max(0, h) / height);
      return a => {
        let bulge = 0;
        for (const root of roots) {
          const d = apart(a, root.a) / root.wide;
          if (d < 1) bulge = Math.max(bulge, Math.sqrt(1 - d * d) * root.thick * T.MathUtils.smoothstep(root.from - h, 0, .10));
        }
        const r = girth(h, a) - .006 + .035 * T.MathUtils.smoothstep(.14 - h, 0, .20) + bulge;
        return { x: c.x + r * Math.cos(a), y: h, z: c.z + r * Math.sin(a), limb: [.42, 0, h, 0], color: plain.clone().multiplyScalar(.70 + .30 * Math.min(1, .25 + bulge / .016 + 6 * Math.max(0, h - .12))) };
      };
    });

    // Matted fibre binds the leaf bases to the head of the trunk and frays below.
    rings(...sheath, i => {
      const t = i / (sheath[0] - 1), j = a => Math.round(a / TAU * 30) % 30;
      return a => {
        const y = -.40 + .62 * t - (i ? 0 : .20 * frays[j(a)]), c = line(Math.min(1, 1 + y / height));
        const r = .154 + .056 * Math.sin(Math.PI * Math.min(1, t * 1.08)) ** 1.4 - .070 * t + (.006 * Math.sin(5 * a + t * 7) + .006 * frays[(j(a) + i) % 30]) * Math.min(1, i);
        return { x: c.x + r * Math.cos(a), y: height + y, z: c.z + r * Math.sin(a), limb: [0, 1, height + y, 2], color: fibre };
      };
    }, true);

    for (const { out, path, nuts } of clusters) {
      const side = new T.Vector3(-out.z, 0, out.x);
      if (stem) rings(...stem, i => {
        const t = i / (stem[0] - 1), c = path(t), run = path(t + .02).sub(path(t - .02)).normalize(), up = run.clone().cross(side), r = .026 - .012 * t;
        return a => {
          const p = c.clone().addScaledVector(side, r * Math.cos(a)).addScaledVector(up, r * Math.sin(a));
          return { x: p.x, y: p.y, z: p.z, limb: [0, 1, p.y, 1], color: stalk };
        };
      });
      for (const { c, a0, own, turn, skin, tiltX, tiltZ } of nuts) rings(...nut, i => {
        const t = Math.PI * (i + .02) / (nut[0] - .96), y = Math.cos(t), w = Math.sin(t);
        // Three soft keels, a flat calyx end and a blunt point below.
        return a => {
          const r = own * w * (1 + .045 * Math.cos(3 * a + turn)) * (1 + .07 * y), h = own * 1.18 * (y > 0 ? y * .92 : y * 1.04);
          const cap = T.MathUtils.smoothstep(y, .86, .97), inner = .5 + .5 * Math.cos(a - a0);
          return {
            x: c.x + r * Math.cos(a) + h * tiltX, y: c.y + h, z: c.z + r * Math.sin(a) + h * tiltZ,
            // Skin facing into the bunch sits in its own shade.
            limb: [0, 1, c.y + h, 1], color: skin.clone().lerp(stalk, cap * .8).multiplyScalar(.62 + .38 * T.MathUtils.smoothstep(inner + .35 * y, .05, .65)),
          };
        };
      });
    }
    return geometry();
  }
  return { top, height, build };
}

export function trunkMesh(kind, level, { paint }, most) {
  const mesh = swayingMesh(kind.build(level), paint, { seat: 4, pose: 3, veil: 1 }, most);
  mesh.receiveShadow = true;
  return mesh;
}

export function writeTrunk({ attributes: { seat, pose, veil: faint } }, at, tree, veil = 1) {
  seat.setXYZW(at, tree.x, tree.y, tree.z, tree.phase);
  pose.setXYZ(at, Math.cos(tree.bearing), Math.sin(tree.bearing), tree.scale);
  faint?.setX(at, veil);
}

export function trunkShade(kind, trees, { paint, shadow }, tile) {
  const geometry = kind.build('shade');
  for (const [name, size] of [['seat', 4], ['pose', 3]]) geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(trees.length * size), size));
  trees.forEach((tree, i) => writeTrunk(geometry, i, tree));
  geometry.instanceCount = trees.length;
  return shadeMesh(geometry, paint, shadow, tile);
}

export function trunkMaterials(pigment) {
  return {
    paint: growing(washMaterial(trunkPaint, pigment, 'varying vec4 vLimb;\nvarying vec3 vAround;\n'), 'trunk', trunkVertex),
    shadow: growingShadow('trunk', trunkVertex),
  };
}
