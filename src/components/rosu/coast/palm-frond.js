// Coconut fronds. One straight template per level of detail is instanced for
// every frond; the vertex shader bends the rachis, hangs each leaflet under
// its own weight and blows both about. Nothing is rebuilt on the CPU.
import * as T from 'three';
import { growing, growingShadow, splice, swayingMesh } from './palm-wind.js';
import { shadeMesh } from './shadows.js';
import { washMaterial } from './pigment.js';
import { randomSource } from './world.js';

const frondVertex = `
  // position: rachis fraction, leaflet fraction, blade side (-1, 0, 1).
  // On the rachis (leaf.x = 0): fraction, then a unit circle.
  attribute vec4 leaf;   // side of the rachis, own random, length, blade width
  attribute vec4 seat;   // top of the trunk, tree phase
  attribute vec4 form;   // bearing, elevation, droop, length
  attribute vec4 habit;  // curl, twist, openness, limpness
  attribute vec4 tone;   // age, dryness, hue, own random
  vec3 grown, grownNormal;
  #ifdef PAINTED
    varying vec4 vBlade; // rachis fraction, leaflet fraction, blade side, leaf random
    varying vec4 vTone;
    varying vec3 vAcross, vReach; // blade width axis; offset from the crown centre, in view space
  #endif

  // Direction of the rachis at a fraction of its length. Gusts turn it towards
  // downwind the further out it is, so raised fronds fold back over the crown
  // and hanging ones stream.
  vec3 heading(float u) {
    float beat = windTime * 1.05 + tone.w * 6.28 + seat.w;
    float sway = (.010 + .045 * u) * (1. + 1.4 * windGust);
    float elevation = form.y - form.z * u * (.24 + .76 * u) + sway * sin(beat - 1.4 * u);
    float bearing = form.x + habit.x * u * u + sway * .8 * sin(beat * .77 + 2. - 1.1 * u);
    float c = cos(elevation);
    float push = windGust * (.82 + .18 * sin(windTime * 2.6 + tone.w * 19. - 2. * u));
    return normalize(vec3(c * cos(bearing), sin(elevation), c * sin(bearing)) + windDir * push * (.06 + .44 * u));
  }

  void grow() {
    float u = position.x, size = form.w, age = tone.x;
    // Integrate the unit heading, so bending never stretches a frond.
    vec3 spine = size * u * (heading(u * .1127) * 5. + heading(u * .5) * 8. + heading(u * .8873) * 5.) / 18.;
    // Young fronds rise from the heart; old ones have been pushed out and down.
    vec3 root = vec3(cos(form.x), 0., sin(form.x)) * mix(.014, .027, age) * size;
    root.y += mix(.055, -.085, age) * size;
    vec3 along = heading(u), flat_ = vec3(-sin(form.x), 0., cos(form.x));
    vec3 side = normalize(flat_ - along * dot(flat_, along)), up = cross(side, along);
    float roll = habit.y * u;
    vec3 s = side * cos(roll) + up * sin(roll);
    up = up * cos(roll) - side * sin(roll); side = s;

    vec3 local = root + spine, across = side;
    // A broad clasping base narrows quickly into a stout petiole.
    vec2 girth = size * (vec2(.0076, .0062) * (1. - .80 * u) + vec2(.026, .009) * exp(-u * 26.));
    #ifdef PAINTED
      // Half a pixel in metres out here. Nothing gets thinner than that.
      float least = .5 * pixel * distance(cameraPosition, seat.xyz + local);
      girth = max(girth, least);
    #endif
    if (leaf.x == 0.) {
      local += side * position.y * girth.x + up * position.z * girth.y;
      grownNormal = normalize(side * position.y * girth.y + up * position.z * girth.x + 1e-6);
    } else {
      float own = fract(leaf.y * 37.3 + tone.w * 11.7), other = fract(own * 57.31);
      float p = (u - .17) / .83;
      // Leaflets stand off the rachis low down and sweep forward to the tip.
      float sweep = mix(.10, mix(1.30, .42, p * (.45 + .55 * p)) + .16 * (other - .5), habit.z);
      float vee = mix(.62, -.05, age) + (.22 + 1.5 * tone.y) * (own - .5);
      vec3 plane = side * leaf.x * cos(vee) + up * sin(vee);
      vec3 out_ = along * cos(sweep) + plane * sin(sweep);
      float len = size * .232 * leaf.z * (.86 + .24 * own) * mix(.72, 1., habit.z);
      len *= own > .955 ? .55 : 1.;
      // Weight and wind pull together: the blade turns from its own direction
      // towards that pull along a circular arc.
      vec3 pull = normalize(vec3(0., -1., 0.) + windDir * windGust * .85);
      float limp = habit.w + .26 * (other - .5) + (other > .965 ? .35 : 0.) - .12 * p;
      limp += (.018 + .09 * windGust) * sin(windTime * (5.2 + 2.6 * own) + own * 40. + u * 9.);
      float meet = dot(out_, pull);
      vec3 fall = normalize(pull - out_ * meet + 1e-5);
      float bend = max(.02, acos(clamp(meet, -1., 1.)) * clamp(limp, 0., .97)), v = position.y;
      float c = cos(bend * v), n = sin(bend * v);
      // Leaflets spring from the flanks of the rachis, not its middle.
      local += side * leaf.x * girth.x * .8 + len / bend * (out_ * n + fall * (1. - c));
      vec3 run = out_ * c + fall * n;
      // The blade is set on the rachis at a slant, like a louvre, and turns
      // its face to the ground as it bends.
      vec3 wide = normalize(along - out_ * dot(along, out_));
      vec3 face = cross(out_, wide) * leaf.x;
      wide = wide * cos(.42) + face * sin(.42);
      vec3 level = cross(out_, fall);
      wide += level * dot(level, wide) * 1.6 * v;
      wide = normalize(wide - run * dot(wide, run));
      face = cross(run, wide) * leaf.x;
      float breadth = size * leaf.w * mix(.55, 1., habit.z);
      #ifdef PAINTED
        // A blade seen edge-on would break into dots. Measure what the eye sees
        // of it and push the two edges apart across the view until it holds, a
        // little more further out, where the last stretch runs to a point.
        float hold = EDGE * least * (1. + .5 * v);
        vec3 slant = cross(run, cameraPosition - seat.xyz - local);
        slant /= max(length(slant), 1e-4);
        float seen = dot(wide, slant);
        slant *= seen < 0. ? -1. : 1.;
        local += slant * position.z * max(0., hold - abs(seen) * breadth * .90);
        // Two halves folded down from the midrib.
        local += wide * position.z * breadth * .90 - face * abs(position.z) * breadth * .42;
        // What was pushed apart faces the eye now, and is painted as it lies. Left
        // edge-on, a pixel would show the lit side here and the shaded one there.
        float body = max(breadth, .003 * size) * .90;
        wide = normalize(wide * body + slant * max(0., hold - abs(seen) * body));
        face = cross(run, wide) * leaf.x;
      #else
        // The sun's camera looks along its own third axis. Turn every blade to
        // it, so high fronds fall on the sand as feathers and not as combs.
        vec3 sunward = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
        local += normalize(cross(run, sunward) + 1e-5) * position.z * breadth;
      #endif
      grownNormal = face; across = wide;
    }
    grown = seat.xyz + local + trunkSway(1., seat.w);
    #ifdef PAINTED
      vBlade = vec4(u, position.y, leaf.x == 0. ? 2. : position.z, leaf.y);
      vTone = tone;
      vAcross = mat3(viewMatrix) * across;
      vReach = mat3(viewMatrix) * local / size;
    #endif
  }
`;

