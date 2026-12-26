// Small plant templates, built once at the origin and instanced over the dune.
import * as T from 'three';

const TAU = Math.PI * 2, GOLDEN = 2.39996;

function instanced(attributes, index) {
  const geometry = new T.InstancedBufferGeometry();
  for (const [name, [size, data]] of Object.entries(attributes)) {
    geometry.setAttribute(name, new T.BufferAttribute(new Float32Array(data), size));
  }
  geometry.setIndex(index);
  return geometry;
}

// Collects brush-stroke blades. The shader gives them their width, so only the
// centre line, its direction and a half-width are stored here.
export function strokeSet() {
  const position = [], normal = [], root = [], flow = [], trait = [], sprig = [], index = [];
  let count = 0;
  function put(x, y, z, soft, foot, along, u, w, rank, tint, clump = 0) {
    position.push(x, y, z); normal.push(...soft); root.push(...foot); flow.push(...along); trait.push(u, w, rank, tint); sprig.push(clump);
    return count++;
  }
  // `profile(u)` is the relative width along the blade; a last value of zero
  // closes it in a point.
  // `bend(u)` says how far along its plant a point sits, for wind and colour.
  function ribbon(steps, at, width, profile, foot, rank, tint, bend = u => u, clump = 0) {
    let left = -1, right = -1;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, { p, along, soft } = at(u), w = width * profile(u);
      if (w <= 0) {
        const tip = put(...p, soft, foot, along, bend(u), 0, rank, tint, clump);
        index.push(left, right, tip);
        break;
      }
      const a = put(...p, soft, foot, along, bend(u), -w, rank, tint, clump), b = put(...p, soft, foot, along, bend(u), w, rank, tint, clump);
      if (i) index.push(left, right, a, right, b, a);
      left = a; right = b;
    }
  }
  // A blade of constant length that leaves the ground at `lean` radians from
  // upright and curls over by a further `arch` towards its tip.
  function blade({ foot = [0, 0], turn, length, lean, arch, twist = 0, width, steps, rank = 0, tint = 0, soften = .7, profile = taper, swept = 0, clump }) {
    const points = [];
    let x = 0, y = 0, z = 0;
    const fine = 4, ds = length / (steps * fine);
    for (let i = 0; i <= steps * fine; i++) {
      const u = i / (steps * fine), tilt = lean + arch * u ** 1.5, a = turn + twist * u * u;
      const s = Math.sin(tilt), along = [s * Math.cos(a) + swept * u, Math.cos(tilt), s * Math.sin(a)];
      const unit = 1 / Math.hypot(...along); for (let k = 0; k < 3; k++) along[k] *= unit;
      if (i % fine === 0) points.push({ p: [x, y, z], along, soft: [Math.cos(a) * soften * (.35 + .65 * u), 1, Math.sin(a) * soften * (.35 + .65 * u)] });
      x += along[0] * ds; y += along[1] * ds; z += along[2] * ds;
    }
    ribbon(steps, u => points[Math.round(u * steps)], width, profile, foot, rank, tint, undefined, clump);
    return points.at(-1);
  }
  // One link of a creeping stem, lying on the dune between two points.
  function link(from, to, along, width) {
    const [a, b, c, d] = [from, from, to, to].map((foot, i) => put(0, .015, 0, [0, 1, 0], foot, along, .5, i % 2 ? width : -width, 0, 3));
    index.push(a, b, c, b, d, c);
  }
  // The thread under a flower. It shares the flower's bend, hence the `flex`.
  function stalkTo(foot, height, width, flex) {
    ribbon(2, u => ({ p: [0, height * u, 0], along: [0, 1, 0], soft: [0, 1, 0] }), width, () => 1, foot, 0, .8, u => height * u * flex);
  }
  const geometry = () => instanced({ position: [3, position], normal: [3, normal], root: [2, root], flow: [3, flow], trait: [4, trait], sprig: [1, sprig] }, index);
  return { blade, ribbon, link, stalkTo, geometry };
}

