// The strandline: shells, stones, starfish, a few heaps of dry weed, a weathered
// branch and what the palms have dropped. Everything is seated a
// little into the sand and painted with its own contact shade.
import * as T from 'three';
import { washMaterial } from './pigment.js';
import { clam, clay, pebble, scallop, spiral, starfish } from './shells.js';
import { PALMS, SUN, TOWEL, landY, randomSource, shift } from './world.js';

const TAU = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t;
const ramp = (x, a, b) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

const relicPaint = `
  vec3 source=sRGBTransferOETF(vec4(diffuseColor.rgb,1.)).rgb;
  vec3 up=(vec4(normal,0.)*viewMatrix).xyz;
  vec3 grain=washAt(vec2(brushUV.x*.16,brushUV.y*1.7));
  source*=1.+.55*(grain.g-.5)*step(.0001,brushUV.y);
  // Cool sky from above, warm sand glow from below, then the low sun.
  vec3 shade=source*mix(vec3(.800,.690,.680),vec3(.790,.775,.880),smoothstep(-.35,.85,up.y));
  vec3 sunlit=source*mix(vec3(.96,.90,.86),vec3(1.06,1.03,.97),smoothstep(.10,.50,lightWash));
  vec3 painted=mix(shade,sunlit,smoothstep(.015,.20,lightWash));
  painted+=vec3(.10,.075,.040)*smoothstep(.46,.62,lightWash);
`;

// Local frame on the dune: y follows the slope, x points along `yaw`.
function seat(x, z, yaw, { lift = 0, size = 1, pitch = 0, roll = 0, flat = 1 } = {}) {
  const e = .06, up = new T.Vector3(landY(x - e, z) - landY(x + e, z), 2 * e, landY(x, z - e) - landY(x, z + e)).normalize();
  const turn = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), up)
    .multiply(new T.Quaternion().setFromEuler(new T.Euler(pitch, yaw, roll, 'YXZ')));
  return new T.Matrix4().compose(new T.Vector3(x, landY(x, z) + lift, z), turn, new T.Vector3(size, size * flat, size));
}

// z of the contour lying `d` metres inland, on the open-sea side.
const contour = (x, d) => 20 + shift(x) - 19 * Math.sqrt((1 - d / 19) ** 2 - (x / 55) ** 2);
const wrackLine = x => contour(x, 2.25 + .24 * Math.sin(x * .83 + .6) + .13 * Math.sin(x * 2.17));

