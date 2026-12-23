/**
 * AUTOPLAY: a pretend player who follows the site's plan line by line on the simulator's farm (core/farm.js), with the game closed between check-ins.
 *
 * On time means: buys and shifts at the plan's times, or as soon after as the cash is there; checks in before the silos run out, when 2x earnings start, and a minute before they end;
 * in the long waits, shifts as soon as the egg reaches the plan's Truth Egg goal. A sale buy the cash didn't reach is kept for the next sale and dropped when the build is over.
 * `ways` switches single rules to the planner's way, to see which one a gap comes from:
 *   boost  2x earnings split at the event's start and end (the game: whatever is on at check-in counts for the whole time away)
 *   silos  time away never stops at the silos      habs  habs are full at once from 100 TE      short  under a minute away pays like away
 * Tank filling is off, as the plan knows no fuel (`fuel: true` turns the save's own setting back on for the long waits; on at 100% during a build it would take every egg).
 */
import { makeRules, EGGS } from '../core/farm.js';
import { nextFlip, scheduled } from '../core/events.js';
export const WAYS = ['boost', 'silos', 'habs', 'short'];

export function play(data, plan, start, { ways = [], late = null, missSale = null, fuel = false, patience = 2, trace = null } = {}) {
  const G = makeRules(data), w = Object.fromEntries(WAYS.map(k => [k, ways.includes(k)])), s = structuredClone(start), ms = t => t * 1000;
  const out = { shifts: [], buys: 0, dropped: [], blocked: [], checkIns: 0, siloOut: 0, short: 0 }, act = (d, a) => G.actions[d](s, a, s.at);
  const full = () => { if (w.habs && G.claimed(s) >= 100) s.pop = G.rates(s).habTotal; };
  const saveFills = s.filling; s.filling = false;

  /* ---- time away ---- */
  function away(f, to) {
    const secs = (to - f.at) / 1000; if (secs <= 0) return;
    if (w.habs && G.claimed(f) >= 100) f.pop = G.rates(f).habTotal;
    const r = G.rates(f), live = w.silos ? secs : Math.min(secs, r.siloSeconds), short = secs < 60 && !w.short, per = r.perEggOnline * (short ? 1 : r.awayFactor), hatch = short ? r.hatchOnline : r.hatchAway;
    if (!w.boost) G.run(f, live, r, hatch, per * (G.eventOn(f, 'boost', to) ? 2 : 1));
    else for (let t = f.at, end = f.at + live * 1000; t < end; ) { const n = Math.min(end, nextFlip('boost', t)); G.run(f, (n - t) / 1000, r, hatch, per * (scheduled('boost', t) ? 2 : 1)); t = n; }
    f.at = to;
  }
  const checkIn = to => { const r = G.rates(s), secs = (to - s.at) / 1000; if (secs <= 0) return; if (secs > r.siloSeconds + 1) out.siloOut++; if (secs < 60) out.short++; out.checkIns++; away(s, to); };
  /** The times a player on time opens the game anyway: silos about to run out, 2x starting, 2x about to end. */
  function nextVisit() {
    const f = nextFlip('boost', s.at), on = scheduled('boost', s.at), edge = on ? f - 60e3 : f;
    return Math.min(s.at + G.rates(s).siloSeconds * 1000, edge > s.at ? edge : Infinity);
  }
  let lateLeft = late ? { ...late } : null;
  const visit = t => { // one late check-in: the first one due after `after` happens `hours` late
    if (lateLeft && t >= ms(lateLeft.after)) { t += lateLeft.hours * 3600e3; out.lateAt = t; lateLeft = null; }
    checkIn(t);
  };
  const until = t => { while (s.at < t) visit(Math.min(t, nextVisit())); };
  /** Wait, visiting on time, until `ok(farm)`; the soonest moment is found by halving. */
  function waitFor(ok, stop = Infinity) {
    for (let guard = 0; guard < 5000 && !ok(s) && s.at < stop; guard++) {
      const v = Math.min(stop, nextVisit()), at = t => { const f = { ...s, delivered: [...s.delivered], fuel: [...s.fuel] }; away(f, t); return f; };
      if (!ok(at(v))) { visit(v); continue; }
      let lo = s.at, hi = v; while (hi - lo > 500) { const m = (lo + hi) / 2; ok(at(m)) ? (hi = m) : (lo = m); }
      visit(hi);
    }
    return ok(s);
  }

  /* ---- buying ---- */
  const inMissed = () => missSale && s.at >= ms(missSale.from) && s.at < ms(missSale.to);
  const cost = a => { const p = a.payload; return a.type === 'buy_research' ? G.price.research(s, p.researchId, s.at) : a.type === 'buy_hab' ? G.price.hab(s, p.habId) : a.type === 'buy_vehicle' ? G.price.vehicle(s, p.vehicleId) : a.type === 'buy_train_car' ? G.price.car(s, p.fromLength) : G.price.silo(s); };
  const has = a => { const p = a.payload; return a.type === 'buy_research' ? (s.research[p.researchId] ?? 0) >= p.toLevel : a.type === 'buy_hab' ? s.habs[p.slotIndex] === p.habId : a.type === 'buy_vehicle' ? s.vehicles[p.slotIndex]?.id === p.vehicleId : a.type === 'buy_train_car' ? s.vehicles[p.slotIndex]?.cars >= p.toLength : s.silos >= p.toCount; };
  function buy(a) {
    const p = a.payload; if (has(a)) return true;
    if (a.type === 'buy_research') act('buyResearch', { id: p.researchId }); else if (a.type === 'buy_hab') act('buyHab', { slot: p.slotIndex, id: p.habId });
    else if (a.type === 'buy_vehicle') { act('buyVehicle', { slot: p.slotIndex, id: p.vehicleId }); for (let c = 1; c < (p.trainLength || 1); c++) act('buyCar', { slot: p.slotIndex }); }
    else if (a.type === 'buy_train_car') act('buyCar', { slot: p.slotIndex }); else act('buySilo', {});
    out.buys++; full(); return true;
  }
  let kept = [];
  const clearKept = () => { kept = kept.filter(a => { try { if (cost(a) <= s.cash) { buy(a); return false; } } catch (e) { if (!e.refused) throw e; } return !has(a); }); };

  /* ---- the plan ---- */
  // Nobody holds the end of the build open for a buy they can't reach: `patience` hours past the plan's own time for it, then it is given up.
  const buildOver = ms(plan.actions.find(a => a.type === 'shift' && a.payload.autoShiftName === 'H1')?.t ?? Infinity) + patience * 3600e3;
  let afterTe = false, building = true;
  const gear = l => l.forEach((x, i) => { s.slots[i] = null; }) ?? l.forEach((x, i) => { if (x.artifactId) { const id = G.actions.addArtifact(s, { id: x.artifactId, stones: x.stones.filter(Boolean) }).itemId; s.slots[i] = id; } });
  for (const a of plan.actions) {
    if (a.type === 'equip_artifact_set') { if (!afterTe && s.at < ms(a.t)) until(ms(a.t)); gear(a.end.loadout); s.pop = Math.min(s.pop, G.rates(s).habTotal); full(); continue; }
    if (/^buy_/.test(a.type)) {
      if (!afterTe) until(ms(a.t)); const sale = a.type === 'buy_research' && a.end.sale;
      if (sale && inMissed()) { kept.push(a); continue; }
      if (sale && G.eventOn(s, 'sale', s.at)) clearKept();
      const end = sale ? (G.eventOn(s, 'sale', s.at) ? Math.max(s.at, Math.min(nextFlip('sale', s.at) - 1000, buildOver)) : s.at) : Infinity;
      if (sale && (kept.length || !G.eventOn(s, 'sale', s.at))) { kept.push(a); if (G.eventOn(s, 'sale', s.at)) clearKept(); continue; }
      if (cost(a) > s.cash && !waitFor(f => f.cash >= cost(a), end)) { kept.push(a); continue; }
      try { buy(a); } catch (e) { if (!e.refused) throw e; (a.end.sale && a.type === 'buy_research' ? kept : out.blocked).push(a); continue; } // it needs something a missed sale kept back
      if (trace) trace(a, s, G); continue;
    }
    if (a.type === 'wait_for_te') {
      const e = EGGS.indexOf(a.payload.egg); if (building) { building = false; if (fuel) s.filling = saveFills; out.dropped = [...kept, ...out.blocked].map(k => `${k.payload.researchId ?? k.type} ${k.payload.toLevel ?? ''}`); kept = []; out.buildDone = s.at / 1000; out.endRates = G.rates(s); }
      waitFor(f => G.passed(f.delivered[e]) >= a.payload.targetTE); afterTe = true; continue;
    }
    if (a.type === 'shift') { if (!afterTe) until(ms(a.t)); act('shift', { egg: a.payload.toEgg }); full(); out.shifts.push({ name: a.payload.autoShiftName, egg: a.payload.toEgg, plan: a.t, played: s.at / 1000, cash: s.cash }); if (trace) trace(a, s, G); }
  }
  const p = G.pending(s); out.end = s.at / 1000; out.te = G.claimed(s) + p.reduce((x, y) => x + y, 0); out.state = s; return out;
}
/** The farm as the plan starts it: the save's farm prestiged (pending Truth Eggs claimed), on Curiosity. */
export function startFarm(data, state, plan) {
  const G = makeRules(data), s = structuredClone(state); s.at = plan.startTime * 1000; G.actions.prestige(s, { egg: 'curiosity' }); s.items = []; s.slots = [null, null, null, null]; s.missions = []; return s;
}
