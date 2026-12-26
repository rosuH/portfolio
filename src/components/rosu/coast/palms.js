// Two palms frame the composition; fifteen more recede along the beach. Leaf
// geometry is in palm-frond.js, trunks and nuts in palm-trunk.js.
import * as T from 'three';
import { crown, frondMaterials, frondMesh, frondShade, writeCrown } from './palm-frond.js';
import { palmKind, trunkMaterials, trunkMesh, trunkShade, writeTrunk } from './palm-trunk.js';
import { focus, lens } from './wind.js';
import { PALMS, landY, randomSource } from './world.js';

// Metres from the lens to the crown at which a coarser level takes over. The
// home view stands 16 m from the nearest crown. Phones do without the first.
const LEVELS = [
  { until: 11, frond: 'full', trunk: 'fine' },
  { until: 25, frond: 'half', trunk: 'plain' },
  { until: 40, frond: 'mid', trunk: 'plain' },
  { until: Infinity, frond: 'light', trunk: 'far' },
];

// Three calls `update(camera)` on an LOD while it collects what to draw, for
// every view and before the shadow pass: the right moment to pick trees.
class Grove extends T.LOD {
  constructor(renderer, trees, fronds, trunks) {
    super();
    Object.assign(this, { renderer, trees, fronds, trunks });
    this.name = 'palms';
    this.view = new T.Matrix4(); this.last = new T.Matrix4().set(...Array(16).fill(0));
    this.frustum = new T.Frustum(); this.ball = new T.Sphere(); this.near = new T.Vector3();
    this.all = [...new Set([...fronds, ...trunks.flat()])];
    this.add(...this.all);
  }
  update(camera) {
    const { renderer, trees, view, last, frustum, ball, near } = this, eye = lens.eye.value;
    focus(renderer, camera);
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (view.equals(last)) return;
    last.copy(view);
    frustum.setFromProjectionMatrix(view);
    let changed = false;
    for (const tree of trees) {
      const { top, reach, stem, was, limits } = tree, away = eye.distanceTo(top);
      const leafy = frustum.intersectsSphere(ball.set(top, reach * 1.15)), woody = leafy || frustum.intersectsSphere(tree.ball);
      // A little slack, so a camera resting on a limit does not flip levels.
      let level = 0;
      while (away > limits[level] * (level < was.level ? .94 : 1)) level++;
      // Fade the whole tree before its crown or trunk can fill the lens.
      stem.closestPointToPoint(eye, true, near);
      const veil = T.MathUtils.smoothstep(away / reach, .45, .92) * T.MathUtils.smoothstep(near.distanceTo(eye), .5, 1.5);
      if (level !== was.level || leafy !== was.leafy || woody !== was.woody || veil !== was.veil) {
        Object.assign(was, { level, leafy, woody, veil }); changed = true;
      }
    }
    if (changed) this.fill();
  }
  fill() {
    const { trees, fronds, trunks, all } = this;
    for (const mesh of all) { mesh.geometry.instanceCount = 0; mesh.fading = false; }
    for (const tree of trees) {
      const { level, leafy, woody, veil } = tree.was;
      if (!veil) continue;
      const leaf = fronds[level], wood = trunks[tree.kind][level];
      if (leafy) leaf.geometry.instanceCount = writeCrown(leaf.geometry, leaf.geometry.instanceCount, tree, veil);
      if (woody) writeTrunk(wood.geometry, wood.geometry.instanceCount++, tree, veil);
      if (veil < 1) leaf.fading = wood.fading = true;
    }
    for (const mesh of all) {
      mesh.visible = mesh.geometry.instanceCount > 0;
      for (const slot of Object.values(mesh.geometry.attributes)) if (slot.isInstancedBufferAttribute) slot.needsUpdate = mesh.visible;
    }
  }
}

export function buildPalms({ renderer, pigment, quality, boxes }) {
  const rand = randomSource(733), rich = quality.tier === 'high';
  const kinds = [
    palmKind({ seed: 188, height: 6.25, leanX: -.65, leanZ: -2.10, bunches: 4 }),
    palmKind({ seed: 340, height: 4.85, leanX: .51, leanZ: -1.21, bunches: 4 }),
    palmKind({ seed: 874, height: 5.75, leanX: .34, leanZ: -1.1, bunches: 3 }),
  ];
  const TALL = 0, SHORT = 1, DISTANT = 2, trees = [];
  function plant(kind, x, z, bearing, scale, leaves) {
    const { top, height } = kinds[kind], y = landY(x, z) - .05, seed = 5200 + trees.length * 97, phase = rand() * 6.28;
    const foot = new T.Vector3(x, y, z), head = top.clone().applyAxisAngle(T.Object3D.DEFAULT_UP, bearing).multiplyScalar(scale).add(foot);
    trees.push({
      kind, x, y, z, bearing, scale, phase, top: head, reach: leaves.size, crown: crown({ seed, ...leaves }),
      stem: new T.Line3(foot, head), ball: new T.Sphere(foot.clone().lerp(head, .5), height * scale * .5 + .5), was: { level: 0 },
    });
  }
  plant(TALL, ...PALMS[0], 0, 1, { size: 3.75, count: 28, dead: 2 });
  plant(SHORT, ...PALMS[1], -.50, 1, { size: 3.45, count: 27, dead: 1 });
  // The default orbit is 17.3 m wide. No crown may touch that circle, or the
  // lens would drive through it.
  for (const [x, z, bearing, scale] of [
    [-41, 25, .90, .94], [-35, 18.5, -.34, .79], [-27, 14.2, .71, .87], [-23, 12.8, -.37, .96], [25, 1.8, .50, .88],
    [23, 6.9, .92, .69], [32, 5, 1.06, .69], [35, 3.6, .75, .81], [41, 3.6, -.70, .81], [46, 5.4, 1.22, .71],
    [-34, 33.4, 3.90, 1.03], [-18, 26, 1.40, .99], [8, 23.6, 2.06, 1.06], [24, 19.9, 4.92, 1.07], [39, 18.9, 1.91, .92],
  ]) plant(DISTANT, x, z, bearing, scale, { size: 3.35 * scale, count: rich ? 20 : 17, dead: 1 });

  const leaf = frondMaterials(pigment), wood = trunkMaterials(pigment);
  const grown = trees.reduce((sum, tree) => sum + tree.crown.length, 0);
  const levels = rich ? LEVELS : LEVELS.slice(1), fronds = levels.map(({ frond }) => frondMesh(frond, leaf, grown));
  const trunks = kinds.map((kind, k) => {
    const most = trees.filter(tree => tree.kind === k).length, made = {};
    return levels.map(({ trunk }) => made[trunk] ??= trunkMesh(kind, trunk, wood, most));
  });
  // The two near palms are always in sight, so they keep their half-size leaves
  // over the whole orbit, however far out: a switch there would show.
  trees.forEach((tree, i) => { tree.limits = levels.map(({ until, frond }) => i < PALMS.length && frond === 'half' ? 38 : until); });
  const grove = new Grove(renderer, trees, fronds, trunks);

  // Each shadow box gets casters of its own, and only trees that reach into it.
  boxes.forEach((tile, i) => {
    const caught = trees.filter(tree => tile.reaches(tree.top, tree.reach + .6) || tile.reaches(tree.ball.center, tree.ball.radius));
    grove.add(frondShade(i ? 'farShade' : 'shade', caught, leaf, tile));
    kinds.forEach((kind, k) => {
      const some = caught.filter(tree => tree.kind === k);
      if (some.length) grove.add(trunkShade(kind, some, wood, tile));
    });
  });
  return { object: grove };
}
