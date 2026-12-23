/** ONE CLOCK for the game, the pretend game server, the site and the collector: simulated now = base + (real now - realBase) * speed. Speed 0 is paused. */
export const MAX_SPEED = 86400;
export function makeClock(c = {}) {
  const real = globalThis.__realDateNow ?? Date.now.bind(Date);
  let v = { base: c.base ?? real(), realBase: real(), speed: c.speed ?? 1 };
  const now = () => v.base + (real() - v.realBase) * v.speed;
  return {
    now, get: () => ({ ...v }),
    speed(x) { v = { base: now(), realBase: real(), speed: Math.min(MAX_SPEED, Math.max(0, +x || 0)) }; },
    set(ms) { if (!Number.isFinite(ms)) throw new Error('bad time'); v = { ...v, base: ms, realBase: real() }; },
  };
}
