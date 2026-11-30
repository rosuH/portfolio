"use client";

/**
 * Homepage backdrop: a draggable watercolour coast (three.js) with Jerry
 * sunbathing under the palms, an occasional sea breeze, plus the camera
 * tools. three.js loads only on the client, after first paint.
 */
import { useEffect, useRef, useState } from "react";

type CoastApi = { reset(): void; setSceneOnly(solo: boolean): void };

export default function CoastScene() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const apiRef = useRef<CoastApi | null>(null);
  const [failed, setFailed] = useState(false);
  const [sceneOnly, setSceneOnly] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let mounted: { api: CoastApi; dispose(): void } | null = null;
    let cancelled = false;
    import("./coast/scene.js").then(({ mountCoast }) => {
      if (cancelled) return;
      mounted = mountCoast(canvas, {
        onReady: () => canvas.closest(".rosu-site")?.setAttribute("data-coast", "ready"),
        onError: () => setFailed(true),
      });
      apiRef.current = mounted.api;
    }, () => setFailed(true));
    return () => {
      cancelled = true;
      mounted?.dispose();
      apiRef.current = null;
    };
  }, []);

  useEffect(() => {
    const site = canvasRef.current?.closest(".rosu-site");
    site?.classList.toggle("scene-only", sceneOnly);
    document.body.style.overflow = sceneOnly ? "hidden" : "";
    apiRef.current?.setSceneOnly(sceneOnly);
    if (sceneOnly) window.scrollTo(0, 0);
  }, [sceneOnly]);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="rosu-coast"
        tabIndex={0}
        aria-label="三维海岸。拖动或按方向键环绕，双击回到默认机位。"
      />
      <div className="rosu-coast-veil" aria-hidden />
      {!failed && (
        <div className="rosu-camera-tools" lang="zh-CN">
          <button
            type="button"
            aria-pressed={sceneOnly}
            title="隐藏或显示首页内容"
            onClick={() => setSceneOnly((solo) => !solo)}
          >
            {sceneOnly ? "显示文字" : "隐藏文字"}
          </button>
          <button type="button" title="恢复默认机位" onClick={() => apiRef.current?.reset()}>
            复位
          </button>
        </div>
      )}
    </>
  );
}