// Contact shade is painted geometry laid on the sand: darkest where a thing
// touches, sliding away from the sun and fading to nothing at its rim.
function shadePainter() {
  const place = [], tint = [], index = [], away = new T.Vector2(-SUN.x, -SUN.z).normalize();
  const core = new T.Color('#7b6b80'), haze = new T.Color('#9c93b6');
  function vertex(x, z, strength, wash = null) {
    place.push(x, landY(x, z) + .006, z);
    const c = wash ?? haze.clone().lerp(core, ramp(strength, .55, 1));
    tint.push(c.r, c.g, c.b, strength);
    return place.length / 3 - 1;
  }
  // `reach` is how far the cast shade runs beyond the footprint.
  function pool(x, z, rx, rz, yaw, reach, strength = 1) {
    const n = Math.max(rx, rz) > .1 ? 16 : 10, rings = [[.0, 1], [.80, .85], [1.22, 0]], c = Math.cos(yaw), s = Math.sin(yaw);
    let last = null;
    for (const [r, a] of rings) {
      const ring = [];
      for (let k = 0; k < n; k++) {
        const t = k / n * TAU, u = r * rx * Math.cos(t), v = r * rz * Math.sin(t);
        const dx = u * c + v * s, dz = v * c - u * s, l = Math.hypot(dx, dz) || 1;
        const lee = Math.max(0, (dx * away.x + dz * away.y) / l), slide = reach * (.16 + .84 * lee * r);
        ring.push(vertex(x + dx + away.x * slide, z + dz + away.y * slide, a * strength * (1 - .22 * lee * r)));
      }
      if (last) for (let k = 0; k < n; k++) { const m = (k + 1) % n; index.push(last[k], last[m], ring[k], ring[k], last[m], ring[m]); }
      last = ring;
    }
  }
  // A patch of sand darkened by what lies on it: uneven rim, no edge.
  function stain(x, z, rx, rz, yaw, strength, wash, rand) {
    const n = 18, c = Math.cos(yaw), s = Math.sin(yaw), phase = rand() * TAU, middle = vertex(x, z, strength, wash);
    let last = null;
    for (const [r, a] of [[.5, .8], [1, 0]]) {
      const ring = [];
      for (let k = 0; k < n; k++) {
        const t = k / n * TAU, reach = r * (1 + .22 * Math.sin(t * 3 + phase) + .13 * Math.sin(t * 5 - phase)), u = reach * rx * Math.cos(t), v = reach * rz * Math.sin(t);
        ring.push(vertex(x + u * c - v * s, z + u * s + v * c, a * strength, wash));
      }
      for (let k = 0; k < n; k++) { const m = (k + 1) % n; if (last) index.push(last[k], last[m], ring[k], ring[k], last[m], ring[m]); else index.push(middle, ring[k], ring[m]); }
      last = ring;
    }
  }
  // A soft ribbon under anything long and thin: points are [x, z, half width, height].
  function trail(points, strength = 1) {
    const [head, tail] = [points[0], points[points.length - 1]];
    const side = Math.sign((head[1] - tail[1]) * away.x + (tail[0] - head[0]) * away.y) || 1;
    let last = null;
    points.forEach(([x, z, half, height], i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
      const slide = height * 1.25, end = i === 0 || i === points.length - 1 ? 0 : 1;
      const cx = x + away.x * slide * .5, cz = z + away.y * slide * .5, soft = half * 1.2 + .012 + height * .35;
      const row = [
        vertex(cx - side * nx * (half + soft), cz - side * nz * (half + soft), 0),
        vertex(cx, cz, strength * end),
        vertex(cx + side * nx * (half + soft) + away.x * slide * .5, cz + side * nz * (half + soft) + away.y * slide * .5, 0),
      ];
      if (last) for (let k = 0; k < 2; k++) index.push(last[k], last[k + 1], row[k], row[k], last[k + 1], row[k + 1]);
      last = row;
    });
  }
  // The shallow gap under the towel's hem: a rounded rectangle, cut finely
  // enough along its sides to follow the dune.
  function hem(x, z, yaw, wide, deep, round) {
    const c = Math.cos(yaw), s = Math.sin(yaw), outline = [], a = wide / 2 - round, b = deep / 2 - round;
    for (const [cu, cv, turn, run, du, dv] of [[a, b, 0, 2 * a, -1, 0], [-a, b, 1, 2 * b, 0, -1], [-a, -b, 2, 2 * a, 1, 0], [a, -b, 3, 2 * b, 0, 1]]) {
      for (let k = 0; k < 5; k++) outline.push([cu, cv, (turn + k / 5) * TAU / 4]);
      const n = Math.ceil(run / .16);
      for (let k = 0; k < n; k++) outline.push([cu + du * run * k / n, cv + dv * run * k / n, (turn + 1) * TAU / 4]);
    }
    const rows = outline.map(([u, v, t]) => {
      const p = Math.cos(t), q = Math.sin(t), nx = p * c + q * s, nz = q * c - p * s, lee = ramp(nx * away.x + nz * away.y, -.6, .8);
      return [[-.05, .95], [.015, .85], [.055, .32], [.12, 0]].map(([out, strength]) => {
        const r = round + out, slide = .05 * lee * ramp(out, -.03, .05), gu = u + r * p, gv = v + r * q;
        return vertex(x + gu * c + gv * s + away.x * slide, z + gv * c - gu * s + away.y * slide, strength * mix(.32, .85, lee));
      });
    });
    rows.forEach((row, i) => {
      const next = rows[(i + 1) % rows.length];
      for (let m = 0; m < 3; m++) index.push(row[m], row[m + 1], next[m], next[m], row[m + 1], next[m + 1]);
    });
  }
  function mesh() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(place, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(tint, 4));
    g.setIndex(index);
    const material = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
      polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -12 });
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.a*=diffuseColor.a*(2.6-1.6*diffuseColor.a)*.86;');
    };
    const m = new T.Mesh(g, material);
    m.renderOrder = 1;
    return m;
  }
  return { pool, stain, trail, hem, mesh };
}

