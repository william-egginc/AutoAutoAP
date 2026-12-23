// node auto/make-plan.mjs <stored save> <target TE> [startISO]  -> data/plans/<name>.json : the site's plan for one fresh ascension from that save, prestiged at the save's time.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'; import { SAVES } from '../paths.mjs';
import { backupFromJson } from '../build/kit.js'; import { scrub, stateFromSave } from '../core/save.js';
const [file, target, startIso] = process.argv.slice(2), HERE = new URL('..', import.meta.url).pathname;
const save = scrub(backupFromJson(JSON.parse(readFileSync(SAVES + file, 'utf8'))), 'EI1234567890123456', 'SimTester');
const at = startIso ? Date.parse(startIso) : stateFromSave(save, { colleg: {}, shipPointsOf: () => ({}) }).at, start = Math.floor(at / 1000);
const Real = Date; globalThis.Date = new Proxy(Real, { construct: (t, a, n) => Reflect.construct(t, a.length ? a : [start * 1000], n), apply: () => new Real(start * 1000).toString(), get: (t, k) => (k === 'now' ? () => start * 1000 : Reflect.get(t, k)) });
const log = console.log; console.log = () => {}; const { makePlan } = await import('../build/plan.js'); const p = await makePlan(save, start, +target); console.log = log;
mkdirSync(HERE + 'data/plans', { recursive: true }); const out = HERE + 'data/plans/' + file.replace(/\.json$/, '') + '-to-' + target + '.json'; writeFileSync(out, JSON.stringify({ file, ...p }));
const d = t => new Real(t * 1000).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
console.log(`plan ${p.simVersion}, ${p.variant}; the site's own runLeg picked ${p.siteVariant}; same end: ${p.sameAsSite}`); console.log(`start ${d(p.startTime)} at ${p.startTE} TE, end ${d(p.summary.endTime)} at ${p.summary.endTE} TE, ${p.actions.length} actions`);
const by = {}; for (const a of p.actions) by[a.type] = (by[a.type] ?? 0) + 1; console.log(by);
for (const a of p.actions) if (!/^buy_/.test(a.type)) console.log(d(a.t), a.type, JSON.stringify(a.payload, (k, v) => (/Loadout|initialFarmState|generatedBy/i.test(k) ? undefined : v)).slice(0, 170), 'wait', Math.round(a.wait), 'pop%', (100 * a.end.pop / a.end.habs).toFixed(0));
