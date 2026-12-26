// The dune meadow, in layers: short turf that frays into the sand, marram in a
// few large drifts, morning glory creeping seaward, a few shrubs and tiny flowers.
import * as T from 'three';
import { FIELD, castBy, glaze, inland, leaves, strokes } from './meadow-paint.js';
import { focus, lens } from './wind.js';
import { creeperLeaf, shrub, starflower, strokeSet, trumpet, turfPatch, tussock } from './meadow-sprigs.js';
import { shadeMesh } from './shadows.js';
import { HOME, SUN, TOWEL, coastDistance, landY, randomSource, shoreline } from './world.js';

const TAU = Math.PI * 2;
const LENS = new T.Vector3(...HOME.position), GAZE = new T.Vector3(...HOME.target).sub(LENS).normalize();
const PATCH = 1.25;

const offTowel = (x, z) => {
  const c = Math.cos(TOWEL.turn), s = Math.sin(TOWEL.turn), dx = x - TOWEL.x, dz = z - TOWEL.z;
  return Math.max(Math.abs(c * dx - s * dz) - TOWEL.halfX, Math.abs(s * dx + c * dz) - TOWEL.halfZ);
};

// Would something `tall` metres high here come between home and the towel?
const cloth = [-1, 0, 1].flatMap(i => [-1, 0, 1].map(j => {
  const c = Math.cos(TOWEL.turn), s = Math.sin(TOWEL.turn), u = i * TOWEL.halfX, v = j * TOWEL.halfZ;
  const x = TOWEL.x + c * u + s * v, z = TOWEL.z - s * u + c * v;
  return new T.Vector3(x, landY(x, z), z);
}));
function hidesTowel(x, z, tall, wide) {
  const top = landY(x, z) + tall;
  return cloth.some(p => {
    const dx = p.x - LENS.x, dz = p.z - LENS.z, long = Math.hypot(dx, dz);
    const t = ((x - LENS.x) * dx + (z - LENS.z) * dz) / long ** 2;
    const aside = Math.abs((x - LENS.x) * dz - (z - LENS.z) * dx) / long;
    return t > 0 && t < 1 && aside < wide + .35 && LENS.y + (p.y - LENS.y) * t < top + .12;
  });
}

// Horizontal place in the home frame, -1 to 1 at 16:10. Page copy covers the left.
const right = new T.Vector3().crossVectors(GAZE, new T.Vector3(0, 1, 0)).normalize(), probe = new T.Vector3();
function homeX(x, z) {
  probe.set(x, landY(x, z), z).sub(LENS);
  const deep = probe.dot(GAZE);
  return deep < .5 ? NaN : probe.dot(right) / (deep * Math.tan(T.MathUtils.degToRad(HOME.fov / 2)) * 1.6);
}
const underCopy = (x, z) => homeX(x, z) > -1.3 && homeX(x, z) < .0;

// Where the grass begins at this x, walking in from the near or the far shore.
function grassLine(x, far = false) {
  let z = shoreline(x) + (far ? 38 * Math.sqrt(1 - (x / 55) ** 2) : 0);
  for (let k = 0; k < 90 && inland(x, z) < 0; k++) z += far ? -.2 : .2;
  return z;
}

// What the tall grass does to the ground around it, as a map over the dune.
// r: shade it lays on turf and sand, g: how rank the turf grows about its foot.
class Thicket {
  constructor() {
    this.w = 704; this.h = 324;
    this.data = new Uint8Array(this.w * this.h * 2);
  }
  // A soft oval, `long` by `wide` metres, `turn` radians from +x towards +z.
  dab(channel, x, z, long, wide, turn, strength) {
    const { w, h, data } = this, [left, near, across, deep] = FIELD, reach = Math.max(long, wide), c = Math.cos(turn), s = Math.sin(turn);
    const column = v => T.MathUtils.clamp(Math.round((v - left) / across * w), 0, w), row = v => T.MathUtils.clamp(Math.round((v - near) / deep * h), 0, h);
    for (let j = row(z - reach), last = row(z + reach); j < last; j++) for (let i = column(x - reach), end = column(x + reach); i < end; i++) {
      const dx = left + (i + .5) / w * across - x, dz = near + (j + .5) / h * deep - z;
      const u = (dx * c + dz * s) / long, v = (dz * c - dx * s) / wide, r = u * u + v * v;
      if (r >= 1) continue;
      const at = (j * w + i) * 2 + channel, a = strength * (1 - r) * (1 - r);
      data[at] += (255 - data[at]) * a;
    }
  }
  texture() {
    const map = new T.DataTexture(this.data, this.w, this.h, T.RGFormat);
    map.minFilter = map.magFilter = T.LinearFilter; map.unpackAlignment = 1; map.needsUpdate = true;
    return map;
  }
}

