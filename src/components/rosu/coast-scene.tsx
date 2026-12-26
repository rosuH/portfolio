"use client";

/**
 * Homepage backdrop: a draggable watercolour coast (three.js) with Jerry
 * sunbathing under the palms and an occasional sea breeze. three.js loads
 * only on the client, after first paint. `CoastTools` renders the camera
 * icons that sit in the top-right control row.
 */
import { useEffect, useRef, useState } from "react";
import { ICONS, PixelIcon } from "./pixel-icon";

type CoastApi = { reset(): void; setSceneOnly(solo: boolean): void };

// One coast per page; the tools in the top-right row talk to it here.
let coast: CoastApi | null = null;

export default function CoastScene() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const site = canvas.closest(".rosu-site");
    let mounted: { api: CoastApi; dispose(): void } | null = null;
    let cancelled = false;
    import("./coast/scene.js").then(({ mountCoast }) => {
      if (cancelled) return;
      mounted = mountCoast(canvas, {
        onReady: () => site?.setAttribute("data-coast", "ready"),
      });
      coast = mounted.api;
    });
    return () => {
      cancelled = true;
      mounted?.dispose();
      coast = null;
      site?.removeAttribute("data-coast");
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="rosu-coast"
        tabIndex={0}
        aria-label="3D coast. Drag or use the arrow keys to look around, double-click to reset the view."
      />
      <div className="rosu-coast-veil" aria-hidden />
    </>
  );
}

export function CoastTools() {
  const [sceneOnly, setSceneOnly] = useState(false);

  useEffect(() => {
    document.querySelector(".rosu-site")?.classList.toggle("scene-only", sceneOnly);
    document.body.style.overflow = sceneOnly ? "hidden" : "";
    coast?.setSceneOnly(sceneOnly);
    return () => {
      document.body.style.overflow = "";
    };
  }, [sceneOnly]);

  return (
    <>
      <button
        type="button"
        className="rosu-icon-btn rosu-coast-tool"
        aria-label="Hide page text"
        aria-pressed={sceneOnly}
        title={sceneOnly ? "Show text" : "Hide text"}
        onClick={() => setSceneOnly((solo) => !solo)}
      >
        <PixelIcon cells={sceneOnly ? ICONS.eyeClosed : ICONS.eyeOpen} />
      </button>
      <button
        type="button"
        className="rosu-icon-btn rosu-coast-tool"
        aria-label="Reset camera"
        title="Reset camera"
        onClick={() => coast?.reset()}
      >
        <PixelIcon cells={ICONS.reset} />
      </button>
    </>
  );
}