const weeds = ['#ab976c', '#b8a274', '#9f9468', '#c3aa7b', '#b09269', '#ccb88d'].map(h => new T.Color(h));

// Dry sea grass from the last high tide, rolled into a few low heaps with loose
// wisps trailing off along the shore. The blades lie across one another and
// share one stain, so each heap reads as a single soft shape.
function wrack(work, shade, rand, detail) {
  const straw = new T.Color('#dcc89c'), damp = new T.Color('#a98e6d');
  const here = new T.Vector3(), way = new T.Vector2();
  function blade(x, z, heading, length, width, lift) {
    const curl = (rand() - .5) * 2.4, color = weeds[Math.floor(rand() * weeds.length)], steps = 5;
    work.sheet(steps, 1, (u, v, p, c, w) => {
      const a = heading + curl * (u - .5), k = (v * 2 - 1) * width * Math.sin(Math.PI * mix(.12, .96, u)) ** .7;
      way.set(Math.cos(a), Math.sin(a));
      here.set(x + way.x * length * (u - .5), 0, z + way.y * length * (u - .5));
      p.set(here.x - way.y * k, landY(here.x, here.z) + .006 + lift * Math.sin(Math.PI * u) + .3 * width * v, here.z + way.x * k);
      c.copy(color).lerp(straw, .7 * ramp(u, .3, 1)); w.set(u * 6, .2 + v * .4);
    });
  }
  function heap(x, spread, count) {
    const slope = Math.atan2(wrackLine(x + .3) - wrackLine(x - .3), .6), z = wrackLine(x);
    shade.stain(x, z, spread * 1.5, spread * .50, slope, .60, damp, rand);
    for (let k = 0; k < count; k++) {
      const a = rand() * TAU, r = rand(), u = spread * r * Math.cos(a) * 1.25, v = spread * r * Math.sin(a) * .36;
      blade(x + u * Math.cos(slope) - v * Math.sin(slope), z + u * Math.sin(slope) + v * Math.cos(slope), slope + (rand() - .5) * 2.0, .09 + .13 * rand(), .0045 + .004 * rand(), .006 + .024 * (1 - r) * rand());
    }
  }
  // Nothing on the left of the beach: it sits behind the page copy.
  for (const [x, spread, count] of [[-1.05, .30, 26], [4.9, .46, 52], [5.9, .22, 12], [8.9, .28, 18], [12.6, .50, 54], [13.9, .24, 14], [18.4, .44, 40]]) heap(x, spread, Math.round(count * mix(.4, 1, detail)));
}

