// The autoplayer against the plans in data/plans (made by auto/make-plan.mjs; none there: skipped). node test/autoplay.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs'; import { SAVES } from '../paths.mjs';
import { data, backupFromJson, colleggtibleTiersOf } from '../build/kit.js'; import { stateFromSave } from '../core/save.js'; import { play, startFarm, WAYS } from '../auto/player.js';
const D = new URL('../data/plans/', import.meta.url), list = existsSync(D) ? readdirSync(D) : []; if (!list.length) console.log('no plans to play');
const ok = (c, t) => { console.log(c ? '  ok   ' : '  FAIL ', t); if (!c) process.exitCode = 1; };
for (const f of list) {
  const plan = JSON.parse(readFileSync(new URL(f, D), 'utf8')), b = backupFromJson(JSON.parse(readFileSync(SAVES + plan.file, 'utf8')));
  const start = startFarm(data, stateFromSave(b, { colleg: colleggtibleTiersOf(b), shipPointsOf: () => ({}) }), plan), end = plan.summary.endTime, P = o => play(data, plan, start, o), buys = plan.actions.filter(a => /^buy_/.test(a.type)).length;
  console.log(`${plan.startTE} to ${plan.summary.endTE} TE, ${plan.variant}`); ok(plan.sameAsSite, "the plan is the site's own pick");
  const same = P({ ways: WAYS }); ok(Math.abs(same.end - end) < 5 && same.te === plan.summary.endTE && same.buys === buys, `rules the planner's way: same prestige time (${(same.end - end).toFixed(1)} s), TE and buys`);
  let worst = 0; P({ ways: WAYS, trace: (a, s, G) => { const r = G.rates(s), e = Math.min(r.layEach * r.habTotal, r.shipping); worst = Math.max(worst, Math.abs(e / a.end.elr - 1), Math.abs((e * r.perEggOnline * r.awayFactor) / a.end.offline / (a.end.te === G.claimed(s) ? 1 : 1.1 ** (G.claimed(s) - a.end.te)) - 1) * (a.end.boost ? 0 : 1)); } });
  ok(worst < 1e-6, `delivery and cash rates match at every buy and shift (worst ${worst.toExponential(1)})`);
  const game = P({}); ok(Math.abs(game.end - end) < 3600 && !game.dropped.length, `the game's rules, on time: within an hour (${((game.end - end) / 60).toFixed(0)} min)`);
  const r2 = plan.actions.filter(a => a.type === 'shift').at(-3).t, late = { after: r2 + 86400, hours: 6 }, l = P({ late }), l2 = P({ late, ways: ['silos'] }); ok(l.end - game.end > 5 * 3600 && Math.abs(l2.end - game.end) < 60, `6 h late in a long wait costs ${((l.end - game.end) / 3600).toFixed(1)} h, and nothing if silos never ran out`);
}