const taper = u => u >= 1 ? 0 : (.72 + .28 * Math.min(1, u * 4)) * (1 - u ** 2.4);
const stalk = u => 1 - .35 * u;
// A marram head: a slim spindle, slightly notched where the spikelets sit.
const spike = u => u >= 1 ? 0 : .22 + .78 * Math.sin(Math.PI * Math.min(1, u * .80 + .12)) ** 1.2;

// One square of turf. Sprigs stand in staggered rows, only nudged from their
// places, so no hole is wider than a hand; each has a fan of blades over a short
// broad one that covers its foot. The blades are shuffled, so any leading share
// of them still covers the square evenly. A cut that keeps more than all of them
// gets extra low growth, for the ground right under a camera.
export function turfPatch(rand, size, side, broad, cuts) {
  const blades = [];
  for (let i = 0; i < side * side; i++) {
    const row = Math.floor(i / side), x = (i % side + .5 + (row % 2 ? .25 : -.25) + (rand() - .5) * .6) / side - .5, z = (row + .5 + (rand() - .5) * .6) / side - .5;
    const facing = rand() * TAU, tall = .7 + .6 * rand(), clump = (i * .618) % 1;
    for (let k = 0; k < 6; k++) {
      const low = k > 4, turn = facing + (k - 2) * .9 + (rand() - .5) * .7, off = low ? .01 : .010 + .030 * rand();
      blades.push({
        foot: [x * size + off * Math.cos(turn), z * size + off * Math.sin(turn)], turn,
        length: low ? .030 + .022 * rand() : (.066 + .072 * rand()) * tall, lean: low ? .65 + .4 * rand() : .10 + .38 * rand(), arch: .45 + .85 * rand(), twist: (rand() - .5) * .9,
        width: broad * (low ? .0062 : .0031 + .0021 * rand()), tint: rand() < .06 ? .55 : .10 * rand(), soften: .10, swept: .30, clump,
      });
    }
  }
  for (let i = blades.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [blades[i], blades[j]] = [blades[j], blades[i]];
  }
  return cuts.map(({ keep, steps }) => {
    const set = strokeSet(), n = Math.ceil(blades.length * Math.min(1, keep));
    for (let i = 0; i < n; i++) set.blade({ ...blades[i], steps, rank: i / blades.length });
    for (let i = n; i < blades.length * keep; i++) {
      const at = () => (rand() - .5) * size;
      set.blade({ foot: [at(), at()], turn: rand() * TAU, length: .045 + .050 * rand(), lean: .35 + .6 * rand(), arch: .5 + .7 * rand(), width: broad * (.0040 + .0025 * rand()), steps: 2, rank: i / blades.length, tint: .1 * rand(), soften: .10, swept: .30, clump: rand() });
    }
    return set.geometry();
  });
}