// Forking bladder wrack: each frond divides evenly and swells into paired
// floats at the tips.
function bladderwrack(work, shade, x, z, heading, size, rand) {
  const root = new T.Color('#93794f'), frond = new T.Color('#a88f5e'), float = new T.Color('#d0b377');
  function grow(px, pz, a, length, depth) {
    const bend = (rand() - .5) * .7, ex = px + Math.cos(a + bend * .5) * length, ez = pz + Math.sin(a + bend * .5) * length;
    const lift = .010 + .012 * rand(), at = (u, out) => {
      const gx = mix(px, ex, u) - Math.sin(a) * bend * length * .25 * Math.sin(Math.PI * u), gz = mix(pz, ez, u) + Math.cos(a) * bend * length * .25 * Math.sin(Math.PI * u);
      return out.set(gx, landY(gx, gz) + .008 + lift * Math.sin(Math.PI * u) + .003 * depth, gz);
    };
    const half = size * .026, near = root.clone().lerp(frond, 1 - depth / 4), far = root.clone().lerp(frond, 1 - (depth - 1) / 4);
    const here = new T.Vector3(), nx = -Math.sin(a), nz = Math.cos(a);
    work.sheet(4, 2, (u, v, p, c, w) => {
      at(u, here); const k = v * 2 - 1, wide = half * (.78 + .22 * Math.cos(u * TAU));
      p.set(here.x + nx * wide * k, here.y + .4 * wide * (1 - Math.abs(k)), here.z + nz * wide * k);
      c.copy(near).lerp(far, u).multiplyScalar(k === 0 ? 1.25 : .95); w.set(u, .3 + v * .4);
    });
    shade.trail([[px, pz, half, .012], [mix(px, ex, .5), mix(pz, ez, .5), half * 1.2, .016], [ex, ez, half, .012]], .45);
    if (depth > 1) {
      for (const s of [-1, 1]) grow(ex, ez, a + bend + s * (.36 + .22 * rand()), length * (.78 + .16 * rand()), depth - 1);
    } else for (const s of [-1, 1]) {
      const b = a + bend + s * .42, r = size * (.031 + .012 * rand()), cx = ex + Math.cos(b) * r * 1.3, cz = ez + Math.sin(b) * r * 1.3, cy = landY(cx, cz) + r * .62;
      work.sheet(3, 5, (u, v, p, c) => {
        const lat = Math.PI * u, t = v * TAU, l = Math.cos(lat) * r * 1.55, q = Math.sin(lat) * r;
        p.set(cx - Math.cos(b) * l + Math.sin(b) * q * Math.cos(t), cy + q * Math.sin(t) * .85, cz - Math.sin(b) * l - Math.cos(b) * q * Math.cos(t));
        c.copy(frond).lerp(float, ramp(u, .1, .7));
      }, true);
    }
  }
  for (const s of [-.8, .1, .9]) grow(x, z, heading + s, size * .30, 3);
}

