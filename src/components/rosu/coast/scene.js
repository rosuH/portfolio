// Watercolour afternoon coast behind the homepage. Ported from the local
// preview in rosuH/rosuH (previews/coast). Only the painted style ships here.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildLandscape, landY } from './landscape.js';
import { loadWatercolor, paperRenderer } from './watercolor.js';

/**
 * Mount the scene on a canvas. Resolves to controls, or null if disposed
 * before loading finished. Call the returned `dispose` from React cleanup.
 */
export function mountCoast(canvas, { onReady, onError } = {}) {
  let disposed = false;
  const cleanups = [];
  const api = { reset() {}, setSceneOnly() {} };

  (async () => {
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    cleanups.push(() => renderer.dispose());
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    const scene = new T.Scene(), camera = new T.PerspectiveCamera(54, 1, .12, 1100);
    const controls = new OrbitControls(camera, canvas);
    cleanups.push(() => controls.dispose());
    controls.enablePan = false; controls.enableZoom = false; controls.rotateSpeed = .62;
    controls.minDistance = 5.2; controls.maxDistance = 28;
    controls.minPolarAngle = .25; controls.maxPolarAngle = Math.PI * .505;
    canvas.style.touchAction = 'pan-y';
    function reset() {
      camera.position.set(-5.98, 5.69, 17.0);
      controls.target.set(2.88, 2.62, 2.45);
      controls.update();
    }
    reset();

    const paints = await loadWatercolor();
    if (disposed) return;
    const renderScene = paperRenderer(renderer, scene, camera, paints.pigment);
    const animate = await buildLandscape(scene, renderer, paints);
    if (disposed) return;

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let next = 0, previous = 0, elapsed = 0;
    function draw() {
      camera.position.y = Math.max(camera.position.y, landY(camera.position.x, camera.position.z) + .6, .53);
      camera.lookAt(controls.target);
      renderScene();
    }
    function frame(now) {
      if (!previous || now - previous >= 1000 / 30) {
        elapsed += previous ? Math.min((now - previous) / 1000, .12) : 0; previous = now;
        animate(elapsed); draw();
      }
      next = requestAnimationFrame(frame);
    }
    function schedule() {
      cancelAnimationFrame(next); previous = 0;
      if (document.hidden || disposed) return;
      if (!reduced.matches) next = requestAnimationFrame(frame);
      else draw();
    }
    controls.addEventListener('change', draw);
    function size() {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix(); draw();
    }
    const observer = new ResizeObserver(size);
    observer.observe(canvas); size();
    canvas.addEventListener('dblclick', reset);
    function onKey(e) {
      if (e.key === 'Home') { e.preventDefault(); reset(); return; }
      const delta = { ArrowLeft: [-.10, 0], ArrowRight: [.10, 0], ArrowUp: [0, -.06], ArrowDown: [0, .06] }[e.key];
      if (!delta) return;
      e.preventDefault();
      const offset = new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      offset.theta += delta[0]; offset.phi = T.MathUtils.clamp(offset.phi + delta[1], controls.minPolarAngle, controls.maxPolarAngle);
      camera.position.setFromSpherical(offset).add(controls.target); controls.update();
    }
    canvas.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', schedule);
    reduced.addEventListener('change', schedule);
    cleanups.push(() => {
      cancelAnimationFrame(next);
      observer.disconnect();
      canvas.removeEventListener('dblclick', reset);
      canvas.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', schedule);
      reduced.removeEventListener('change', schedule);
      scene.traverse(object => {
        object.geometry?.dispose();
        for (const material of [object.material].flat()) material?.dispose();
      });
    });

    api.reset = reset;
    api.setSceneOnly = solo => {
      controls.enableZoom = solo;
      canvas.style.touchAction = solo ? 'none' : 'pan-y';
    };
    animate(0); schedule();
    onReady?.();
  })().catch(error => {
    if (disposed) return;
    console.error(error);
    onError?.(error);
  });

  return {
    api,
    dispose() {
      disposed = true;
      for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    },
  };
}