// Two families, kept apart: a cool green where the crown shades itself, and
// warm yellow-greens where sun strikes a face or glows through it.
const frondPaint = `
  float u = vBlade.x, v = vBlade.y, age = vTone.x, dry = vTone.y;
  bool stem = vBlade.z > 1.5;
  vec3 sunward = directionalLights[0].direction;
  vec3 skyUp = normalize(mat3(viewMatrix) * vec3(0., 1., 0.));
  float struck = dot(normal, sunward), sky = .5 + .5 * dot(normal, skyUp);
  // Colour is dropped in along a wet frond: several leaflets share each pool.
  vec2 pool = textureLod(pigmentMap, vec2(u * .37 + vTone.w * 7., vTone.w * 3. + v * .05), 5.).rg - .5;
  float wash = pool.x, charge = smoothstep(-.10, .16, pool.y + .10 * (vTone.w - .5));
  // How far this leaf stands on the sunny side of the crown.
  float outward = dot(vReach, sunward) * 1.25 + .34 * u - .30 * age + .55 * wash;
  float open_ = smoothstep(-.26, .55, outward);

  // In shade the half of a blade that faces up takes the sky and the other the
  // green below; every leaflet carries its own strength of pigment.
  float lift = clamp(.95 * (sky - .22) + .26 * u + .16 * v + .22 * (vBlade.w - .5) + .8 * wash, 0., 1.);
  vec3 shade = mix(vec3(.145, .340, .315), vec3(.325, .555, .440), lift);
  shade = mix(shade, vec3(.345, .480, .275), .10 + .46 * charge * (1. - .5 * lift));
  shade = mix(shade, vec3(.345, .490, .290), .40 * v * (1. - sky) + .30 * smoothstep(.55, 1., u) * vTone.z);
  vec3 sunlit = mix(vec3(.445, .620, .335), vec3(.675, .725, .355), clamp(vTone.z + .8 * wash + .3 * (vBlade.w - .5), 0., 1.));
  vec3 glow = mix(vec3(.560, .700, .300), vec3(.865, .825, .390), clamp(.8 * vTone.z + .5 * v + .7 * wash - .1, 0., 1.));
  // Ochre creeps in from the tips of the older leaves.
  sunlit = mix(sunlit, vec3(.780, .690, .385), .45 * charge * age * smoothstep(.45, 1., u));
  shade = mix(shade, mix(vec3(.575, .480, .375), vec3(.760, .655, .465), lift), dry);
  sunlit = mix(sunlit, vec3(.895, .765, .510), dry);
  glow = mix(glow, vec3(.930, .770, .460), dry);

  vec3 painted = mix(shade, sunlit, open_ * smoothstep(-.06, .55, struck));
  painted = mix(painted, glow, open_ * smoothstep(-.02, .60, -struck) * (stem ? .25 : .92));
  painted += vec3(.095, .070, .020) * wash;
  if (stem) {
    painted = mix(painted, mix(vec3(.470, .560, .330), vec3(.800, .770, .460), open_), .62 * (1. - dry));
    painted *= mix(vec3(.80, .72, .66), vec3(1.), smoothstep(.0, .05, u));
  } else {
    // A pale midrib, faint veins when close, and a deeper heel at the rachis.
    float off = abs(vBlade.z), soft = fwidth(vBlade.z);
    float rib = (1. - smoothstep(.07, .07 + max(.08, soft), off)) * (1. - smoothstep(.35, .9, soft)) * (1. - .7 * v);
    vec3 pale = mix(mix(vec3(.420, .590, .450), vec3(.790, .795, .480), open_), vec3(.850, .740, .500), dry);
    painted = mix(painted, pale, .62 * rib);
    painted -= .022 * (.5 + .5 * cos(vBlade.z * 31.)) * (1. - smoothstep(.02, .06, soft)) * (1. - rib);
    painted *= 1. - .22 * (1. - smoothstep(0., .26, v));
  }
`;

