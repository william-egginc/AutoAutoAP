import type { FoundRoutes, Route } from './routeFinder';

const chainKey = (r: Route) => r.chain.join(',');

/**
 * A saved answer read back from JSON (search/instantSnapshot.ts) has `best` and `byDate` as copies of their rows, not
 * the rows themselves. The instant answer tells the fastest row by identity (InstantRoute.vue behind, nearTie,
 * behindExact, the box's row tint), so point each back at the row with the same chain (29 Nov 2026 review: no
 * 'fastest' row and '+1m behind' on it after a restore). In place; returns the same object. No match: left alone.
 */
export function relinkFound(f: FoundRoutes): FoundRoutes {
  const relink = (r: Route | null, rows: (Route | null)[] | undefined): Route | null => {
    if (!r || !Array.isArray(rows)) return r;
    const k = chainKey(r);
    return rows.find((x): x is Route => !!x && Array.isArray(x.chain) && chainKey(x) === k) ?? r;
  };
  if (!f) return f;
  f.best = relink(f.best, f.byAscensions);
  f.byDate = relink(f.byDate, f.byDateByAscensions);
  return f;
}