// A tussock: blades leave a tight crown, the inner ones upright and long, the
// outer ones arching over, with a skirt of short ones that closes the base.
// All stream towards +x. Any leading share of them keeps the whole outline.
export function tussock(rand, { blades, reach, height, arch, width, heads, dry, spread }, cuts) {
  const plan = [];
  for (let i = 0; i < blades; i++) {
    const ring = Math.sqrt(((i * 7) % blades + .5) / blades), turn = i * GOLDEN + (rand() - .5) * .5;
    const old = rand() < dry * ring, skirt = i > blades * .4 && i % 4 === 0;
    plan.push({
      foot: [Math.cos(turn) * ring * reach, Math.sin(turn) * ring * reach], turn: turn + (rand() - .5) * .7,
      length: height * (skirt ? .30 + .22 * rand() : (.62 + .46 * rand()) * (1.04 - .20 * ring)),
      lean: spread * (.10 + .90 * ring) * (skirt ? 1.5 : 1) + .06 * rand(),
      arch: arch * (.45 + .75 * rand()) * (.55 + .6 * ring) + (old ? .45 : 0), twist: (rand() - .5) * .9, swept: .24 + .16 * rand(),
      width: width * (.72 + .50 * rand()), rank: i / blades, tint: old ? .85 : .16 * rand(), soften: .95,
    });
  }
  const stems = Array.from({ length: heads }, (_, i) => ({
    turn: i * GOLDEN + rand(), length: height * (.86 + .20 * rand()), lean: .04 + .16 * rand(), arch: .06 + .14 * rand(), swept: .12,
    foot: [(rand() - .5) * reach, (rand() - .5) * reach], width: width * .52, tint: .55, soften: .5, rank: .22 + .2 * i, profile: stalk,
  }));
  return cuts.map(({ keep, steps }) => {
    const set = strokeSet();
    for (const blade of plan) if (blade.rank < keep) set.blade({ ...blade, steps });
    for (const stem of stems) {
      if (stem.rank >= keep) continue;
      const { p, along, soft } = set.blade({ ...stem, steps: Math.max(2, steps - 2) });
      const long = height * .24, droop = .16;
      set.ribbon(steps + 3, u => ({
        p: [p[0] + along[0] * long * u * (1 + droop * u), p[1] + along[1] * long * u * (1 - droop * u), p[2] + along[2] * long * u * (1 + droop * u)],
        along, soft,
      }), .0078 * height / .8, spike, stem.foot, stem.rank, 2, () => 1);
    }
    return set.geometry();
  });
}

// Collects small folded surfaces: leaves, petals and flower cups.
function surfaceSet() {
  const position = [], normal = [], tone = [], trait = [], index = [];
  let count = 0;
  const p = new T.Vector3(), n = new T.Vector3();
  function put(at, soft, colour, details, frame) {
    p.set(...at); n.set(...soft);
    if (frame) { p.applyMatrix4(frame); n.transformDirection(frame); }
    position.push(p.x, p.y, p.z); normal.push(n.x, n.y, n.z); tone.push(...colour); trait.push(...details);
    return count++;
  }
  const geometry = () => instanced({ position: [3, position], normal: [3, normal], tone: [3, tone], trait: [4, trait] }, index);
  return { put, index, geometry, normal };
}

// Half outline of a leaf from base to tip as [across, along]; the other half
// mirrors it. The blade folds up from its midrib and curls down at the tip.
function leafInto(set, outline, colour, frame, { fold = .22, curl = .22, open = 1, heart = .5 }) {
  const lift = (x, z) => fold * Math.abs(x) - curl * z * z;
  const put = (x, z, side) => set.put([side * x, lift(x, z), z], [-side * Math.min(.32, x), 1, .5 * z - .1], colour, [z, side * Math.max(x, 1e-3), open, 0], frame);
  for (const side of [-1, 1]) {
    const middle = put(0, heart, side), rim = outline.map(([x, z]) => put(x, z, side));
    for (let i = 1; i < outline.length; i++) set.index.push(middle, rim[i - 1], rim[i]);
  }
}

// Goat's-foot leaf of beach morning glory: round, with a notch at the tip.
export function creeperLeaf(fine) {
  const set = surfaceSet();
  const outline = fine ? [[0, .06], [.20, -.02], [.42, .10], [.54, .34], [.53, .62], [.40, .86], [.20, .96], [0, .84]]
    : [[0, .03], [.30, .00], [.54, .28], [.52, .66], [.27, .95], [0, .84]];
  leafInto(set, outline, [.455, .600, .395], null, { fold: .24, curl: .16 });
  return set.geometry();
}

