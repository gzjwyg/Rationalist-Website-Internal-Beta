// Frame pacing for the lab's render loops: at most 60 frames a second while the visitor interacts
// (high-refresh screens would otherwise draw 90–120), and 30 once nothing has happened for a few
// seconds. Motion is driven by elapsed time, so pacing changes smoothness, not speed.
//
//   const pace = pacer(() => playing);   // optional: self-driven animation counts as activity
//   function frame(now) { requestAnimationFrame(frame); if (!pace(now)) return; … }
//
// While idle the gaps between frames are deliberate, so tier probes skip those frames (pace.idle).

const IDLE_AFTER_MS = 5000;
const ACTIVE_FPS = 60;
const IDLE_FPS = 30;

let lastInput = performance.now();
const poke = () => (lastInput = performance.now());
for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'])
  addEventListener(type, poke, { capture: true, passive: true });

export interface Pacer {
  (now: number): boolean;
  readonly idle: boolean;
}

export function pacer(busy: () => boolean = () => false): Pacer {
  let last = -Infinity;
  let idle = false;
  const pace = (now: number) => {
    idle = now - lastInput > IDLE_AFTER_MS && !busy();
    if (now - last < 1000 / (idle ? IDLE_FPS : ACTIVE_FPS) - 2) return false;
    last = now;
    return true;
  };
  return Object.defineProperty(pace, 'idle', { get: () => idle }) as Pacer;
}
