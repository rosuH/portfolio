"use client";

/**
 * Background music toggle, sitting beside the theme toggle in the same
 * 16×16 pixel style. Plays by default; if the browser blocks audible
 * autoplay, the first click, tap, drag or key press anywhere starts it.
 */
import { useEffect, useRef } from "react";

const SPEAKER = [[0, 3], [0, 4], [1, 3], [1, 4], [2, 2], [2, 3], [2, 4], [2, 5], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6]];
const WAVES = [[5, 3], [5, 4], [6, 1], [7, 2], [7, 3], [7, 4], [7, 5], [6, 6]];
const CROSS = [[4, 2], [7, 2], [5, 3], [6, 3], [5, 4], [6, 4], [4, 5], [7, 5]];

function PixelIcon({ cells, className }: { cells: number[][]; className: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges" aria-hidden>
      {cells.map(([x, y]) => <rect key={`${x}-${y}`} x={x * 2} y={y * 2} width="2" height="2" />)}
    </svg>
  );
}

export default function CoastMusic() {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const statusRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const audio = audioRef.current, button = buttonRef.current, status = statusRef.current;
    if (!audio || !button || !status) return;
    let player: { dispose(): void } | null = null;
    let cancelled = false;
    import("./coast/music.js").then(({ musicPlayer }) => {
      if (!cancelled) player = musicPlayer({ audio, button, status, root: document });
    });
    return () => {
      cancelled = true;
      player?.dispose();
    };
  }, []);

  return (
    <>
      <button ref={buttonRef} id="music" type="button" className="rosu-music-btn" aria-label="Background music" aria-pressed="false" title="Play music">
        <PixelIcon className="icon-on" cells={[...SPEAKER, ...WAVES]} />
        <PixelIcon className="icon-off" cells={[...SPEAKER, ...CROSS]} />
      </button>
      <audio ref={audioRef} preload="auto" />
      <span ref={statusRef} className="sr-only" role="status" />
    </>
  );
}