// Sun-bleached branch: a bent limb with a fork, a broken stub, knots, grooves
// that follow the grain and splintered ends.
function driftwood(work, shade, x, z, yaw) {
  const pale = new T.Color('#e2d2ba'), silver = new T.Color('#b9a99a'), split = new T.Color('#7d6a62'), heart = new T.Color('#c79f74');
  const along = new T.Vector3(Math.cos(yaw), 0, Math.sin(yaw)), across = new T.Vector3(-along.z, 0, along.x);
  function limb(points, radii, rows, cols, seed, sprung = false) {
    const curve = new T.CatmullRomCurve3(points.map(([u, v, h]) => {
      const q = new T.Vector3(x, 0, z).addScaledVector(along, u).addScaledVector(across, v);
      return q.setY(landY(q.x, q.z) + h);
    }));
    const centre = new T.Vector3(), way = new T.Vector3(), side = new T.Vector3(), top = new T.Vector3();
    const thick = u => { const f = u * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(f)); return mix(radii[i], radii[i + 1], ramp(f - i, 0, 1)); };
    let row = -1;
    work.sheet(rows + 4, cols, (row01, v, p, c, w) => {
      // Two extra rings close each end over a slanting, slightly hollow break.
      const i = Math.round(row01 * (rows + 4)), u = Math.min(1, Math.max(0, (i - 2) / rows)), a = v * TAU;
      const past = i < 2 ? 2 - i : Math.max(0, i - rows - 2);
      if (i !== row) { row = i; curve.getPoint(u, centre); curve.getTangent(u, way); side.set(-way.z, 0, way.x).normalize(); top.crossVectors(side, way).normalize(); if (top.y < 0) top.negate(); }
      const grain = a + u * 1.5, groove = Math.pow(.5 + .5 * Math.sin(grain * 3 + seed + .7 * Math.sin(u * 7)), 6) + .6 * Math.pow(.5 + .5 * Math.sin(grain * 5 - seed + Math.sin(u * 11)), 9);
      const knot = sprung ? 0 : Math.exp(-(((u - .36) / .04) ** 2)) * Math.max(0, Math.cos(a - 1));
      const girth = thick(u), hollow = [1, .74, .02][past];
      const r = girth * (1 + .10 * Math.cos(2 * a + u * 4 + seed) + .05 * Math.sin(u * 19 + a) - .18 * groove + .30 * knot) * hollow;
      const free = u === 1 ? 1 : u === 0 && !sprung ? -1 : 0, cut = free * girth * hollow * (.55 * Math.cos(a - 1.2) + .10 * Math.sin(a * 5 + seed)) - free * girth * .22 * (past > 0);
      p.copy(centre).addScaledVector(side, r * Math.cos(a)).addScaledVector(top, r * Math.sin(a)).addScaledVector(way, cut);
      c.copy(silver).lerp(pale, .5 + .5 * Math.sin(a * 2 + u * 9 + seed)).lerp(split, .75 * Math.min(1, groove)).lerp(heart, .5 * knot);
      if (past) c.copy(heart).lerp(split, past > 1 ? .7 : .25);
      w.set(u * 6, past ? 0 : .1 + v * .9);
    }, true);
    const track = [];
    for (let i = 0; i <= 12; i++) { curve.getPoint(i / 12, centre); track.push([centre.x, centre.z, thick(i / 12) * .9, Math.max(0, centre.y - landY(centre.x, centre.z)) * .8]); }
    return track;
  }
  const main = limb([[-1.05, .10, .055], [-.55, -.04, .060], [0, .03, .075], [.48, -.05, .060], [.98, .09, .050], [1.30, .02, .16]],
    [.070, .088, .090, .074, .058, .046, .026], 26, 11, 1.1);
  const fork = limb([[.10, .0, .075], [.40, .19, .115], [.70, .40, .14], [.98, .52, .075], [1.20, .66, .05]], [.046, .050, .038, .030, .015], 14, 8, 3.4, true);
  const stub = limb([[-.62, -.02, .055], [-.40, -.11, .11], [-.24, -.21, .19]], [.040, .046, .030], 7, 7, 5.2, true);
  shade.trail(main); shade.trail(fork, .9); shade.trail(stub, .7);
}

// Dry husk with three soft keels, narrowing to the scar where it hung.
function coconut(work, shade, x, z, yaw) {
  const husk = new T.Color('#8f6844'), ridge = new T.Color('#c29a68'), dark = new T.Color('#5d4334'), r = .165;
  const m = seat(x, z, yaw, { lift: r * .72, pitch: .25, roll: -1.12 });
  work.sheet(12, 18, (u, v, p, c, w) => {
    const lat = Math.PI * u, a = v * TAU, keel = Math.pow(.5 + .5 * Math.cos(3 * a), 2), body = Math.pow(Math.sin(lat), .82);
    const q = r * body * (1 + .11 * (keel - .35) * Math.sin(lat)) * mix(.90, 1.04, u);
    p.set(q * Math.cos(a), r * 1.28 * Math.cos(lat) * (1 - .05 * ramp(u, 0, .15)), q * Math.sin(a)).applyMatrix4(m);
    c.copy(husk).lerp(ridge, .72 * keel * Math.sin(lat)).lerp(dark, .9 * (1 - ramp(u, .02, .13)) + .4 * ramp(u, .86, 1));
    w.set(u * 2.4, .1 + v * 2.2);
  }, true);
  // The dried calyx still clings round the scar.
  for (let k = 0; k < 6; k++) work.sheet(3, 2, (u, v, p, c, w) => {
    const a = (k + (v - .5) * .95 * (1 - .75 * u * u)) / 6 * TAU, lat = mix(.07, .62, u), q = r * (Math.pow(Math.sin(lat), .82) * .94 + .02 + .035 * u * u);
    p.set(q * Math.cos(a), r * 1.28 * Math.cos(lat) + .010, q * Math.sin(a)).applyMatrix4(m);
    c.copy(dark).lerp(ridge, .55 * u); w.set(u, .2 + v * .3);
  });
  shade.pool(x, z, r * .98, r * .92, yaw, r * 1.05);
}

