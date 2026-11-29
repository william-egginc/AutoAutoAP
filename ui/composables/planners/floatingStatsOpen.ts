/**
 * Where the planners' floating stats panel (FloatingStats.vue) starts, open or folded.
 *
 * Review, 29 Nov 2026: at laptop widths the open panel covered controls on the right of the page (Apply, the
 * delivery-set switch, fuel figures), so below FLOATING_STATS_OPEN_FROM it starts folded. A player's own choice is
 * kept in browser storage and wins from md up; phones (below 768 px) always start folded, as before.
 */

/** From this width up the panel starts open (unless the player folded it). */
export const FLOATING_STATS_OPEN_FROM = 1536;

const MD = 768;

/** The browser-storage key for the player's choice ('open' or 'closed'), per planner. */
export function floatingStatsKey(storagePrefix: string): string {
  return `${storagePrefix}_floating_stats_open`;
}

/** Whether the panel starts folded, given the window width (undefined when unknown) and the stored choice. */
export function floatingStatsStartsCollapsed(width: number | undefined, stored: string | null): boolean {
  if (typeof width !== 'number') return false;
  if (width < MD) return true;
  if (stored === 'open') return false;
  if (stored === 'closed') return true;
  return width < FLOATING_STATS_OPEN_FROM;
}

/** The stored choice, or null (no storage, nothing saved). */
export function readFloatingStatsChoice(storagePrefix: string): string | null {
  try {
    return localStorage.getItem(floatingStatsKey(storagePrefix));
  } catch {
    return null;
  }
}

/** Saves the player's choice; a browser without storage just doesn't remember it. */
export function saveFloatingStatsChoice(storagePrefix: string, collapsed: boolean): void {
  try {
    localStorage.setItem(floatingStatsKey(storagePrefix), collapsed ? 'closed' : 'open');
  } catch {
    /* no storage */
  }
}
