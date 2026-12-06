/**
 * THE PAGE IS LEAVING (6 Dec 2026, QA finding (d) of 6ac8313ac): the stores that keep a change for a debounce before they
 * PUT it (prefs 2 s, the typed starting TE 2 s, the tracker's ticks 10 s) lost it when the page closed or reloaded inside the
 * wait: no PUT, and nothing retried it. `onPageLeave` calls its callbacks at `pagehide` and when the page becomes hidden
 * (`visibilitychange`: the mobile browsers, iOS above all, do not always fire pagehide), so each store sends what waits, with
 * keepalive, at once. One pair of listeners for all of them; a throwing callback does not stop the rest.
 */
const callbacks = new Set<() => void>();
let installed = false;

/** Specs, and the two listeners: run every callback. */
export function pageLeft(): void {
  for (const cb of [...callbacks]) {
    try {
      cb();
    } catch {
      // quiet: the others still go
    }
  }
}

function install(): void {
  if (installed) return;
  installed = true;
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('pagehide', pageLeft);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function')
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') pageLeft();
    });
}

/** Call `cb` whenever the page is left (hidden or hidden for good); the returned function stops it. */
export function onPageLeave(cb: () => void): () => void {
  install();
  callbacks.add(cb);
  return () => void callbacks.delete(cb);
}
