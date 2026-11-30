"use client";

/**
 * Background music toggle, sitting beside the theme toggle in the same
 * 16×16 pixel style. Plays by default; if the browser blocks audible
 * autoplay, the first click, tap, drag or key press anywhere starts it.
 */
import { useEffect, useRef } from "react";
import { ICONS, PixelIcon } from "./pixel-icon";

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
      <button ref={buttonRef} id="music" type="button" className="rosu-icon-btn rosu-music-btn" aria-label="Background music" aria-pressed="false" title="Play music">
        <PixelIcon className="icon-on" cells={ICONS.soundOn} />
        <PixelIcon className="icon-off" cells={ICONS.soundOff} />
      </button>
      <audio ref={audioRef} preload="auto" />
      <span ref={statusRef} className="sr-only" role="status" />
    </>
  );
}