// Rest pose, laid out as (fraction along, fraction out, side). Leaflets are
// slim, longest a third of the way up, and pair off unevenly. Every template
// draws from the same pairs: a coarser one keeps each `every`-th, broader, so
// a frond holds its place and its outline when the level changes.
const PAIRS = 54, PETIOLE = .17;
function frondTemplate({ every, rows, folded, breadth, rings, sides, joined }) {
  const rand = randomSource(41), position = [], leaf = [], index = [];
  const vertex = (a, b) => { position.push(...a); leaf.push(...b); return position.length / 3 - 1; };
  for (let i = 0; i <= rings; i++) {
    // Rings crowd the base, where the petiole flares.
    const u = (i / rings) ** 1.6;
    for (let j = 0; j < sides; j++) {
      const a = 2 * Math.PI * j / sides;
      const n = vertex([u, Math.cos(a), Math.sin(a)], [0, .5, 0, 0]), k = j === sides - 1 ? n + 1 - sides : n + 1;
      if (i) index.push(n - sides, n, k - sides, k - sides, n, k);
    }
  }
  const edges = folded ? [-1, 0, 1] : [-1, 1];
  for (let k = 0; k < PAIRS; k++) for (const side of [-1, 1]) {
    const p = Math.min(1, (k + .5 + .34 * (rand() - .5) + side * .16) / PAIRS), own = rand();
    if (k % every !== every >> 1) continue;
    const u = PETIOLE + (1 - PETIOLE) * p;
    const length = (.46 + .54 * T.MathUtils.smoothstep(p, -.05, .32)) * (1 - .74 * p ** 2.3);
    let before = null;
    for (const v of rows) {
      if (v === 1) {
        const tip = vertex([u, 1, 0], [side, own, length, 0]);
        for (let e = 1; e < edges.length; e++) index.push(before[e - 1], tip, before[e]);
        break;
      }
      const w = joined ? .5 * every * (1 - PETIOLE) / PAIRS * (1.05 - .95 * Math.sqrt(v))
        : breadth * (.38 + .62 * T.MathUtils.smoothstep(v, 0, .20)) * (1 - v ** 2.2) * (.62 + .38 * length);
      const row = edges.map(e => vertex([u, v, e], [side, own, length, w]));
      if (before) for (let e = 1; e < edges.length; e++) index.push(before[e - 1], row[e - 1], before[e], before[e], row[e - 1], row[e]);
      before = row;
    }
  }
  return { position: new Float32Array(position), leaf: new Float32Array(leaf), index };
}

