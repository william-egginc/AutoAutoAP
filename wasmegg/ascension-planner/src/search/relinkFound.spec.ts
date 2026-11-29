/**
 * A saved answer put back (29 Nov 2026 review): JSON makes `best` and its byAscensions row two objects, so the counts
 * table's identity tests (InstantRoute.vue behind / nearTie / behindExact, the box row tint) found no 'fastest' row and
 * showed '+1m behind' on the fastest route. applySnapshot relinks them first (search/relinkFound.ts).
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { relinkFound } from './relinkFound';
import type { FoundRoutes, Route } from './routeFinder';

const route = (chain: number[], seconds: number): Route => ({ chain, legs: [], end: 1_800_000_000 + seconds, seconds });

function found(): FoundRoutes {
  const r1 = route([490], 900_000);
  const r2 = route([359, 490], 700_000);
  const r3 = route([300, 400, 490], 720_000);
  const d2 = route([359, 470], 600_000);
  return { best: r2, byAscensions: [null, r1, r2, r3], byDate: d2, byDateByAscensions: [null, null, d2, null] };
}
const roundTrip = (f: FoundRoutes): FoundRoutes => JSON.parse(JSON.stringify(f)) as FoundRoutes;

/** The counts table's test, as InstantRoute.vue behind() writes it. */
const behind = (f: FoundRoutes, r: Route) => (r === f.best ? 'fastest' : '+' + (r.seconds - f.best!.seconds));

describe('relinkFound', () => {
  it('a JSON round trip alone leaves no fastest row (the bug)', () => {
    const f = roundTrip(found());
    expect(f.byAscensions.filter(r => r && behind(f, r) === 'fastest')).toHaveLength(0);
  });

  it('after relinking, exactly one row is the fastest and none reads +0', () => {
    const f = relinkFound(roundTrip(found()));
    const rows = f.byAscensions.filter((r): r is Route => !!r);
    expect(rows.filter(r => behind(f, r) === 'fastest')).toHaveLength(1);
    expect(rows.map(r => behind(f, r))).not.toContain('+0');
    expect(f.best).toBe(f.byAscensions[2]);
    expect(f.byDate).toBe(f.byDateByAscensions[2]);
  });

  it('leaves a result alone when no row matches (and copes with nulls)', () => {
    const f = roundTrip(found());
    f.byAscensions = [null, null];
    const best = f.best;
    expect(relinkFound(f).best).toBe(best);
    const empty: FoundRoutes = { best: null, byAscensions: [], byDate: null, byDateByAscensions: [] };
    expect(relinkFound(empty)).toEqual(empty);
  });

  it('applySnapshot relinks the saved result before showing it', () => {
    const vue = fs.readFileSync(path.join(__dirname, '../components/auto/InstantRoute.vue'), 'utf8');
    const apply = vue.slice(vue.indexOf('function applySnapshot('));
    expect(apply.indexOf('result.value = relinkFound(s.result);')).toBeGreaterThan(0);
    expect(apply.indexOf('result.value = relinkFound(s.result);')).toBeLessThan(apply.indexOf('cachePrestige(s.result'));
  });
});
