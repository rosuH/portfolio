/**
 * 16×16 pixel icon in the theme toggle's style: each cell is a 2×2 block on
 * an 8×8 grid, drawn with crisp edges.
 */
export function PixelIcon({ cells, className }: { cells: number[][]; className?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges" aria-hidden>
      {cells.map(([x, y]) => <rect key={`${x}-${y}`} x={x * 2} y={y * 2} width="2" height="2" />)}
    </svg>
  );
}

const SPEAKER = [[0, 3], [0, 4], [1, 3], [1, 4], [2, 2], [2, 3], [2, 4], [2, 5], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6]];

export const ICONS = {
  soundOn: [...SPEAKER, [5, 3], [5, 4], [6, 1], [7, 2], [7, 3], [7, 4], [7, 5], [6, 6]],
  soundOff: [...SPEAKER, [4, 2], [7, 2], [5, 3], [6, 3], [5, 4], [6, 4], [4, 5], [7, 5]],
  // Open eye: copy visible. Closed eye with lashes: scene only.
  eyeOpen: [[2, 1], [3, 1], [4, 1], [5, 1], [1, 2], [6, 2], [0, 3], [3, 3], [4, 3], [7, 3], [0, 4], [3, 4], [4, 4], [7, 4], [1, 5], [6, 5], [2, 6], [3, 6], [4, 6], [5, 6]],
  eyeClosed: [[0, 3], [7, 3], [1, 4], [2, 4], [3, 4], [4, 4], [5, 4], [6, 4], [1, 5], [3, 5], [4, 5], [6, 5], [1, 6], [6, 6]],
  // House: back to the home view (the Home key does the same).
  reset: [[3, 0], [4, 0], [2, 1], [5, 1], [1, 2], [6, 2], [0, 3], [7, 3], [1, 3], [6, 3], [1, 4], [6, 4], [1, 5], [6, 5], [1, 6], [6, 6], [3, 5], [4, 5], [3, 6], [4, 6], [1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
};
