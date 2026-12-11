/**
 * THE TRACKER RE-TIMES ITS UNBOUGHT LINES ON EVERY NEWER SAVE (Jordan, 4 Dec 2026, 8:20 PM; decision 2 of
 * notes/reprice-current-leg-2026-12-04.md with the threshold "always"). Willsalt's Egg Day route: the doubler lapsed about
 * 5 minutes, so he ended about 10 minutes short; the tracker kept "7:42 PM buy Atomic Purification 28 → 29" and "9:06 PM
 * Eggsistor 24 → 25" while the same save, planned again, said 7:52 PM and 9:16 PM.
 *
 * The kept plan's unbought buys keep their order and what they buy; their times come from the plan the simulator makes for
 * the newer save (`fresh`: its cash and income). Events and waits (the game's own times), what the save already holds,
 * and the plan's start stay as they are. Pure; placeholder actions, no player.
 */
import { describe, expect, it } from 'vitest';
import { carryTicksByItem, retimeActions, retimePlan } from './buildUpRetime';
import { buildUpTracker } from './buildUpTracker';
import { HOURS, mt, ZONE } from './buildUpTracker.fixture';
import type { BuildUpAction, BuildUpPlan } from '@/search/buildUpActions';

const buy = (t: number, id: string, from: number, to: number): BuildUpAction => ({ t, kind: 'research', label: id, id, fromLevel: from, level: to });
const at = (h: number, m: number, s = 0) => mt(12, 4, h, m, s);

/** What the 1419 save's plan said: two bought by the 1948 save (4:20 PM, 5:28 PM), then three still to buy. */
const kept = (): BuildUpAction[] => [
  buy(at(16, 20), 'eggsistor', 22, 23),
  buy(at(17, 28), 'eggsistor', 23, 24),
  buy(at(19, 41), 'atomic_purification', 28, 29),
  buy(at(21, 4), 'eggsistor', 24, 25),
  buy(at(23, 59), 'eggsistor', 25, 26),
];
/** The plan for the 1948 save: the first two are in the save, the rest start later (the doubler lapsed). */
const fresh = (shortBy = 12 * 60): BuildUpAction[] => [
  buy(at(19, 52), 'atomic_purification', 28, 29),
  buy(at(21, 4) + shortBy, 'eggsistor', 24, 25),
  buy(at(23, 59) + shortBy, 'eggsistor', 25, 26),
];

describe('retimeActions', () => {
  it('a short save slides the unbought buys later, to the fresh times; the bought ones stay', () => {
    const r = retimeActions(kept(), fresh());
    expect(r.actions.map(a => a.t)).toEqual([at(16, 20), at(17, 28), at(19, 52), at(21, 4) + 720, at(23, 59) + 720]);
    expect(r.matched).toBe(3);
    expect(r.moved).toBe(3);
  });

  it('an ahead save slides them earlier', () => {
    const r = retimeActions(kept(), [buy(at(19, 30), 'atomic_purification', 28, 29), buy(at(20, 50), 'eggsistor', 24, 25), buy(at(23, 40), 'eggsistor', 25, 26)]);
    expect(r.actions.map(a => a.t)).toEqual([at(16, 20), at(17, 28), at(19, 30), at(20, 50), at(23, 40)]);
  });

  it('the same buys in the same order, whatever order the fresh plan buys them in', () => {
    // The fresh plan swaps the last two (the engine picked another order from the new state): the kept order holds and no time goes backwards.
    const swapped = [buy(at(19, 52), 'atomic_purification', 28, 29), buy(at(23, 59), 'eggsistor', 25, 26), buy(at(21, 16), 'eggsistor', 24, 25)];
    const r = retimeActions(kept(), swapped);
    expect(r.actions.map(a => `${a.id} ${a.level}`)).toEqual(['eggsistor 23', 'eggsistor 24', 'atomic_purification 29', 'eggsistor 25', 'eggsistor 26']);
    const ts = r.actions.map(a => a.t);
    expect(ts).toEqual([...ts].sort((x, y) => x - y));
  });

  it('events and waits keep the game\'s times; a buy after a sale wait is still pinned to the sale by the tracker', () => {
    const wait: BuildUpAction = { t: at(20, 0), kind: 'wait', label: 'wait_for_research_sale', id: 'wait_for_research_sale', seconds: 600 };
    const ev: BuildUpAction = { t: at(21, 0), kind: 'event', label: 'sale', id: 'research', on: false };
    const withFixed = [kept()[0], kept()[1], kept()[2], wait, ev, kept()[3], kept()[4]];
    const r = retimeActions(withFixed, fresh());
    expect(r.actions[3]).toEqual(wait);
    expect(r.actions[4]).toEqual(ev);
  });

  it('what the fresh plan does not have stays as it was (bought, or the engine dropped it)', () => {
    const r = retimeActions(kept(), [buy(at(21, 16), 'eggsistor', 24, 25)]);
    expect(r.actions.map(a => a.t)).toEqual([at(16, 20), at(17, 28), at(19, 41), at(21, 16), at(23, 59)]);
    expect(r.matched).toBe(1);
  });

  it('nothing in common: nothing moves, and it says so', () => {
    const r = retimeActions(kept(), [buy(at(22, 0), 'comfy_nests', 1, 2)]);
    expect(r.actions).toEqual(kept());
    expect(r.moved).toBe(0);
    expect(r.matched).toBe(0);
  });

  it('shifts, hab, vehicle, car and silo buys are matched too, repeated shifts by occurrence', () => {
    const sh = (t: number, egg: string, from: string): BuildUpAction => ({ t, kind: 'shift', label: egg, id: egg, detail: from });
    const old: BuildUpAction[] = [
      sh(at(19, 50), 'kindness', 'curiosity'),
      { t: at(19, 51), kind: 'hab', label: 'hab', slot: 1, itemId: 18 },
      { t: at(19, 52), kind: 'silo', label: 'silo', fromLevel: 8, count: 9 },
      { t: at(19, 53), kind: 'vehicle', label: 'train', slot: 2, itemId: 11, level: 3 },
      { t: at(19, 54), kind: 'trainCar', label: 'train car', slot: 2, fromLevel: 3, level: 6 },
      sh(at(20, 30), 'kindness', 'curiosity'),
    ];
    const next = old.map(a => ({ ...a, t: a.t + 600 }));
    const r = retimeActions(old, next);
    expect(r.actions.map(a => a.t)).toEqual(next.map(a => a.t));
    expect(r.matched).toBe(6);
  });

  it('is idempotent: the same fresh plan again moves nothing more', () => {
    const once = retimeActions(kept(), fresh());
    const twice = retimeActions(once.actions, fresh());
    expect(twice.actions).toEqual(once.actions);
    expect(twice.moved).toBe(0);
  });

  it('the input arrays are not changed', () => {
    const k = kept();
    const copy = JSON.parse(JSON.stringify(k));
    retimeActions(k, fresh());
    expect(k).toEqual(copy);
  });
});