// A funnel with five soft lobes, pink-violet with a deeper star and throat.
export function trumpet() {
  const set = surfaceSet(), n = 20;
  const rings = [[.045, 0, [.640, .400, .580]], [.13, .40, [.760, .500, .700]], [.33, .62, [.870, .660, .810]], [.52, .66, [.945, .800, .890]]];
  rings.forEach(([radius, y, colour], j) => {
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU, lobe = j < 2 ? 1 : 1 + (j - 1) * .055 * Math.cos(a * 5), star = j === 2 ? .10 * Math.max(0, Math.cos(a * 5)) : 0;
      const r = radius * lobe;
      set.put([r * Math.cos(a), y - (j === 3 ? .05 * (1 - Math.cos(a * 5)) : 0), r * Math.sin(a)], [-.45 * Math.cos(a), 1, -.45 * Math.sin(a)],
        [colour[0] - star, colour[1] - star * 1.5, colour[2] - star * .6], [j / 3, 1, 1, 1]);
      if (!j) continue;
      const k = (i + 1) % n, b = j * n;
      set.index.push(b - n + i, b + i, b - n + k, b - n + k, b + i, b + k);
    }
  });
  return set.geometry();
}

// Five round petals about a small raised eye.
export function starflower(petal, eye) {
  const set = surfaceSet();
  const heart = petal.map((c, i) => c * .55 + eye[i] * .45);
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * TAU, at = (r, spread, y) => [r * Math.cos(a + spread), y, r * Math.sin(a + spread)];
    const soft = [.25 * Math.cos(a), 1, .25 * Math.sin(a)], d = [1, 1, 1, 1];
    const [c, l, r, m, o] = [
      set.put([0, 0, 0], [0, 1, 0], heart, d), set.put(at(.72, -.50, .16), soft, petal, d), set.put(at(.72, .50, .16), soft, petal, d),
      set.put(at(1, -.24, .14), soft, petal, d), set.put(at(1, .24, .14), soft, petal, d)];
    set.index.push(c, l, m, c, m, o, c, o, r);
  }
  const top = set.put([0, .13, 0], [0, 1, 0], eye, [1, 1, 1, 1]);
  const ring = Array.from({ length: 6 }, (_, i) => set.put([.24 * Math.cos(i / 6 * TAU), .05, .24 * Math.sin(i / 6 * TAU)], [Math.cos(i / 6 * TAU), .6, Math.sin(i / 6 * TAU)], eye.map(c => c * .88), [1, 1, 1, 1]));
  ring.forEach((v, i) => set.index.push(top, v, ring[(i + 1) % 6]));
  return set.geometry();
}