// Shadows run this way over the ground, and this far for each metre of height.
const LEE = Math.atan2(-SUN.z, -SUN.x), RAKE = Math.hypot(SUN.x, SUN.z) / SUN.y;

// Decide where everything tall stands before anything is built: the ground is
// painted from the same plan. Both quality tiers grow the same dune.
const plans = new WeakMap();
export function planting(context) {
  if (plans.has(context)) return plans.get(context);
  const { quality, boxes } = context, spot = new T.Vector3();
  // Does the fine shadow box hold a tall plant that stands here?
  const sharp = (x, z) => boxes[0].reaches(spot.set(x, landY(x, z) + .4, z), .5);
  const rand = randomSource(911), between = (a, b) => a + (b - a) * rand(), thicket = new Thicket(), casts = quality.tier === 'high';
  const tall = [], swept = [], fine = [], bushes = [];
  const free = (x, z, height, wide) => offTowel(x, z) > .5 + wide && !hidesTowel(x, z, height, wide);
  const along = (x, z) => Math.atan2(landY(x + .5, z) - landY(x - .5, z), landY(x, z - .5) - landY(x, z + .5));
  // Shade is raked away from the sun. Where the plant casts a real shadow too,
  // the wash only settles it.
  function shade(x, z, height, wide, strength) {
    const long = height * RAKE * .42, dx = Math.cos(LEE) * long * .8, dz = Math.sin(LEE) * long * .8;
    thicket.dab(0, x + dx, z + dz, long + wide, wide, LEE, casts && sharp(x, z) ? strength * .65 : strength);
  }
  function tuft(x, z, size) {
    if (!free(x, z, size * .4, .15)) return;
    fine.push(x, z, size, .85 + between(-.4, .4));
    thicket.dab(1, x, z, .42 * size, .42 * size, 0, .45);
    shade(x, z, .30 * size, .27, .25);
  }
  // Marram spreads by runners, so it gathers in long drifts along the crests:
  // crowns overlap in the middle, then lower plants, then rank turf around.
  function drift(x, z, long, wide, n) {
    const turn = along(x, z), c = Math.cos(turn), s = Math.sin(turn), placed = [];
    for (let i = 0; i < n * 3 && placed.length < n; i++) {
      const a = rand() * TAU, r = rand() ** .7, u = r * Math.cos(a) * long, v = r * Math.sin(a) * wide, px = x + u * c - v * s, pz = z + u * s + v * c;
      const size = (1.16 - .62 * r) * between(.84, 1.12), kind = r < .55 && rand() < .7 ? tall : swept;
      if (inland(px, pz) < .1 || !free(px, pz, size * .92, .35) || placed.some(([qx, qz]) => Math.hypot(px - qx, pz - qz) < .21)) continue;
      placed.push([px, pz]);
      kind.push(px, pz, size, .85 + between(-.4, .4));
      shade(px, pz, .80 * size, .34, .46);
    }
    if (!placed.length) return;
    thicket.dab(1, x, z, long * 1.5 + .4, wide * 1.6 + .4, turn, .85);
    // Half-grown plants close the gaps between the crowns, a few stand around.
    for (let i = 0; i < n * 1.4; i++) {
      const inner = i % 5 < 3, a = rand() * TAU, r = inner ? .95 * Math.sqrt(rand()) : .85 + .5 * rand(), u = r * Math.cos(a) * (long + .2), v = r * Math.sin(a) * (wide + .2), px = x + u * c - v * s, pz = z + u * s + v * c;
      if (inland(px, pz) > -.6) tuft(px, pz, inner ? between(1.2, 1.75) : between(.7, 1.3));
    }
  }
  // Composed for the home view: the crest behind the towel, a mass by the far
  // palm, and a group that closes the lower right corner.
  for (const [x, z, long, wide, n] of [[8.0, 9.5, 1.5, .65, 17], [11.6, 8.9, 1.9, .75, 22], [9.4, 12.0, 1.0, .5, 8], [2.7, 12.9, 1.1, .6, 11], [4.7, 11.5, .6, .4, 4], [.9, 14.6, .9, .5, 9], [15.2, 11.9, 2.1, .9, 20]]) drift(x, z, long, wide, n);
  // Three loose groups of half-grown grass break the lawn in the foreground.
  for (const [x, z, n] of [[-1.9, 11.7, 7], [-.4, 11.0, 4], [-3.0, 12.5, 5]]) {
    thicket.dab(1, x, z, 1.1, .6, along(x, z), .6);
    for (let i = 0; i < n; i++) tuft(x + between(-.4, .4) * (.4 + i / n), z + between(-.25, .25) * (.4 + i / n), i < 2 ? between(1.2, 1.5) : between(.55, 1.05));
  }
  const roomy = (x, z) => Math.hypot((x - 7) / 11, (z - 11) / 5) > 1 && !underCopy(x, z);
  // One long drift in three along the lip of the dune, small ones between.
  for (const far of [false, true]) for (let x = -45, k = 0; x < 45; x += between(4, 8), k++) {
    const z = grassLine(x, far) + (far ? -1 : 1) * between(.6, 3.2), big = k % 3 === 0;
    if (inland(x, z) > .3 && roomy(x, z)) drift(x, z, between(1.5, 2.7) * (big ? 1 : .45), between(.6, 1) * (big ? 1 : .6), Math.round(big ? between(17, 26) : between(4, 8)));
  }
  // The rest keeps to the crests inland and leaves the hollows open.
  for (let i = 0; i < 90; i++) {
    const x = between(-43, 43), z = between(9, 33), big = i % 4 === 0;
    if (Math.sin(x * .23 - z * .4) < .45 || inland(x, z) < 3 || !roomy(x, z)) continue;
    drift(x, z, between(1.4, 2.6) * (big ? 1 : .5), between(.6, 1.1) * (big ? 1 : .6), Math.round(big ? between(16, 26) : between(4, 9)));
  }
  // Small tufts stray onto the sand in twos and threes, each on its own stain.
  for (let x = -44; x < 44; x += between(.6, 2.1)) {
    const z = grassLine(x) - between(-.5, 1.7);
    if (coastDistance(x, z) < 3.3) continue;
    for (let k = 0, n = 1 + Math.floor(rand() * 3); k < n; k++) tuft(x + between(-.35, .35), z + between(-.3, .3), between(.40, .85));
  }
  // Patches of longer turf, too low for marram, tie the drifts together.
  for (let i = 0; i < 130; i++) {
    const x = between(-46, 46), z = between(3, 40), size = between(.6, 2.0);
    if (inland(x, z) > .5) thicket.dab(1, x, z, size, size * between(.35, .6), along(x, z), between(.25, .5));
  }
  for (const [x, z, size] of [[14.6, 9.2, 1.0], [15.9, 10.1, .8], [20.5, 7.4, 1.15], [9.5, 17.5, .95], [10.7, 18.2, .7], [-13, 19, 1.05], [-14.3, 19.8, .8], [2, 27, 1.1], [27, 9, 1.1], [-24, 17, 1.1], [-3.5, 25.5, .85]]) {
    bushes.push(x, z, size, rand() * TAU);
    shade(x, z, .5 * size, .72 * size, .9);
    thicket.dab(1, x, z, 1.5 * size, 1.3 * size, 0, .6);
  }
  const plan = { tall, swept, fine, bushes, sharp, thicket: { value: thicket.texture() } };
  plans.set(context, plan);
  return plan;
}

