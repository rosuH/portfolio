// Watercolour afternoon coast behind the homepage. Ported from the local
// preview in rosuH/rosuH (previews/coast). Only the painted style ships here.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createStage, sharpest } from './stage.js';
import { HOME, landY } from './world.js';

// Phones and small machines get fewer instances and a smaller shadow map.
// Everyone starts at full resolution and steps down if the GPU falls behind:
// first pixels, then shadows, then the lighter scene, then motion.
const modest = () => matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;

const IDLE = 1000 / 30; // the breeze needs no more; dragging runs at display rate
const SPEED = .62, TILT = [.25, Math.PI * .505];

// Picks the pixel ratio from the time the GPU needs to finish a frame. A fence
// is the honest measure: frame intervals also stretch when the page is busy or
// the browser throttles, and fewer pixels would help with neither. Begins at
// `start` and calls `spare` when `least` is reached and still not enough.
function createPacer(gl, signal, { least, start = Infinity, spare }) {
  let most = 0, ratio = 0, wait = 0, until = 0, calm = 0, patience = 5, short = 0;
  let climbed = false, fresh = true, pending = false, loads = [];
  // A slow machine draws few frames, and it is the one that needs help soon, so
  // every wait also ends after so many milliseconds.
  const pause = (frames, ms) => { wait = frames; until = performance.now() + ms; };
  const settle = (frames, ms) => { pause(frames, ms); loads = []; };
  const floor = () => Math.min(least, most);
  const snap = value => T.MathUtils.clamp(Math.round(value * 20) / 20, floor(), most);

  function judge(load) {
    loads.push(load);
    const middle = [...loads].sort((a, b) => a - b)[loads.length >> 1], from = ratio, dire = middle > 2;
    if (loads.length < (dire || fresh ? 3 : 7)) return;
    loads = []; fresh = false;
    if (middle > 1) {
      // Far off the mark, go straight to where the numbers say it should run.
      ratio = snap(ratio * T.MathUtils.clamp(Math.sqrt(.75 / middle), dire ? 0 : .7, .93));
      // A climb that failed doubles the wait before the next, so it cannot see-saw.
      if (climbed) patience = Math.min(patience * 2, 80);
      calm = 0; climbed = false;
      if (from > floor()) short = 0;
      else if (middle > 1.1 && ++short > (dire ? 2 : 3)) { short = 0; settle(20, 700); spare(); return; }
    } else {
      short = 0;
      if (ratio < most) {
        // With room to spare, go straight back, as on the way down.
        const next = middle * (most / ratio) ** 2 < .5 ? most : snap(ratio * 1.12);
        calm = middle * (next / ratio) ** 2 < .6 ? calm + 1 : 0;
        if (calm >= patience) { ratio = next; calm = 0; climbed = true; }
      }
    }
    if (ratio !== from) settle(20, 700);
  }

  return {
    // The ratio to draw at now; `limit` is the sharpest this screen can use.
    choose(limit) {
      // The first frames still build pipelines; let those pass unjudged.
      if (limit !== most) {
        most = limit; ratio = Math.min(limit, start); start = Infinity;
        calm = 0; patience = 5; climbed = false; fresh = true;
        settle(8, 600);
      }
      return ratio;
    },
    // Call after drawing, with the time this frame may take in milliseconds.
    watch(budget) {
      if (pending || (--wait > 0 && performance.now() < until)) return;
      pause(fresh ? 1 : 10, 350);
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), start = performance.now();
      if (!fence) return;
      gl.flush();
      pending = true;
      const batch = loads;
      setTimeout(function poll() {
        if (signal.aborted) { gl.deleteSync(fence); return; }
        const spent = performance.now() - start;
        if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && spent < 250) { setTimeout(poll, 2); return; }
        gl.deleteSync(fence);
        pending = false;
        if (batch === loads) judge(spent / budget);
      }, 2);
    },
  };
}

