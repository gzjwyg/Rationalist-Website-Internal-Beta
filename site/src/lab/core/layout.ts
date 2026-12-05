// Where the core sits on screen. Shared by the 3D camera shift, the 2D fallback and the CSS.

export function isPortrait(w = innerWidth, h = innerHeight) {
  return w < 760 || w < h * 0.8;
}

/** Core centre as screen fractions, plus a camera distance multiplier. */
export function coreAnchor(panel: boolean, w = innerWidth, h = innerHeight): { x: number; y: number; zoom: number } {
  if (isPortrait(w, h)) return panel ? { x: 0.5, y: 0.2, zoom: 1.75 } : { x: 0.5, y: 0.38, zoom: 1.2 };
  return panel ? { x: 0.33, y: 0.45, zoom: 1.04 } : { x: 0.5, y: 0.43, zoom: 1 };
}