// Plants of one kind. `tiers` go from near to far: { mesh, until } draws every
// seat closer than `until` metres that an earlier tier has not taken.
class Stand {
  constructor(seats, reach, tiers, poise = null) {
    this.seats = seats; this.reach = reach; this.tiers = tiers;
    this.count = seats.length / 4;
    this.centres = new Float32Array(this.count * 3);
    for (let i = 0; i < this.count; i++) {
      const x = seats[i * 4], z = seats[i * 4 + 1];
      this.centres.set([x, landY(x, z) + .2, z], i * 3);
    }
    const lists = poise ? { seat: seats, poise } : { seat: seats };
    for (const tier of tiers) {
      tier.mesh.frustumCulled = false;
      // `within` squared, measured from the eye to the middle of a plant.
      tier.within = (tier.until + reach) ** 2;
      tier.lists = Object.entries(lists).map(([name, from]) => {
        const to = new T.InstancedBufferAttribute(new Float32Array(this.count * 4), 4).setUsage(T.DynamicDrawUsage);
        tier.mesh.geometry.setAttribute(name, to);
        return { from, to };
      });
    }
  }
  // Runs over every plant whenever the view moves, so it allocates nothing.
  gather(eye, planes) {
    const { centres, reach, tiers } = this;
    for (let k = 0; k < tiers.length; k++) tiers[k].taken = 0;
    for (let i = 0; i < this.count; i++) {
      const x = centres[i * 3], y = centres[i * 3 + 1], z = centres[i * 3 + 2];
      const range = (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2;
      let k = 0;
      while (k < tiers.length && range >= tiers[k].within) k++;
      if (k === tiers.length) continue;
      let seen = true;
      for (let j = 0; j < 4 && seen; j++) seen = planes[j].normal.x * x + planes[j].normal.y * y + planes[j].normal.z * z + planes[j].constant > -reach;
      if (!seen) continue;
      const tier = tiers[k], at = tier.taken++ * 4;
      for (let l = 0; l < tier.lists.length; l++) {
        const { from, to } = tier.lists[l];
        for (let j = 0; j < 4; j++) to.array[at + j] = from[i * 4 + j];
      }
    }
    for (let k = 0; k < tiers.length; k++) {
      const { mesh, taken, lists } = tiers[k];
      mesh.visible = taken > 0;
      mesh.geometry.instanceCount = taken;
      if (taken) for (let l = 0; l < lists.length; l++) {
        const { to } = lists[l];
        to.clearUpdateRanges(); to.addUpdateRange(0, taken * 4); to.needsUpdate = true;
      }
    }
  }
}

// Three calls `update(camera)` on an LOD while it collects what to draw, for
// every view and before the shadow pass: the right moment to pick plants.
class Meadow extends T.LOD {
  constructor(renderer, stands, shadows) {
    super();
    this.stands = stands;
    this.renderer = renderer;
    this.name = 'meadow';
    for (const mesh of [...shadows, ...stands.flatMap(({ tiers }) => tiers.map(tier => tier.mesh))]) this.add(mesh);
    this.view = new T.Matrix4(); this.last = new T.Matrix4().set(...Array(16).fill(0));
    this.frustum = new T.Frustum();
  }
  update(camera) {
    focus(this.renderer, camera);
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.view.equals(this.last)) return;
    this.last.copy(this.view);
    this.frustum.setFromProjectionMatrix(this.view);
    for (const stand of this.stands) stand.gather(lens.eye.value, this.frustum.planes);
  }
}