// From the lens outwards, then the two that only the sun sees. There leaflets
// join at the rachis and part towards their tips.
const TEMPLATES = {
  full: { every: 1, rows: [0, .12, .32, .56, .80, 1], folded: true, breadth: .0068, rings: 20, sides: 8 },
  half: { every: 1, rows: [0, .20, .50, .80, 1], folded: false, breadth: .0070, rings: 12, sides: 4 },
  mid: { every: 2, rows: [0, .24, .62, 1], folded: false, breadth: .0120, rings: 9, sides: 4 },
  light: { every: 3, rows: [0, .42, 1], folded: false, breadth: .0170, rings: 7, sides: 3 },
  shade: { every: 2, rows: [0, .30, 1], joined: true, rings: 7, sides: 3 },
  farShade: { every: 4, rows: [0, .40, 1], joined: true, rings: 4, sides: 3 },
};

const mix = (a, b, t) => a + (b - a) * t;
// Read a curve given as evenly spaced samples over a frond's life.
const over = (samples, t) => {
  const x = t * (samples.length - 1), i = Math.min(samples.length - 2, Math.floor(x));
  return mix(samples[i], samples[i + 1], x - i);
};

// One crown: fronds leave the heart in a golden-angle spiral, youngest first.
// Each one opens, arches, sinks below the horizon and at last hangs dry.
export function crown({ size, count, dead, seed }) {
  const rand = randomSource(seed), fronds = [], turn = rand() * 6.28;
  for (let i = 0; i < count; i++) {
    const age = i / (count - 1), gone = i >= count - dead;
    fronds.push({
      form: [
        turn + i * 2.39996 + (rand() - .5) * .36,
        gone ? -.92 - .22 * rand() : over([1.50, 1.12, .92, .66, .32, -.04, -.42], age) + (rand() - .5) * .24,
        gone ? .62 : over([.12, 1.15, 1.55, 1.75, 1.72, 1.45, 1.05], age) + (rand() - .5) * .40,
        size * (gone ? .74 : over([.46, .76, .93, 1, 1, .97, .92], age)) * (.92 + .16 * rand()),
      ],
      habit: [(rand() - .5) * .70, (rand() - .5) * (.5 + 1.5 * age), i === 0 ? .04 : Math.min(1, .55 + age * 3), gone ? .50 : .34 + .38 * age + .10 * rand()],
      tone: [age, gone ? 1 : 0, .15 + .7 * rand(), rand()],
    });
  }
  return fronds;
}