// True when opaque page content hides the whole canvas. The first point nearly
// always lands on the canvas itself, so this costs one hit test.
function covered(canvas) {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  for (const u of [.02, .5, .98]) for (const v of [.02, .5, .98]) {
    let above = document.elementFromPoint(left + u * width, top + v * height);
    for (; above && !above.contains(canvas); above = above.parentElement) {
      const { backgroundColor: paint, opacity } = getComputedStyle(above);
      if (opacity === '1' && paint !== 'transparent' && !/^rgba|\//.test(paint)) break;
    }
    if (!above || above.contains(canvas)) return false;
  }
  return true;
}

// Sessions on one canvas share its GL context, so each waits for the last to
// finish cleaning up. React StrictMode mounts twice in a row.
const turns = new WeakMap();

/**
 * Mount the scene on a canvas. The returned `api` does nothing until the scene
 * is ready. Call the returned `dispose` from React cleanup.
 */
export function mountCoast(canvas, { onReady, onError } = {}) {
  const idle = { reset() {}, setSceneOnly(on) { solo = on; } };
  const api = { ...idle }, mounted = new AbortController();
  let close = () => {}, solo = false, view = null, announced = false, tier = modest() ? 'low' : 'high';

  function open() {
    const session = new AbortController(), { signal } = session;
    close = () => session.abort();
    async function load(last) {
      await last;
      signal.throwIfAborted();
      play(await createStage(canvas, { tier, signal }), signal);
    }
    turns.set(canvas, load(turns.get(canvas)).catch(error => {
      if (signal.aborted) return;
      session.abort();
      console.error(error);
      onError?.(error);
    }));
  }

  function play(stage, signal) {
    if (signal.aborted) { stage.dispose(); return; }
    const { camera, renderer, quality } = stage, on = { signal };
    const controls = new OrbitControls(camera, canvas);
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    // What to give up, in this order, when fewer pixels do not help. The lighter
    // scene takes over on the same canvas, at the same view.
    const rest = () => { tired = true; controls.enableDamping = false; };
    const savings = tier === 'high'
      ? [() => stage.spare(1), () => { tier = 'low'; close(); open(); }]
      : [() => stage.spare(2), rest];
    const pacer = createPacer(renderer.getContext(), signal, { least: quality.leastRatio, start: view?.ratio, spare: () => savings.shift()?.() });
    // With no motion wanted, or none affordable, only input draws a frame.
    const resting = () => tired || still.matches;
    let tired = false, next = 0, last = 0, clock = view?.clock ?? 0, frames = 0, wide = 0, tall = 0;
    let moved = true, resized = true, inView = true, hidden = false, lookout = 0;

    controls.enablePan = false;
    controls.minDistance = 5.2; controls.maxDistance = 28;
    // Behind the page text a finger is there to scroll, but the first moves of
    // every swipe reach the controls before the browser claims it. Hold the tilt
    // then, and do not turn until the finger clearly pulls sideways.
    let finger = null, tabbed = canvas.matches('.tabbed:focus');
    // The page draws its focus ring by this class.
    const tab = on => { tabbed = on; canvas.classList.toggle('tabbed', on); };
    function hold(event) {
      finger = event && { x: event.clientX, y: event.clientY };
      const phi = controls.getPolarAngle();
      [controls.minPolarAngle, controls.maxPolarAngle] = event ? [phi, phi] : TILT;
      controls.rotateSpeed = event ? 0 : SPEED;
    }
    function place(position, target) {
      hold(null);
      // Without damping, update() spends what is left of a glide.
      controls.enableDamping = false; controls.update();
      camera.position.set(...position); controls.target.set(...target);
      controls.update();
      controls.enableDamping = !resting();
    }
    const reset = () => place(HOME.position, HOME.target);

    function draw(now) {
      if (resized) {
        ({ clientWidth: wide, clientHeight: tall } = canvas);
        if (!wide || !tall) return;
        stage.resize(wide, tall, pacer.choose(sharpest(quality, wide, tall)));
        resized = false;
      }
      if (last && !resting()) clock += Math.min((now - last) / 1000, .12);
      stage.animate(clock);
      camera.position.y = Math.max(camera.position.y, landY(camera.position.x, camera.position.z) + .6, .53);
      camera.lookAt(controls.target);
      stage.render();
      pacer.watch(moved ? 18 : 26);
      last = now; moved = false;
    }
    function frame(now) {
      next = 0;
      if (++frames % 60 === 0) look();
      if (!awake()) return;
      // Same glide at any refresh rate. A camera that moves fires 'change'.
      if (controls.enableDamping) {
        controls.dampingFactor = 1 - Math.exp(-Math.min(now - last, 50) / 80);
        controls.update();
      }
      if (pacer.choose(sharpest(quality, wide, tall)) !== renderer.getPixelRatio()) resized = true;
      // Ticks jitter by a millisecond or two; without slack 30 fps drops to 20.
      if (moved || resized || (!resting() && now - last > IDLE - 4)) draw(now);
      if (!resting()) wake();
    }
    const awake = () => inView && !hidden && !document.hidden && !signal.aborted;
    function wake() { if (!next && awake()) next = requestAnimationFrame(frame); }
    // Covered pages have no event for it, so look about once a second, and
    // while covered keep only this slow timer.
    function look() {
      clearTimeout(lookout);
      hidden = inView && !document.hidden && covered(canvas);
      if (hidden) lookout = setTimeout(look, 500);
      else wake();
    }
    // All input lands here and shares the next frame, so nothing draws twice.
    function invalidate() { moved = true; wake(); }

    const sizes = new ResizeObserver(() => {
      if (canvas.clientWidth !== wide || canvas.clientHeight !== tall) { resized = true; wake(); }
    });
    const sight = new IntersectionObserver(entries => { inView = entries.at(-1).isIntersecting; look(); });
    signal.addEventListener('abort', () => {
      view = { position: camera.position.toArray(), target: controls.target.toArray(), clock, ratio: renderer.getPixelRatio() };
      Object.assign(api, idle);
      cancelAnimationFrame(next); clearTimeout(lookout);
      sizes.disconnect(); sight.disconnect();
      controls.dispose(); stage.dispose();
    });

    api.reset = reset;
    api.setSceneOnly = on => {
      solo = on;
      controls.enableZoom = solo;
      canvas.style.touchAction = solo ? 'none' : 'pan-y pinch-zoom';
      hold(null);
    };
    api.setSceneOnly(solo);
    if (view) place(view.position, view.target); else reset();

    controls.addEventListener('change', invalidate);
    // Ahead of the controls' own listeners.
    const early = { signal, capture: true };
    canvas.addEventListener('pointerdown', e => { tab(false); hold(!solo && e.pointerType === 'touch' ? e : null); }, early);
    canvas.addEventListener('pointermove', e => {
      if (!finger) return;
      const x = Math.abs(e.clientX - finger.x), y = Math.abs(e.clientY - finger.y);
      if (x > 10 && x > 1.5 * y) { finger = null; controls.rotateSpeed = SPEED; }
    }, early);
    canvas.addEventListener('dblclick', reset, on);
    // Ask at once: the first key pressed would make any focus look like a keyboard's.
    canvas.addEventListener('focus', () => tab(canvas.matches(':focus-visible')), on);
    canvas.addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // Dragging leaves the canvas focused. Under the page text the keys that
      // scroll stay with the page, unless someone tabbed here to use them.
      if (!solo && !tabbed && ['ArrowUp', 'ArrowDown', 'Home'].includes(e.key)) return;
      if (e.key === 'Home') { e.preventDefault(); reset(); return; }
      const delta = { ArrowLeft: [-.10, 0], ArrowRight: [.10, 0], ArrowUp: [0, -.06], ArrowDown: [0, .06] }[e.key];
      if (!delta) return;
      e.preventDefault();
      hold(null);
      // Goes through the same glide as a drag, or one step where motion is off.
      if (delta[0]) controls.rotateLeft(-delta[0]); else controls.rotateUp(-delta[1]);
      invalidate();
    }, on);
    document.addEventListener('visibilitychange', () => {
      // The machine may have been busy with something else. Let the breeze try again.
      if (tired && !document.hidden) { tired = false; controls.enableDamping = !resting(); savings.push(rest); }
      invalidate();
    }, on);
    still.addEventListener('change', () => { controls.enableDamping = !resting(); invalidate(); }, on);

    draw(performance.now());
    canvas.style.visibility = '';
    sizes.observe(canvas); sight.observe(canvas);
    wake();
    if (!announced) { announced = true; onReady?.(); }
  }

  // A lost context takes every buffer and baked texture with it, so rebuild from
  // scratch and return to the same view. Browsers paint a canvas without context
  // white, so let the page's paper show meanwhile.
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); canvas.style.visibility = 'hidden'; close(); }, { signal: mounted.signal });
  canvas.addEventListener('webglcontextrestored', open, { signal: mounted.signal });
  open();

  return {
    api,
    dispose() { mounted.abort(); close(); },
  };
}
