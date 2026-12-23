// Chicken growth between two real saves where the habs were not yet full: our open and away rates should bracket what happened. Numbers only.
import { readFileSync, readdirSync } from 'node:fs'; import { SAVES } from '../paths.mjs';
import { data, backupFromJson, colleggtibleTiersOf } from '../build/kit.js';
import { makeRules, EGGS } from '../core/farm.js'; import { stateFromSave } from '../core/save.js';
const S = SAVES, G = makeRules(data);
const load = f => { const b = backupFromJson(JSON.parse(readFileSync(S + f, 'utf8'))); try { return stateFromSave(b, { colleg: colleggtibleTiersOf(b), shipPointsOf: () => ({}) }); } catch { return null; } };
const IH = data.researches.filter(r => r.categories.includes('internal_hatchery_rate')).map(r => r.id);
for (const who of [...new Set(readdirSync(S).filter(f => /^[a-z]+-.*\.json$/.test(f)).map(f => f.split('-')[0]))]) { // saves are named <account>-<date>.json
  const l = readdirSync(S).filter(f => f.startsWith(who + '-') && f.endsWith('.json')).sort().map(load).filter(Boolean).sort((a, b) => a.at - b.at);
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i], secs = (b.at - a.at) / 1000, ra = G.rates(a), rb = G.rates(b);
    if (secs < 20 || a.shifts !== b.shifts || a.claimed.join() !== b.claimed.join() || a.pop >= ra.habTotal * 0.999 || b.pop <= a.pop) continue;
    const grew = (b.pop - a.pop) / secs, full = b.pop >= rb.habTotal * 0.999, ihSame = IH.every(k => (a.research[k] ?? 0) === (b.research[k] ?? 0));
    console.log(who.padEnd(4), (secs / 60).toFixed(1).padStart(6), 'min', EGGS[a.egg].padEnd(10), 'habs', a.habs.map(h => h ?? '-').join('/'), 'chickens/s real', grew.toExponential(3), '| open', ra.hatchOnline.toExponential(3), 'to', rb.hatchOnline.toExponential(3), '| away', ra.hatchAway.toExponential(3), 'to', rb.hatchAway.toExponential(3), full ? '(filled up)' : '', ihSame ? '' : '(hatchery research bought)');
  }
}