// A low shrub: a few lobes of unequal size carry twigs with leaves turned
// outward. The body behind them is one dark wash; the paint dabs leaves on it.
// From afar whole twigs become single soft shapes.
export function shrub(rand, twigs, leaf, fine) {
  const set = surfaceSet(), frame = new T.Matrix4(), scale = new T.Matrix4();
  const up = new T.Vector3(), ahead = new T.Vector3(), side = new T.Vector3(), axis = new T.Vector3(), n = new T.Vector3();
  const greens = [[.500, .585, .415], [.455, .555, .420], [.540, .605, .420], [.430, .540, .430]];
  const lobes = [[0, 0, .25, .41], [.42, .12, .17, .31], [-.31, .29, .15, .28], [-.13, -.40, .11, .25], [.55, -.27, .07, .19]]
    .map(([x, z, h, s]) => ({ x: x + .1 * (rand() - .5), z: z + .1 * (rand() - .5), h, s: s * (.9 + .2 * rand()) }));
  const outline = [[0, 0], [.08, .20], [.18, .44], [.255, .66], [.245, .84], [.14, .97], [0, 1]], mass = lobes.reduce((sum, { s }) => sum + s * s, 0);
  // Lean every normal towards its lobe, so the bush shades as a mass.
  const lean = first => {
    for (let j = first; j < set.normal.length; j += 3) {
      n.set(set.normal[j], set.normal[j + 1], set.normal[j + 2]).multiplyScalar(.45).addScaledVector(axis, .9).normalize();
      set.normal[j] = n.x; set.normal[j + 1] = n.y; set.normal[j + 2] = n.z;
    }
  };
  for (const lobe of lobes) for (let i = 0, count = Math.round(twigs * lobe.s ** 2 / mass); i < count; i++) {
    const a = i * GOLDEN * 1.7 + rand() * .9, rise = .02 + .98 * ((i * .618 + .3) % 1), r = Math.sqrt(1 - rise * rise);
    axis.set(r * Math.cos(a), rise, r * Math.sin(a));
    const reach = lobe.s * (.86 + .24 * rand()), seat = [lobe.x + axis.x * reach, Math.max(.03, lobe.h - .05 + axis.y * reach * .78), lobe.z + axis.z * reach];
    // Twigs buried in a neighbouring lobe would only cost triangles.
    if (lobes.some(o => o !== lobe && Math.hypot(seat[0] - o.x, (seat[1] - o.h) / .78, seat[2] - o.z) < o.s * .9)) continue;
    const open = Math.min(1, .34 + .95 * seat[1]) * (.86 + .14 * rand()), colour = greens[Math.floor(rand() * greens.length)], size = leaf * (.62 + .72 * rand());
    up.copy(axis); up.y += .22; up.normalize();
    const first = set.normal.length;
    if (!fine) {
      // A tuft of leaves seen as one ragged star.
      side.set(-up.z, 0, up.x).normalize(); ahead.crossVectors(side, up);
      const at = (t, q, y) => seat.map((v, k) => v + q * (Math.cos(t) * side.getComponent(k) + Math.sin(t) * ahead.getComponent(k)) + y * up.getComponent(k));
      const heart = set.put(at(0, 0, .20 * size), axis.toArray(), colour, [.5, .3, open, 0]), ring = [], points = 6;
      for (let k = 0; k < points * 2; k++) {
        const t = (k + .5 * rand()) / points * Math.PI, tip = k % 2;
        ring.push(set.put(at(t, size * (tip ? .78 + .34 * rand() : .66), tip ? 0 : .06 * size), axis.toArray(), tip ? colour.map(v => v + .05) : colour, [1, .3, open * (tip ? 1 : .82), 0]));
      }
      ring.forEach((v, k) => set.index.push(heart, v, ring[(k + 1) % ring.length]));
      lean(first);
      continue;
    }
    for (let k = 0; k < 7; k++) {
      if (rand() < .33) continue;
      const b = k * GOLDEN + a, young = k > 4, pitch = young ? .95 : .10 + .50 * rand(), long = size * (young ? .6 : 1) * (.72 + .5 * rand());
      ahead.set(Math.cos(b), .1, Math.sin(b)); ahead.addScaledVector(up, -ahead.dot(up)).normalize();
      ahead.multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch)).normalize();
      side.crossVectors(up, ahead).normalize(); n.crossVectors(ahead, side);
      frame.makeBasis(side, n, ahead).setPosition(...seat).multiply(scale.makeScale(long, long, long));
      leafInto(set, outline, young ? colour.map((c, j) => c + [.075, .060, .01][j]) : colour, frame, { fold: .26, curl: .30, open, heart: .62 });
    }
    lean(first);
  }
  const core = new T.IcosahedronGeometry(1, fine ? 2 : 1), v = core.attributes.position;
  for (const { x, z, h, s } of lobes) for (let i = 0; i < v.count; i++) {
    const [px, py, pz] = [v.getX(i), v.getY(i), v.getZ(i)], bump = s * ((fine ? .90 : .80) + .07 * Math.sin(px * 9 + pz * 7 + x * 40));
    set.index.push(set.put([x + px * bump, Math.max(-.05, h - .05 + py * bump * .76), z + pz * bump], [px, py + .3, pz], [.47, .56, .43], [Math.atan2(pz, px) * s * 5, py * s * 5, .62 + .25 * py, -1]));
  }
  return set.geometry();
}