// A fallen leaflet: long, folded along its rib, twisting as it dries.
function leaflet(work, shade, x, z, yaw, length, curl) {
  const straw = new T.Color('#cfae72'), rust = new T.Color('#a87a4c'), rib = new T.Color('#e6cd96'), here = new T.Vector3(), steps = 10;
  const at = (u, out) => {
    const a = yaw + curl * u * .5, gx = x + Math.cos(a) * length * u, gz = z + Math.sin(a) * length * u;
    return out.set(gx, landY(gx, gz) + .004 + .018 * length * Math.pow(Math.sin(Math.PI * u), 2) + .012 * ramp(u, .8, 1), gz);
  };
  work.sheet(steps, 4, (u, v, p, c, w) => {
    const k = v * 2 - 1, half = .036 * Math.pow(Math.sin(Math.PI * mix(.06, .99, Math.pow(u, .7))), .75), a = yaw + curl * u, twist = .25 + curl * .8 * u;
    at(u, here);
    const out = half * k, rise = half * (.75 * Math.abs(k) + k * Math.sin(twist) * .6);
    p.set(here.x - Math.sin(a) * out, here.y + Math.max(-.004, rise), here.z + Math.cos(a) * out);
    c.copy(straw).lerp(rust, .75 * ramp(u, .55, 1) + .25 * Math.abs(k)).lerp(rib, k === 0 ? .9 : 0); w.set(u * 5, .1 + v * .6);
  });
  const track = [];
  for (let i = 0; i <= 10; i++) { at(i / 10, here); track.push([here.x, here.z, .028, here.y - landY(here.x, here.z)]); }
  shade.trail(track, .85);
}

function star(work, shade, x, z, yaw, size, curl, color) {
  const m = seat(x, z, yaw, { size }), p = new T.Vector3();
  starfish(work, m, curl, color);
  shade.pool(x, z, .19 * size, .19 * size, 0, .05 * size, .9);
  for (let k = 0; k < 5; k++) shade.trail([.12, .3, .5, .75, .97].map(s => {
    const a = k / 5 * TAU + curl * s * s;
    p.set(.5 * s * Math.cos(a), 0, .5 * s * Math.sin(a)).applyMatrix4(m);
    return [p.x, p.z, size * mix(.09, .03, s), size * .07 * (1 - s)];
  }), .85);
}

