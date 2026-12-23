// ACCURACY: start from one real save, run our rules to the next, compare. Prints numbers only: no names, no IDs. node test/replay-saves.mjs [--all]
import { readFileSync, readdirSync } from 'node:fs'; import { SAVES } from '../paths.mjs';
import { data, backupFromJson, colleggtibleTiersOf, shipLevelsOf } from '../build/kit.js';
import { makeRules, EGGS } from '../core/farm.js'; import { stateFromSave } from '../core/save.js';
const S = SAVES, G = makeRules(data);
const load = f => { const b = backupFromJson(JSON.parse(readFileSync(S + f, 'utf8'))); try { return stateFromSave(b, { colleg: colleggtibleTiersOf(b), shipPointsOf: () => ({}) }); } catch { return null; } };
const same = (a, b) => ['research', 'habs', 'vehicles', 'silos', 'slots', 'shifts', 'claimed', 'egg'].every(k => JSON.stringify(a[k]) === JSON.stringify(b[k]));
const pc = (got, want) => (want ? ((got / want - 1) * 100) : NaN), show = x => (Number.isFinite(x) ? (x >= 0 ? '+' : '') + x.toFixed(2) + '%' : '-');
const rows = [];
for (const who of [...new Set(readdirSync(S).filter(f => /^[a-z]+-.*\.json$/.test(f)).map(f => f.split('-')[0]))]) { // saves are named <account>-<date>.json
  const list = readdirSync(S).filter(f => f.startsWith(who + '-') && f.endsWith('.json')).sort().map(load).filter(Boolean).sort((a, b) => a.at - b.at);
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i], mins = (b.at - a.at) / 60000;
    if (mins < 1 || !same(a, b)) continue;
    const o = structuredClone(a), w = structuredClone(a); G.advanceOpen(o, b.at); const c = G.checkIn(w, b.at);
    const e = a.egg, real = b.delivered[e] - a.delivered[e];
    rows.push({ who, mins, egg: EGGS[e], te: G.claimed(a), open: pc(o.delivered[e] - a.delivered[e], real), away: pc(w.delivered[e] - a.delivered[e], real), popO: pc(o.pop, b.pop), popA: pc(w.pop, b.pop),
      cashO: pc(o.cashEarned - a.cashEarned, b.cashEarned - a.cashEarned), cashA: pc(w.cashEarned - a.cashEarned, b.cashEarned - a.cashEarned), cap: c.siloRanOut, full: a.pop / G.rates(a).habTotal, fuel: a.filling });
  }
}
console.log('pairs with nothing bought or shifted in between:', rows.length);
console.log('who  min   egg         TE   habs%  eggs(open)  eggs(away)  chickens(open/away)   cash(open)      cash(away)  siloOut');
for (const r of rows) console.log(r.who.padEnd(4), r.mins.toFixed(0).padStart(5), r.egg.padEnd(11), r.te, (r.full * 100).toFixed(1).padStart(6), show(r.open).padStart(10), show(r.away).padStart(10), (show(r.popO) + '/' + show(r.popA)).padStart(20), show(r.cashO).padStart(12), show(r.cashA).padStart(14), r.cap ? 'yes' : '');
