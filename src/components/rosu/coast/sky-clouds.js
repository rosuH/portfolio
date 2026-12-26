// Where the clouds stand and what they are built of. Angles are degrees:
// azimuth runs clockwise from +x, so it grows to the right; elevation up.
// The home view spans -98..-20 and sees no higher than 17; orbits reach 28.
import { randomSource } from './world.js';

// [azimuth, elevation of the base, height, haze 0..1, seed, towers]
// A tower is [offset, height, half width] in units of the cloud's height.
const CUMULUS = [
  // Home: one tall cloud right of the palm, its shoulder falling to the left.
  // The far left stays open for the page copy.
  [-34, 3.3, 9.4, .04, 11, [[.05, 1, .60], [.82, .62, .50], [-.72, .66, .58], [-1.50, .37, .60], [1.55, .34, .5], [-2.25, .17, .5]]],
  [-49.5, 13.6, 2.1, .12, 8, [[0, .8, 1.1], [1.6, 1, .95], [2.9, .5, .8]]],
  [-70, 2.0, 2.5, .30, 97, [[.2, 1, .8], [-1.0, .62, .8], [1.4, .50, .9], [-2.3, .34, .8], [2.7, .26, .7]]],
  // Towards the sun: a low bank with glowing rims.
  [13, 3.6, 8.4, .08, 23, [[-.1, 1, .7], [1.05, .74, .62], [-1.15, .58, .7], [2.0, .42, .6], [-2.1, .30, .6]]],
  [52, 9.5, 3.4, .14, 31, [[0, 1, 1.1], [-1.5, .55, .9]]],
  // A tower over the southern headland.
  [84, 3.6, 14.5, .05, 46, [[0, 1, .50], [-.52, .72, .42], [.54, .58, .50], [1.10, .30, .46], [-1.05, .34, .42]]],
  [122, 13, 3.6, .12, 47, [[0, 1, 1.0], [1.3, .7, .9], [-1.2, .5, .7]]],
  // Front lit, opposite the sun.
  [161, 3.4, 11.5, .06, 61, [[0, 1, .62], [-.9, .74, .6], [.85, .56, .55], [-1.75, .42, .6], [1.6, .30, .5]]],
  [-148, 4.6, 8.6, .08, 63, [[-.15, 1, .62], [.62, .66, .52], [-.86, .56, .5], [1.35, .32, .5], [-1.5, .26, .45]]],
  [-172, 19, 2.6, .16, 71, [[0, 1, 1.2], [1.6, .6, .9]]],
  [-120, 9.6, 3.2, .15, 73, [[0, 1, 1.0], [-1.4, .62, .9]]],
  [30, 20, 2.4, .16, 79, [[0, 1, 1.2], [-1.6, .7, .9]]],
];

export function composeClouds() {
  const lobes = [], clouds = [], rand = randomSource(5150);
  // Rows of small clouds, lower, flatter and paler with distance.
  const rows = [];
  for (let i = 0; i < 40; i++) {
    const near = rand() ** 1.6, towers = [];
    for (let x = -1.2 - 1.6 * rand(), end = -x * (.6 + .8 * rand()); x < end; x += .8 + .7 * rand()) towers.push([x, .35 + .65 * rand(), .7 + .6 * rand()]);
    rows.push([(i + .9 * rand()) * 9 - 180, 1.5 + 2.9 * near, .75 + 1.5 * near * rand() + .4 * rand(), .50 - .28 * near, 100 + i, towers]);
  }
  rows.sort((a, b) => a[1] - b[1]);
  for (const [azimuth, base, size, haze, seed, towers] of [...rows, ...CUMULUS]) {
    const first = lobes.length / 4;
    heap(lobes, randomSource(seed * 7919), towers, size > 6);
    const half = Math.max(...towers.map(([x, , w]) => Math.abs(x) + w)) + .3;
    clouds.push({ azimuth, base, size, haze, seed, half, first, count: lobes.length / 4 - first });
  }
  return { lobes, clouds };
}

// Big lobes stack up each tower, middling ones bud along its outline and over
// its face, and small ones crowd some stretches of the outline while others
// stay one long curve. A lobe is x, y, radius and depth towards the eye.
function heap(lobes, rand, towers, large) {
  const spread = n => (rand() - .5) * n;
  for (const [x, height, width] of towers) {
    const body = Math.min(width, height * .62);
    const outline = (a, r, inset) => lobes.push(x + Math.cos(a) * Math.max(0, width - r * inset),
      Math.sin(a) ** 1.1 * Math.max(.02, height - r * inset), r, spread(.3) * body);
    // The foot runs flat from tower to tower.
    for (const side of [-.75, 0, .75]) lobes.push(x + (side + spread(.2)) * width, body * .2, body * (.42 + .1 * rand()), .1 * body);
    for (let i = 0; i < 4; i++) {
      const u = i / 3, r = body * (1 - .34 * u);
      lobes.push(x + spread(.3) * width + (width - body) * (i % 2 ? .6 : -.6) * (1 - u), r * .42 + (height - r * 1.42) * u, r, -.1 * u);
    }
    for (let i = 0; i < 7; i++) outline(.16 + (Math.PI - .32) * (i + .7 * rand()) / 6.7, body * (.30 + .24 * rand()), .85);
    if (!large) continue;
    for (let i = 0; i < 4; i++) {
      const r = body * (.26 + .26 * rand()), u = rand();
      lobes.push(x + spread(1.5) * width * (1 - .5 * u), r * .7 + height * (.08 + .52 * u), r, body * (.80 - .4 * u));
    }
    const start = .5 + rand() * 1.2;
    for (let i = 0; i < 7; i++) outline(Math.min(2.9, start + i * .20), body * (.12 + .15 * rand()), .72);
  }
}