export function buildStrand({ pigment, quality }) {
  const rand = randomSource(2718), group = new T.Group(), shade = shadePainter(), detail = quality.detail;
  // Instanced and plain meshes compile differently. Sharing one material would
  // make the renderer look its program up again for every switch.
  const [many, single] = [0, 1].map(() => washMaterial(relicPaint, pigment, '', true));
  const drift = clay();     // one-off pieces, merged into a single mesh
  const heavy = clay();     // pieces tall enough to need a real shadow
  group.name = 'strand';

  const kinds = { scallop: [], clam: [], spiral: [], pebble: [], smallScallop: [], smallClam: [] };
  // Footprint and height of each kind, for its contact shade.
  const body = { scallop: [.42, .44, .26], clam: [.54, .40, .28], spiral: [.42, .20, .32], pebble: [.47, .47, .5] };
  function drop(kind, x, z, yaw, size, color = '#ffffff', tilt = {}) {
    const [rx, rz, tall] = body[kind], flat = tilt.flat ?? 1;
    const small = size < .2 && { scallop: 'smallScallop', clam: 'smallClam' }[kind];
    kinds[small || kind].push([seat(x, z, yaw, { size, lift: kind === 'pebble' ? size * flat * .22 : -size * .015, ...tilt }), new T.Color(color)]);
    shade.pool(x, z, rx * size, rz * size, yaw, tall * size * flat * 1.1, kind === 'pebble' ? .92 : 1);
  }
  const stones = ['#d6cac2', '#bdb2b8', '#e0cbae', '#c9a08a', '#f0e6d6', '#a99ea4'];
  const stone = (x, z, size) => drop('pebble', x, z, rand() * TAU, size, stones[Math.floor(rand() * stones.length)], { flat: .52 + .22 * rand() });

  // Composed groups first: one accent, one or two companions, a few stones.
  drop('scallop', 1.22, 7.02, 2.5, .27, '#ffffff', { pitch: -.10 });
  drop('clam', 1.98, 7.42, .7, .15);
  stone(1.27, 7.47, .10); stone(1.10, 7.26, .06);
  drop('scallop', 6.30, 4.62, -2.3, .24, '#fff4ea', { roll: .12 });
  drop('spiral', 5.58, 6.74, 2.7, .30);
  drop('spiral', -2.35, 2.72, -.76, .32);
  drop('scallop', -1.72, 2.32, 2.0, .24, '#fff1ec', { pitch: .1 });
  drop('clam', -1.98, 3.02, -1.1, .17); stone(-1.42, 2.70, .11); stone(-2.72, 2.42, .08); stone(-2.62, 3.05, .055);
  drop('clam', .62, 3.62, 2.2, .16, '#ffeede'); stone(.86, 3.82, .07);
  drop('scallop', 9.7, 3.35, 2.8, .25); drop('spiral', 11.3, 3.1, -2.4, .28); drop('clam', 9.95, 3.75, .4, .15);
  star(drift, shade, -.55, 2.12, .4, .46, .5);
  star(drift, shade, 7.55, 2.95, 1.3, .40, -.7, '#cf7a6a');

  // Then a thin scatter that follows the tide line and thins out up the beach.
  const scatter = Math.round(54 * detail);
  for (let i = 0; i < scatter; i++) {
    const x = -15 + 36 * rand(), z = wrackLine(x) + (rand() + rand() - 1) * .85 + .25 * rand();
    const pick = rand(), size = .045 + .075 * rand() * rand();
    if (pick < .60) stone(x, z, size);
    else if (pick < .84) drop('clam', x, z, rand() * TAU, size * 1.5, rand() < .5 ? '#ffffff' : '#f6dccb');
    else drop('scallop', x, z, rand() * TAU, size * 2, rand() < .5 ? '#fff6ef' : '#ffe3dc');
  }

  wrack(drift, shade, rand, detail);
  bladderwrack(drift, shade, 5.35, 2.62, 2.6, .40, rand);
  bladderwrack(drift, shade, 12.3, 3.25, .4, .42, rand);
  leaflet(drift, shade, 6.42, 5.72, .85, 1.12, -.7);
  leaflet(drift, shade, .55, 4.35, 2.7, 1.05, .9);
  leaflet(drift, shade, 6.72, 7.02, 2.75, .85, .6);
  driftwood(heavy, shade, 8.0, 4.72, -.32);
  coconut(heavy, shade, 6.02, 5.55, .8);

  // Settle what already stands here: the towel and the two nearest trunks.
  shade.hem(TOWEL.x, TOWEL.z, TOWEL.turn, TOWEL.halfX * 2 - .04, TOWEL.halfZ * 2 - .04, .16);
  PALMS.forEach(([x, z], i) => shade.pool(x, z, .43 - .03 * i, .43 - .03 * i, 0, .10, .8));

  const fine = quality.tier === 'high';
  const forms = { scallop: () => scallop(fine), clam: () => clam(fine), spiral: () => spiral(fine), pebble: () => pebble(fine), smallScallop: () => scallop(false), smallClam: () => clam(false) };
  for (const [kind, list] of Object.entries(kinds)) {
    const mesh = new T.InstancedMesh(forms[kind](), many, list.length);
    list.forEach(([matrix, color], i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, color); });
    mesh.receiveShadow = true; group.add(mesh);
  }
  const loose = new T.Mesh(drift.geometry(), single), wood = new T.Mesh(heavy.geometry(), single);
  loose.receiveShadow = wood.receiveShadow = wood.castShadow = true;
  group.add(loose, wood, shade.mesh());
  return group;
}