// Values of the plants that stand where `inside(x, z)` holds, `size` to a plant.
const pick = (seats, size, inside, from = seats) => from.filter((_, i) => { const k = Math.floor(i / size) * size; return inside(seats[k], seats[k + 1]); });

// Plants that only cast, into one box.
const unseen = new T.MeshBasicMaterial({ side: T.DoubleSide });
function shadowOnly(geometry, cast, tile, seats, poise = null) {
  geometry.setAttribute('seat', new T.InstancedBufferAttribute(new Float32Array(seats), 4));
  if (poise) geometry.setAttribute('poise', new T.InstancedBufferAttribute(new Float32Array(poise), 4));
  geometry.instanceCount = seats.length / 4;
  return shadeMesh(geometry, unseen, cast, tile);
}

export function buildMeadow(context) {
  const { renderer, quality, boxes } = context;
  const { tall, swept, fine, bushes, sharp, thicket } = planting(context), uniforms = { ...context.uniforms, thicket };
  const rand = randomSource(1213), high = quality.tier === 'high';
  const between = (a, b) => a + (b - a) * rand();
  const plant = (geometry, material) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.receiveShadow = true;
    return mesh;
  };

  // --- Turf -----------------------------------------------------------------
  // Turf is full up to `full` metres, then thins out by the power `fall`. Where
  // it draws together, up to `crowd` times its share is left standing.
  const full = high ? 4.6 : 5.0, fall = 1.7, crowd = 1.3, under = .5, keepAt = range => Math.min(1, crowd * (full / range) ** fall);
  const turfPaint = strokes(uniforms, { TURF: '', STIFF: '.8', LEAST: '.62', TURF_FULL: full.toFixed(2), TURF_FALL: fall.toFixed(2), CROWD: crowd.toFixed(2), UNDER: under.toFixed(2) });
  const reaches = [2.2, 5.6, 9.5, 18, 42], steps = high ? [6, 5, 3, 1, 1] : [5, 4, 2, 1, 1];
  const cuts = steps.map((steps, i) => ({ keep: i ? keepAt(reaches[i - 1]) : 1 + under, steps }));
  const squares = [];
  for (let x = -50; x < 50; x += PATCH) for (let z = 0; z < 44; z += PATCH) {
    if (inland(x, z) < -4 || coastDistance(x, z) < 2.6) continue;
    squares.push(x, z, 1, Math.floor(rand() * 4) * Math.PI / 2);
  }
  const turf = new Stand(new Float32Array(squares), PATCH * .75,
    turfPatch(randomSource(41), PATCH, high ? 10 : 8, high ? 1 : 1.35, cuts).map((geometry, i) => ({ mesh: plant(geometry, turfPaint), until: reaches[i] })));

  // --- Tussocks -------------------------------------------------------------
  // Closer than `near` a tussock shows all its blades. The shader thins them
  // out before the next, plainer mesh takes over.
  const near = 10, far = high ? 24 : 15, share = high ? .42 : .36, few = .20;
  const marramPaint = strokes(uniforms, { NEAR: near.toFixed(1), FAR: far.toFixed(1), MID_KEEP: share.toFixed(2), FAR_KEEP: few.toFixed(2) });
  const trim = n => high ? n : Math.round(n * .7);
  const stand = (seats, reach, seed, shape, steps) => new Stand(new Float32Array(seats), reach,
    tussock(randomSource(seed), shape, [1, share, few].map((keep, i) => ({ keep, steps: steps[i] }))).map((geometry, i) => ({ mesh: plant(geometry, marramPaint), until: [near, far, 75][i] })));
  const forms = [
    [tall, { blades: trim(44), reach: .085, height: .84, arch: 1.05, width: .0070, heads: 3, dry: .18, spread: .55 }],
    [swept, { blades: trim(38), reach: .095, height: .72, arch: 1.55, width: .0074, heads: 1, dry: .24, spread: .80 }],
  ];
  const tussocks = forms.map(([seats, shape], i) => stand(seats, 1.3, 5 + 12 * i, shape, high ? [7, 4, 2] : [5, 3, 2]));
  tussocks.push(stand(fine, .9, 29, { blades: trim(24), reach: .055, height: .34, arch: .95, width: .0050, heads: 0, dry: .16, spread: .70 }, high ? [5, 3, 1] : [4, 2, 1]));
  // Shadows come from plainer stand-ins, chosen by place and never by distance,
  // so a shadow does not change while the camera moves.
  const shadows = !high ? [] : forms.map(([seats, shape], i) => {
    const [geometry] = tussock(randomSource(7 + i), { ...shape, blades: 15, width: .020, heads: 0 }, [{ keep: 1, steps: 3 }]);
    return shadowOnly(geometry, castBy('strokes', uniforms), boxes[0], pick(seats, 4, sharp));
  });

  // --- Morning glory ----------------------------------------------------------
  const leafSeats = [], leafPoise = [], cups = [], cupPoise = [], stars = [], starPoise = [];
  const stems = strokeSet();

  // Straight down the dune to the water.
  const seaward = (x, z) => Math.atan2(coastDistance(x, z - .3) - coastDistance(x, z + .3), coastDistance(x - .3, z) - coastDistance(x + .3, z));

  // A runner wanders seaward, now and then sending out a side shoot. Leaves
  // stand in loose pairs, full-grown near the grass and small at the tip.
  const runners = [];
  function creep(x, z, heading, nodes, branching = true) {
    const path = [], vigour = between(.82, 1.12);
    let turn = 0;
    for (let i = 0; i < nodes; i++) {
      turn = turn * .72 + between(-.24, .24) + .05 * Math.sin(seaward(x, z) - heading); heading += turn;
      const step = between(.12, .21);
      x += Math.cos(heading) * step; z += Math.sin(heading) * step;
      if (coastDistance(x, z) < 2.7 || offTowel(x, z) < .5 || (underCopy(x, z) && homeX(x, z) < -.08)) break;
      path.push([x, z, heading]);
    }
    path.forEach(([px, pz, h], i) => {
      const left = path.length - i, young = Math.min(1, .30 + left * .09), size = .150 * vigour * young * between(.70, 1.12);
      for (const side of [-1, 1]) {
        if (left > 2 && rand() < .16) continue;
        const aim = h + side * between(.6, 1.35), off = size * between(.15, .6);
        leafSeats.push(px + Math.cos(aim) * off, pz + Math.sin(aim) * off, size * between(.86, 1.1), Math.PI / 2 - aim);
        leafPoise.push(.018 + .050 * rand() * young, between(-.22, .38), between(-.22, .30), between(-.09, .11));
      }
      if (left > 4 && i > 1 && rand() < .055) {
        cups.push(px + between(-.05, .05), pz + between(-.05, .05), between(.105, .14), rand() * TAU);
        cupPoise.push(.055, between(-.15, .55), between(.05, .65), between(-.05, .05));
      }
      if (branching && left > 5 && i > 1 && rand() < .13) {
        creep(px, pz, h + (rand() < .5 ? -1 : 1) * between(.5, 1.0), Math.round(left * between(.35, .7)), false);
      }
    });
    if (path.length > 1) runners.push(path);
  }
  function bed(x, n, wide = 1.1) {
    for (let i = 0; i < n; i++) {
      const sx = x + between(-wide, wide), sz = grassLine(sx) + between(0, .5);
      creep(sx, sz, seaward(sx, sz) + between(-.6, .6), Math.round(between(8, 26)));
    }
  }
  for (const [x, n, wide] of [[.5, 3, .5], [7.4, 4], [9.6, 3], [13.6, 5], [18.5, 4], [-10.5, 3], [-17, 4]]) bed(x, n, wide);

  for (const path of runners) for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1], [bx, bz, h] = path[i], along = [Math.cos(h), 0, Math.sin(h)];
    stems.link([ax, az], [bx, bz], along, .0052 * Math.min(1, .5 + (path.length - i) * .08));
  }

  // --- Flowers ----------------------------------------------------------------
  for (let i = 0; i < 22; i++) {
    const x = between(-20, 26), z = between(5, 26);
    if (inland(x, z) < .6 || underCopy(x, z)) continue;
    for (let k = 0; k < 7; k++) {
      const px = x + between(-.7, .7), pz = z + between(-.5, .5), lift = between(.07, .14);
      if (hidesTowel(px, pz, lift, .05) || offTowel(px, pz) < .5) continue;
      stars.push(px, pz, between(.017, .024), rand() * TAU);
      starPoise.push(lift, between(-.2, .4), between(-.1, .5), between(-.04, .04));
      stems.stalkTo([px, pz], lift, .0022, 1.6);
    }
  }

  // --- Shrubs -----------------------------------------------------------------
  const leafPaint = leaves(uniforms);
  if (high) {
    const spot = new T.Vector3(), still = Array(bushes.length).fill(0), cast = castBy('leaves', uniforms);
    for (const tile of boxes) {
      const caught = (x, z) => tile.reaches(spot.set(x, landY(x, z) + .5, z), 1.2);
      shadows.push(shadowOnly(shrub(randomSource(63), 40, .22, false), cast, tile, pick(bushes, 4, caught), pick(bushes, 4, caught, still)));
    }
  }
  const shadowGlaze = glaze(uniforms);
  const single = (geometry, seats, poise, reach, until) => new Stand(new Float32Array(seats), reach, [{ mesh: plant(geometry, leafPaint), until }], new Float32Array(poise));
  const laid = (geometry, seats, poise, until) => {
    const mesh = plant(geometry, shadowGlaze); mesh.renderOrder = 1;
    return new Stand(new Float32Array(seats), .2, [{ mesh, until }], new Float32Array(poise));
  };
  const others = [
    new Stand(new Float32Array(bushes), 1.4, [[high ? 60 : 0, true, 150, .14], [90, false, high ? 100 : 70, .18]].map(([until, close, twigs, leaf]) =>
      ({ mesh: plant(shrub(randomSource(63), twigs, leaf, close), leafPaint), until })), new Float32Array(bushes.length)),
    single(creeperLeaf(high), leafSeats, leafPoise, .2, 40), laid(creeperLeaf(false), leafSeats, leafPoise, high ? 24 : 15),
    single(trumpet(), cups, cupPoise, .2, 40),
    single(starflower([.985, .950, .830], [.930, .760, .330]), stars, starPoise, .2, 26),
  ];
  const threads = new Stand(new Float32Array([0, 0, 1, 0]), 200, [{ mesh: plant(stems.geometry(), marramPaint), until: 1e3 }]);

  return { object: new Meadow(renderer, [turf, ...tussocks, ...others, threads], shadows) };
}
