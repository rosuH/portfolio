// Small things the tide leaves behind, modelled the way they grow. Shapes are
// about one unit across, rest on y = 0 and carry their markings as vertex colour.
// `fine` false gives the plain version for pieces no larger than a thumb.
import * as T from 'three';

const TAU = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t;
const ramp = (x, a, b) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const tones = (...hex) => hex.map(h => new T.Color(h));

// Collects parametric sheets into one geometry. `at(u, v, p, c, w)` writes a
// position, a colour and optional fibre coordinates; `round` closes v into a tube.
export function clay() {
  const place = [], tint = [], fibre = [], index = [];
  const p = new T.Vector3(), c = new T.Color(), w = new T.Vector2();
  function sheet(rows, cols, at, round = false) {
    const base = place.length / 3, ring = round ? cols : cols + 1;
    for (let i = 0; i <= rows; i++) for (let j = 0; j < ring; j++) {
      w.set(0, 0); at(i / rows, j / cols, p, c, w);
      place.push(p.x, p.y, p.z); tint.push(c.r, c.g, c.b); fibre.push(w.x, w.y);
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const a = base + i * ring + j, b = base + i * ring + (j + 1) % ring;
      index.push(a, a + ring, b, b, a + ring, b + ring);
    }
  }
  function geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(place, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(fibre, 2));
    g.setIndex(index); g.computeVertexNormals();
    return g;
  }
  return { sheet, geometry };
}

// A valve grows outward from its beak: a circle joined to that point by two
// tangents, which is what gives scallops and clams their fan outline.
const FAN = .99;
function valve(a) {
  const s = .55 * Math.sin(a);
  return .55 * Math.cos(a) + Math.sqrt(Math.max(0, .2209 - s * s));
}
const vault = r => 1.62 * Math.pow(r, .62) * Math.pow(1 - Math.pow(r, 2.3), .72);

export function scallop(fine = true) {
  const ribs = 11, { sheet, geometry } = clay();
  const [cream, blush, coral, groove] = tones('#fbeeda', '#f3c3a6', '#df8f78', '#b9776b');
  sheet(fine ? 9 : 5, ribs * (fine ? 4 : 2), (r, v, p, c) => {
    const a = (v * 2 - 1) * FAN, rib = Math.pow(Math.abs(Math.cos(Math.PI * ribs * v)), .6);
    const reach = r * valve(a) * (1 + .035 * r * (rib - .5)), side = 1 - Math.pow(Math.abs(v * 2 - 1), 3);
    p.set(reach * Math.sin(a), .27 * vault(r) * side + .034 * Math.pow(r, .7) * (rib - .75) * side, reach * Math.cos(a) - .5);
    const band = .5 + .5 * Math.sin(r * 17 + .6);
    c.copy(cream).lerp(blush, .75 * band * ramp(r, .1, .5)).lerp(coral, .85 * (1 - ramp(r, .04, .42)) + .32 * band * ramp(r, .5, .9));
    c.lerp(groove, .62 * (1 - rib));
  });
  // Two small ears stiffen the hinge.
  if (fine) for (const s of [-1, 1]) sheet(2, 4, (u, v, p, c) => {
    p.set(s * v * mix(.27, .23, u), .055 * (1 - v * v * .6) - .02 * u, mix(-.03, .15 - .03 * v, u) - .5);
    c.copy(blush).lerp(coral, .5 - .3 * v);
  });
  return geometry();
}

export function clam(fine = true) {
  const { sheet, geometry } = clay();
  const [milk, sand, rust] = tones('#fbf1e0', '#e8c9a2', '#b98262');
  sheet(fine ? 13 : 6, fine ? 14 : 8, (r, v, p, c) => {
    const a = (v * 2 - 1) * FAN, side = 1 - Math.pow(Math.abs(v * 2 - 1), 2.6);
    const reach = r * valve(a), ridge = Math.round(r * 13) % 2;
    p.set(1.28 * reach * Math.sin(a) + .10 * r * (1 - r), .30 * vault(r) * side + .010 * ridge * side, .92 * reach * Math.cos(a) - .45);
    c.copy(milk).lerp(sand, .8 * ridge * ramp(r, .2, .6)).lerp(rust, .75 * (1 - ramp(r, .02, .30)) + .22 * ramp(r, .82, .95));
  });
  return geometry();
}