describe('an overdue shift chain never moves ahead of the buys planned before it (Jordan, 11 Dec 2026, 11:19 AM)', () => {
  // His alt, Delivery research, sale on: at 10:00 the list read buy research, shift to Humility, set swap, send ships, shift to Kindness.
  // With the 11:14 save (the shifts due since 11:09) it read the shifts at 11:09 and "buy research" at 11:15. The fresh plan did not hold the
  // shifts, so they kept their early times while the buys moved later, and the time sort put them ahead.
  const sh = (t: number, egg: string, from: string): BuildUpAction => ({ t, kind: 'shift', label: egg, id: egg, detail: from });
  const swap = (t: number): BuildUpAction => ({ t, kind: 'artifactSet', label: 'earnings', id: 'earnings', detail: 'equip_artifact_set' });
  const old = (): BuildUpAction[] => [
    buy(at(9, 50), 'dark_containment', 22, 23),
    buy(at(10, 0), 'timeline_diversion', 35, 40),
    buy(at(10, 1), 'wormhole_dampening', 8, 10),
    sh(at(11, 9), 'humility', 'curiosity'),
    swap(at(11, 9)),
    sh(at(11, 9, 1), 'kindness', 'humility'),
  ];
  // The save at 11:14 has the first buy already; the sale buys start later, and the shifts are not in the fresh plan.
  const freshBuys = (): BuildUpAction[] => [buy(at(11, 15), 'timeline_diversion', 35, 40), buy(at(11, 15, 2), 'wormhole_dampening', 8, 10)];
  it('the unbought buys keep their place ahead of the shifts that came after them', () => {
    const r = retimeActions(old(), freshBuys());
    expect(r.actions.map(a => a.id)).toEqual(['dark_containment', 'timeline_diversion', 'wormhole_dampening', 'humility', 'earnings', 'kindness']);
    const ts = r.actions.map(a => a.t);
    expect(ts).toEqual([...ts].sort((x, y) => x - y));
    expect(r.actions[3].t).toBeGreaterThanOrEqual(at(11, 15, 2));
  });
  it('the tracker list reads buy research, then the shift, the set swap and the shift again', () => {
    const retimed = retimeActions(old(), freshBuys()).actions;
    const r = buildUpTracker({ actions: retimed, zone: ZONE, hours: HOURS, now: at(11, 14), buySecondsPerLevel: 0, buySecondsPerName: 0 });
    const texts = r.lines.filter(l => l.tickable).map(l => l.text);
    const buyAt = texts.findIndex(t => /timeline_diversion/.test(t));
    const shiftAt = texts.findIndex(t => /shift/i.test(t));
    expect(buyAt).toBeGreaterThanOrEqual(0);
    expect(shiftAt).toBeGreaterThan(buyAt);
  });
  it('what the save already holds, before the first unbought buy, keeps its early place and time', () => {
    const r = retimeActions(old(), freshBuys());
    expect(r.actions[0].t).toBe(at(9, 50));
  });
  it('is idempotent', () => {
    const once = retimeActions(old(), freshBuys());
    expect(retimeActions(once.actions, freshBuys()).actions).toEqual(once.actions);
  });
});