function frondGeometry(level) {
  const { position, leaf, index } = frondTemplate(TEMPLATES[level]);
  const geometry = new T.InstancedBufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(position, 3));
  // Three shades flat when this is missing; the shader works out the real one.
  geometry.setAttribute('normal', geometry.attributes.position);
  geometry.setAttribute('leaf', new T.BufferAttribute(leaf, 4));
  geometry.setIndex(index);
  return geometry;
}

const SLOTS = { seat: 4, form: 4, habit: 4, tone: 4, veil: 1 };
export const frondMesh = (level, { paint }, most) => swayingMesh(frondGeometry(level), paint, SLOTS, most);

// Write the crown of `tree` into the instances from `at` on; returns the next.
export function writeCrown({ attributes }, at, tree, veil = 1) {
  const { seat, form, habit, tone, veil: faint } = attributes, { top, phase } = tree;
  for (const frond of tree.crown) {
    seat.setXYZW(at, top.x, top.y, top.z, phase);
    form.set(frond.form, at * 4); habit.set(frond.habit, at * 4); tone.set(frond.tone, at * 4);
    faint?.setX(at, veil);
    at++;
  }
  return at;
}

export function frondShade(level, trees, { paint, shadow }, tile) {
  const geometry = frondGeometry(level), count = trees.reduce((sum, tree) => sum + tree.crown.length, 0);
  for (const name of ['seat', 'form', 'habit', 'tone']) geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(count * 4), 4));
  let at = 0;
  for (const tree of trees) at = writeCrown(geometry, at, tree);
  geometry.instanceCount = count;
  return shadeMesh(geometry, paint, shadow, tile);
}

export function frondMaterials(pigment) {
  const paint = growing(washMaterial(frondPaint, pigment, `
    varying vec4 vBlade, vTone;
    varying vec3 vAcross, vReach;
  `, true), 'frond', frondVertex);
  paint.vertexColors = false;
  // Half the least width of a blade, in half pixels.
  paint.defines = { ...paint.defines, EDGE: '1.1' };
  const compile = paint.onBeforeCompile;
  paint.onBeforeCompile = (shader, renderer) => {
    compile.call(paint, shader, renderer);
    // Turn the normal to the eye rather than trusting winding, and fold it at
    // the midrib so the crease stays crisp even on a flat blade, until the two
    // halves share a pixel.
    shader.fragmentShader = splice(shader.fragmentShader, '#include <normal_fragment_begin>', `
      vec3 normal = normalize(vNormal);
      if (vBlade.z < 1.5) normal = normalize(normal + vAcross * .46 * clamp(vBlade.z * 5., -1., 1.) * (1. - smoothstep(.5, 1.4, fwidth(vBlade.z))));
      if (dot(normal, vViewPosition) < 0.) normal = -normal;
      vec3 nonPerturbedNormal = normal;
    `);
  };
  return { paint, shadow: growingShadow('frond', frondVertex) };
}