// A tube coiled down a cone, each turn a fixed ratio larger than the last. The
// lip flares and folds back into a dark mouth.
export function spiral(fine = true) {
  const { sheet, geometry } = clay(), turns = 6, per = fine ? 11 : 8;
  const [ivory, honey, umber, throat] = tones('#fbeed6', '#dfa878', '#a8694c', '#c4897a');
  const tilt = .37, seat = new T.Vector3(), out = new T.Vector3();
  // Past the last turn: two rings of flared lip, then three back down the throat.
  const flare = [1, 1.07, 1.14, .90, .78, .02], ahead = [0, .03, .05, 0, 0, 0], back = [0, 0, 0, .012, .06, .10];
  sheet(turns * per + 5, fine ? 10 : 7, (u, v, p, c) => {
    const step = Math.round(u * (turns * per + 5)), past = Math.max(0, step - turns * per), t = Math.min(step / per, turns) - back[past];
    const s = Math.pow(.66, turns - t), a = t * TAU + 2.1, b = v * TAU, open = flare[past];
    seat.set(s, .205 * s * Math.cos(a), .205 * s * Math.sin(a));
    out.set(0, Math.cos(a), Math.sin(a));
    // The last half turn draws out into the spout that gives a whelk its waist.
    const spout = ramp(t, turns - .62, turns) * Math.max(0, Math.sin(b));
    p.copy(seat).addScaledVector(out, .19 * s * open * Math.cos(b) - .045 * spout); p.x += .215 * s * open * Math.sin(b) * (1 + .5 * spout);
    p.y -= Math.sin(a) * ahead[past]; p.z += Math.cos(a) * ahead[past];
    const seam = .5 + .5 * Math.sin(b), fleck = .5 + .5 * Math.sin(a * 5 + seam);
    c.copy(ivory).lerp(honey, .95 * ramp(seam, .35, 1)).lerp(umber, .55 * ramp(fleck, .62, .95) * ramp(seam, .1, .4) * (1 - ramp(seam, .6, .9)) + .5 * (1 - ramp(t, 0, 2.4)) + .25 * spout);
    if (past > 1) c.copy(throat).multiplyScalar([1.25, .95, .55, .35][past - 2]);
    // Lie on one flank: the cone's lower edge rests along the sand.
    const x = p.x - .62, y = p.y;
    p.x = x * Math.cos(tilt) - y * Math.sin(tilt); p.y = x * Math.sin(tilt) + y * Math.cos(tilt) + .225;
  }, true);
  return geometry();
}

export function pebble(fine = true) {
  const { sheet, geometry } = clay(), white = new T.Color('#ffffff');
  sheet(fine ? 6 : 5, fine ? 9 : 7, (u, v, p, c) => {
    const a = v * TAU, lat = Math.PI * u, ring = Math.pow(Math.sin(lat), .86);
    const lump = 1 + .07 * Math.cos(2 * a + .4) * ring + .045 * Math.cos(3 * a + 1.7 + lat);
    p.set(.5 * ring * lump * Math.cos(a), .5 * Math.cos(lat) * (1 + .05 * Math.sin(a + 1)), .5 * ring * lump * Math.sin(a));
    c.copy(white).multiplyScalar(.94 + .06 * Math.cos(3 * a + lat * 5));
  }, true);
  return geometry();
}

// Five arms taken from one star outline. Height falls away from a rounded
// spine, and pale plates run down each arm in rows.
export function starfish(clayWork, matrix, curl = 0, warm = '#e08a5b') {
  const [body, pale, deep] = tones(warm, '#fbdcae', '#b65a48');
  const arms = 5, cols = arms * 10, rows = 9;
  clayWork.sheet(rows, cols, (r, v, p, c) => {
    const a = v * TAU, k = .5 + .5 * Math.cos(arms * a), arm = Math.pow(k, 1.75);
    const outline = mix(.30, 1, arm) * (1 + .02 * Math.sin(a * 2 + 1)), s = r * outline;
    const bend = a + curl * s * s * (1 + .5 * Math.sin(Math.round(v * arms) * 2.1));
    const row = Math.max(0, Math.sin(r * rows * Math.PI)), spine = ramp(k, .90, 1), edge = ramp(r, .55, .9) * (1 - ramp(r, .93, 1));
    const rise = .20 * Math.pow(1 - Math.pow(r, 1.5), .62) * (1 - .35 * s) + .045 * ramp(1 - r, 0, .25);
    p.set(.5 * s * Math.cos(bend), .5 * (rise + .014 * spine * ramp(r, .1, .35)) - .012, .5 * s * Math.sin(bend));
    const plate = Math.round(r * rows) % 2;
    c.copy(body).lerp(deep, .55 * ramp(r, .45, 1) * (1 - spine)).lerp(pale, plate * (.75 * spine * (1 - r * .4) + .30 * edge) + .02 * row);
    p.applyMatrix4(matrix);
  }, true);
}