describe('retimePlan', () => {
  const plan = (): BuildUpPlan => ({
    startedAt: at(14, 29),
    accountKey: 'acct-hash',
    variantKey: 'buildup',
    start: { egg: 'curiosity', researchLevels: { eggsistor: 21 }, habIds: [18], vehicles: [{ vehicleId: 11, trainLength: 8 }], siloCount: 9 },
    actions: kept(),
    siloSeconds: 97200,
    endTime: mt(12, 9, 9, 0),
  });
  const freshPlan = (): BuildUpPlan => ({ ...plan(), startedAt: at(19, 56), actions: fresh(), from: { backupTime: at(19, 48) } });

  it('takes the new times and carries on: start, silos, end, start time unchanged; records the save it was timed from', () => {
    const r = retimePlan(plan(), freshPlan());
    expect(r.plan.actions.map(a => a.t)).toEqual([at(16, 20), at(17, 28), at(19, 52), at(21, 4) + 720, at(23, 59) + 720]);
    expect(r.plan.start).toEqual(plan().start);
    expect(r.plan.startedAt).toBe(plan().startedAt);
    expect(r.plan.endTime).toBe(plan().endTime);
    expect(r.plan.siloSeconds).toBe(97200);
    expect(r.plan.retimedFrom).toBe(at(19, 48));
  });

  it('records the request key it was timed under when given one', () => {
    expect(retimePlan(plan(), freshPlan(), 'acct|123|197|setup-8-1').plan.retimedKey).toBe('acct|123|197|setup-8-1');
    expect(retimePlan(plan(), freshPlan()).plan.retimedKey).toBeUndefined();
  });

  it('nothing would move: the same times, still stamped with the save (so it is not asked for again)', () => {
    const r = retimePlan({ ...plan(), actions: fresh() }, freshPlan());
    expect(r.moved).toBe(0);
    expect(r.plan.actions).toEqual(fresh());
    expect(r.plan.retimedFrom).toBe(at(19, 48));
  });
});

describe('the tracker\'s lines after the re-time', () => {
  const input = (actions: BuildUpAction[]) => ({ actions, zone: ZONE, hours: HOURS, siloSeconds: 97200, startSilos: 9, startEgg: 'curiosity', now: at(19, 56) });
  const lineOf = (actions: BuildUpAction[], what: string) => buildUpTracker(input(actions)).lines.find(l => l.text.includes(what))!;

  it('"buy atomic_purification (28 → 29)" moves from 7:41 PM to 7:52 PM, Eggsistor 24 → 25 from 9:04 PM to 9:16 PM', () => {
    expect(lineOf(kept(), 'atomic_purification').time).toBe('7:41 PM');
    expect(lineOf(kept(), '(24 → 25)').time).toBe('9:04 PM');
    const r = retimeActions(kept(), fresh());
    expect(lineOf(r.actions, 'atomic_purification').time).toBe('7:52 PM');
    expect(lineOf(r.actions, '(24 → 25)').time).toBe('9:16 PM');
  });
});

describe('carryTicksByItem: a ticked line follows its buys to the line they are on now', () => {
  const input = (actions: BuildUpAction[]) => ({ actions, zone: ZONE, hours: HOURS, siloSeconds: 97200, startSilos: 9, startEgg: 'curiosity', now: at(19, 56) });
  const lines = (actions: BuildUpAction[]) => buildUpTracker(input(actions)).lines.filter(l => l.tickable);
  const keyOf = (ls: ReturnType<typeof lines>, what: string) => ls.find(l => l.text.includes(what))!.key;

  it('the player\'s tick on 9:04 PM Eggsistor is on the 9:16 PM line, and the key moved', () => {
    const before = lines(kept());
    const after = lines(retimeActions(kept(), fresh()).actions);
    const oldKey = keyOf(before, '(24 → 25)');
    const newKey = keyOf(after, '(24 → 25)');
    expect(newKey).not.toBe(oldKey);
    const r = carryTicksByItem({ on: new Set([oldKey]), off: new Set([keyOf(before, 'atomic_purification')]) }, before, after);
    expect([...r.on]).toEqual([newKey]);
    expect([...r.off]).toEqual([keyOf(after, 'atomic_purification')]);
    expect(r.dropped).toBe(0);
  });

  it('a line whose buys are gone from the plan loses its override (counted)', () => {
    const before = lines(kept());
    const r = carryTicksByItem({ on: new Set([keyOf(before, '(24 → 25)')]), off: new Set() }, before, lines(kept().slice(0, 3)));
    expect(r.on.size).toBe(0);
    expect(r.dropped).toBe(1);
  });

  it('keys that did not move stay', () => {
    const before = lines(kept());
    const k = keyOf(before, '(22 → 23)');
    const r = carryTicksByItem({ on: new Set([k]), off: new Set() }, before, lines(retimeActions(kept(), fresh()).actions));
    expect([...r.on]).toEqual([k]);
  });
});
