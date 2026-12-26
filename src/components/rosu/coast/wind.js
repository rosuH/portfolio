import * as T from 'three';
import { randomSource } from './world.js';

const ease = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

// A light onshore breeze with occasional gusts. Each gust swells over about a
// second, holds briefly, then dies away slowly. Calm spells last 6–18 s.
export function createBreeze(seed = 7, first = 3.5) {
  const rand = randomSource(seed), gusts = [];
  let next = first;
  function extend(t) {
    while (next < t + 30) {
      const gust = { start: next, rise: 1 + rand() * .8, hold: .8 + rand() * 2.2, fall: 2.6 + rand() * 2.4, peak: .6 + rand() * .4 };
      gusts.push(gust);
      next += gust.rise + gust.hold + gust.fall + 6 + rand() * 12;
    }
  }
  function gustAt(t) {
    extend(t);
    let level = 0;
    for (const { start, rise, hold, fall, peak } of gusts) {
      if (t < start) break;
      const e = t - start;
      const shape = e < rise ? ease(e / rise) : 1 - ease((e - rise - hold) / fall);
      level = Math.max(level, shape * peak);
    }
    return level * (.86 + .14 * Math.sin(t * 2.1) * Math.sin(t * .73 + 1));
  }
  // Onshore and slanting along the beach, so the default camera sees the
  // fronds stream sideways. The angle drifts a little over minutes.
  const directionAt = t => { const a = .72 + .16 * Math.sin(t * .043); return [Math.sin(a), Math.cos(a)]; };
  return { gustAt, directionAt };
}

// The camera as the plants see it: `pixel` is the size in metres of one screen
// pixel at one metre.
export const lens = { eye: { value: new T.Vector3() }, pixel: { value: .001 } };
const size = new T.Vector2();
export function focus(renderer, camera) {
  renderer.getDrawingBufferSize(size);
  lens.pixel.value = 2 / (camera.projectionMatrix.elements[5] * size.y);
  lens.eye.value.setFromMatrixPosition(camera.matrixWorld);
}

export const windUniforms = {
  windTime: { value: 0 },
  windGust: { value: 0 },
  windDir: { value: new T.Vector3(0, 0, 1) },
};

export function updateWind(breeze, t) {
  const [x, z] = breeze.directionAt(t);
  windUniforms.windTime.value = t;
  windUniforms.windGust.value = breeze.gustAt(t);
  windUniforms.windDir.value.set(x, 0, z);
}
