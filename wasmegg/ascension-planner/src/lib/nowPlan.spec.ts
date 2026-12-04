import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREFER_KEY, PREFER_OFF } from '@/search/preferFewer';
import type { LegSummary } from '@/search/types';
import {
  ascensionAt,
  ascensionFromSave,
  freshStartUnmade,
  onTrack,
  planEvents,
  planFromSnapshot,
  planPrestiges,
  planTEAt,
  shiftsAfter,
  tableEvents,
  trackWords,
  type SnapLike,
} from './nowPlan';
import { nextStepText } from './nowWords';

const H = 3600;
const T0 = 1_792_000_000; // the plan start
const leg = (start: number, end: number, endTE: number, shifts: LegSummary['shifts'], endEgg: { egg: string; te: number }) =>
  ({ key: 'continue', endTE, durationSeconds: end - start, maxELR: 0, endTime: end, tier13Unlocked: false, startTime: start, shifts, endEgg }) as LegSummary;

// Two ascensions: A1 from 186 TE (Curiosity 40 → Integrity, then Humility), prestige at 190; A2 to 200.
const legs: LegSummary[] = [
  leg(T0, T0 + 10 * H, 190, [
    { at: T0 + 2 * H, egg: 'integrity', fromEgg: 'curiosity', te: 41 },
    { at: T0 + 6 * H, egg: 'humility', fromEgg: 'integrity', te: 39 },
  ], { egg: 'humility', te: 38 }),
  leg(T0 + 11 * H, T0 + 30 * H, 200, [
    { at: T0 + 15 * H, egg: 'kindness', fromEgg: 'resilience', te: 37 },
  ], { egg: 'kindness', te: 46 }),
];
const teStart = [40, 37, 36, 37, 36]; // 186 in the save's order: Curiosity, Integrity, Humility, Resilience, Kindness

const route = (chain: number[], end: number) => ({
  chain,
  end,
  legs: chain.map((to, i) => ({ to, endTE: to, start: T0 + i * 11 * H, end: i === chain.length - 1 ? end : T0 + (i * 11 + 10) * H })),
});
const snap: SnapLike = {
  at: (T0 - 600) * 1000,
  result: { best: route([190, 200], T0 + 31 * H), byAscensions: [null, route([200], T0 + 40 * H), route([190, 200], T0 + 31 * H)] },
  exact: { '190,200': { end: T0 + 30 * H, endTE: 200, legs }, '200': { end: T0 + 42 * H, endTE: 200 } },
  answerStart: T0,
  meta: { account: 'acc', goal: 'target 200', backupTime: T0 - 1800, teByEgg: teStart },
};

describe('planFromSnapshot', () => {
  it('Fastest: Check exactly’s soonest route, its legs and the runner-up gap', () => {
    const p = planFromSnapshot(snap, 'fastest')!;
    expect(p.chain).toEqual([190, 200]);
    expect(p.exact).toBe(true);
    expect(p.legs).toHaveLength(2);
    expect(p.runnerUpHours).toBe(12);
    expect(p.calculatedAt).toBe(snap.at);
    expect(p.planStart).toBe(T0);
  });

  it('Fastest without the exact check: the table’s best, no legs', () => {
    // Prefer fewer Off (the 12 h default would pick the 1-ascension route 9 h behind: see the box's route below).
    const p = planFromSnapshot({ ...snap, exact: {} }, 'fastest', null, PREFER_OFF)!;
    expect(p.exact).toBe(false);
    expect(p.legs).toBeNull();
    expect(p.tableLegs).toHaveLength(2);
    expect(p.runnerUpHours).toBe(9);
  });

  it('By a date: the exact answer, its spare, the instant TE, and the runner-up', () => {
    const deadline = T0 + 40 * H;
    const date: SnapLike = {
      ...snap,
      result: { ...snap.result, byDate: route([190, 200], T0 + 31 * H), byDateByAscensions: [] },
      dateExact: { chain: [190, 200], endTE: 200, end: T0 + 30 * H },
      dateExactByK: { 1: { chain: [200], endTE: 200, end: T0 + 33 * H }, 2: { chain: [190, 200], endTE: 200, end: T0 + 30 * H } },
    };
    const p = planFromSnapshot(date, 'date', deadline)!;
    expect(p.endTE).toBe(200);
    expect(p.instantTE).toBe(200);
    expect(p.spareHours).toBe(10);
    expect(p.runnerUpHours).toBe(3);
    const lower = { ...date, dateExactByK: { 1: { chain: [199], endTE: 199, end: T0 } } };
    expect(planFromSnapshot(lower, 'date', deadline)!.runnerUpHours).toBe(Infinity);
    expect(planFromSnapshot({ ...date, dateExactByK: {} }, 'date', deadline)!.runnerUpHours).toBeNull();
  });

  it('nothing without an answer', () => {
    expect(planFromSnapshot(null, 'fastest')).toBeNull();
    expect(planFromSnapshot({ at: 1, result: { best: null, byAscensions: [] } }, 'fastest')).toBeNull();
  });
});

describe('planEvents and the table', () => {
  const p = planFromSnapshot(snap, 'fastest')!;
  it('lists shifts, the prestige and the goal in order, with past and next', () => {
    const ev = planEvents(p, T0 + 3 * H);
    expect(ev.map(e => `${e.kind}:${e.egg ?? e.te}`)).toEqual([
      'shift:integrity',
      'shift:humility',
      'prestige:190',
      'shift:kindness',
      'goal:200',
    ]);
    expect(ev[0].past).toBe(true);
    expect(ev[1].next).toBe(true);
    expect(ev.filter(e => e.next)).toHaveLength(1);
  });

  it('shows the last passed, what is ahead to the next prestige, and the goal', () => {
    const shown = tableEvents(planEvents(p, T0 + 3 * H));
    expect(shown.map(e => e.kind)).toEqual(['shift', 'shift', 'prestige', 'goal']);
    expect(shown[0].past).toBe(true);
  });

  it('By a date ends with the date itself, with its spare', () => {
    const d = { ...p, goal: 'date' as const, deadline: T0 + 40 * H, spareHours: 10 };
    const ev = planEvents(d, T0);
    expect(ev[ev.length - 1]).toMatchObject({ kind: 'goal', at: T0 + 40 * H, te: 200, spareHours: 10 });
    expect(ev.filter(e => e.kind === 'prestige')).toHaveLength(2);
  });

  it('without the exact legs: the prestiges from the table, no shifts', () => {
    const t = planFromSnapshot({ ...snap, exact: {} }, 'fastest', null, PREFER_OFF)!;
    expect(planEvents(t, T0).map(e => e.kind)).toEqual(['prestige', 'goal']);
    expect(shiftsAfter(t, T0)).toBeNull();
  });

  it('counts the shifts still to come and the ascension the clock is in', () => {
    expect(shiftsAfter(p, T0)).toBe(3);
    expect(shiftsAfter(p, T0 + 3 * H)).toBe(2);
    expect(ascensionAt(p, T0 - 1)).toBe(0);
    expect(ascensionAt(p, T0 + H)).toBe(1);
    expect(ascensionAt(p, T0 + 12 * H)).toBe(2);
    expect(ascensionAt(p, T0 + 99 * H)).toBe(2);
  });

  it('a FRESH first ascension has not started until a save shows the prestige (17 Nov 2026: 93 TE, no virtue farm)', () => {
    // An instant answer's plan starts when it was priced, so the clock is past `planStart` almost at once; with a fresh first leg
    // ('2-sale') the player still has to prestige into A1. The loaded save says whether that happened: from before the first
    // leg's prestige, nothing has started; from after it, A1 runs.
    const p = planFromSnapshot(snap, 'fastest')!;
    const fresh = { ...p, legs: p.legs!.map((l, i) => (i === 0 ? { ...l, key: '2-sale' as never } : l)) };
    expect(ascensionAt(fresh, T0 + H, T0 - 1800)).toBe(0);
    expect(ascensionAt(fresh, T0 + 12 * H, T0 - 1800)).toBe(0);
    expect(ascensionAt(fresh, T0 + 12 * H, T0 + H)).toBe(2);
    expect(ascensionAt(fresh, T0 + H, T0 + 1)).toBe(1);
    // The table's legs: the label says it.
    const table = { ...p, legs: null, tableLegs: [{ to: 190, endTE: 190, start: T0, end: T0 + 10 * H, label: '3-sale-tier13' }, { to: 200, endTE: 200, start: T0 + 11 * H, end: T0 + 30 * H }] };
    expect(ascensionAt(table, T0 + H, T0 - 1800)).toBe(0);
    // A continued first ascension, or no save time: as before.
    expect(ascensionAt(p, T0 + H, T0 - 1800)).toBe(1);
    expect(ascensionAt(fresh, T0 + H)).toBe(1);
    // My Runs' ascension count passes the loaded save's time.
    const src = readFileSync(path.resolve(__dirname, '../composables/useNowPage.ts'), 'utf8');
    expect(src).toContain('ascensionFromSave(cardPlan.value.plan, now.value, saveSeconds.value,');
  });
});

describe('on track', () => {
  const p = planFromSnapshot(snap, 'fastest')!;
  it('reads the plan’s TE line from each shift’s TE', () => {
    expect(planTEAt(legs, teStart, T0)).toBe(186);
    expect(planTEAt(legs, teStart, T0 + 2 * H)).toBe(187); // Curiosity 41
    expect(planTEAt(legs, teStart, T0 + 4 * H)).toBe(188); // Integrity halfway 37 → 39
    expect(planTEAt(legs, teStart, T0 + 10 * H)).toBe(191); // Humility ends on 38: one past the stop
  });

  // R6 (21 Oct 2026): onTrack is now a thin wrapper over lib/planPace.ts, shared with My Runs' saved plans. Wording
  // changed with it (Jordan's OK): "On plan" within 30 minutes is "On schedule (within an hour)", hours are whole
  // ("3 hours behind", days from 48 h), behind is negative hours, and a plan without its shift TEs or without the
  // exact legs is compared leg by leg ("rough") instead of "Can't tell". planPace.spec.ts has every case.
  it('a newer save: hours ahead or behind of where the plan expected it', () => {
    // At T0 + 2 h the plan expected 187; a save with 188 is where the plan is at T0 + 4 h: 2 h ahead.
    const ahead = onTrack(p, { seconds: T0 + 2 * H, teByEgg: [41, 38, 36, 37, 36] });
    expect(ahead.kind).toBe('ahead');
    expect((ahead as { hours: number }).hours).toBeCloseTo(2, 1);
    // At T0 + 10 h the plan expected 191; 188 is behind by the time since the plan had its 189th TE (T0 + 6 h).
    const behind = onTrack(p, { seconds: T0 + 10 * H, teByEgg: [41, 38, 36, 37, 36] });
    expect(behind.kind).toBe('behind');
    expect((behind as { hours: number }).hours).toBeCloseTo(-4, 1);
    expect(onTrack(p, { seconds: T0 + 2 * H, teByEgg: [41, 37, 36, 37, 36] }).kind).toBe('on-schedule');
    // Whole TE only (22 Oct 2026): a fraction toward the next TE counts for nothing, so 187.6 is 187, on schedule.
    expect(onTrack(p, { seconds: T0 + 2 * H, teByEgg: [41, 37, 36, 37, 36], progress: 187.6 }).kind).toBe('on-schedule');
  });

  it('says plainly when it can’t tell, and compares leg by leg when it can only do that', () => {
    expect(onTrack(p, { seconds: snap.meta!.backupTime, teByEgg: teStart }).kind).toBe('same-save');
    expect(onTrack({ ...p, legs: null, tableLegs: null }, { seconds: T0 + H, teByEgg: teStart })).toEqual({
      kind: 'cant',
      why: 'no-timeline',
    });
    // Without the exact legs: the table's legs, leg by leg, an estimate when the plan isn't Check exactly's.
    const table = onTrack({ ...p, legs: null, exact: false }, { seconds: T0 + 5 * H, teByEgg: [41, 38, 36, 37, 36] });
    expect(table).toMatchObject({ kind: 'on-schedule', rough: true, estimate: true });
    expect(onTrack({ ...p, meta: { ...p.meta!, teByEgg: undefined } }, { seconds: T0 + H, teByEgg: teStart })).toEqual({
      kind: 'cant',
      why: 'no-te',
    });
    expect(onTrack(p, { seconds: T0 - 600, teByEgg: teStart })).toEqual({ kind: 'cant', why: 'not-started', start: T0 });
    // A followed estimate (table legs, no snapshot TE per egg): leg by leg from the first leg's start TE, not "no-te".
    const est = { ...p, legs: null, exact: false, meta: null, tableLegs: p.tableLegs!.map((l, i) => (i ? l : { ...l, from: 186 })) };
    expect(onTrack(est, { seconds: T0 + 5 * H, teByEgg: [41, 38, 36, 37, 36] })).toMatchObject({ rough: true, estimate: true });
    expect(onTrack({ ...est, tableLegs: est.tableLegs.map(l => ({ ...l, from: undefined })) }, { seconds: T0 + H, teByEgg: teStart })).toEqual({
      kind: 'cant',
      why: 'no-te',
    });
    const noTE = { ...p, legs: legs.map(l => ({ ...l, shifts: l.shifts!.map(s => ({ ...s, te: undefined })) })) };
    expect(onTrack(noTE, { seconds: T0 + H, teByEgg: [41, 37, 36, 37, 36] })).toMatchObject({ rough: true });
  });

  it('a Custom run sent from another browser: simulated legs, no per-egg TE, but the plan’s start TE (meta.startTE): leg by leg, not "no-te" (1 Nov 2026)', () => {
    const board = { ...p, meta: { account: 'acc', goal: 'target 200', backupTime: T0 - 1800, startTE: 186 } };
    expect(onTrack(board, { seconds: T0 + 5 * H, teByEgg: [41, 38, 36, 37, 36] })).toMatchObject({ rough: true });
    // Without it, still "Can't tell".
    expect(onTrack({ ...board, meta: { ...board.meta, startTE: undefined } }, { seconds: T0 + 5 * H, teByEgg: [41, 38, 36, 37, 36] })).toEqual({ kind: 'cant', why: 'no-te' });
  });

  it('words the chip (planPace’s words, with the save’s time)', () => {
    const ahead = onTrack(p, { seconds: T0 + 2 * H, teByEgg: [41, 38, 36, 37, 36] });
    expect(trackWords(ahead, T0 + 3 * H, 'UTC')).toEqual({ tone: 'ok', text: '2 hours ahead, as of 7:46 PM' });
    const behind = onTrack(p, { seconds: T0 + 10 * H, teByEgg: [41, 38, 36, 37, 36] });
    expect(trackWords(behind, T0 + 10 * H, 'UTC')).toEqual({ tone: 'bad', text: '4 hours behind, as of 3:46 AM' });
    expect(trackWords({ kind: 'cant', why: 'no-timeline' }, T0, 'UTC').text).toBe("Can't tell: saved without its timeline");
    expect(trackWords({ kind: 'same-save' }, T0, 'UTC').text).toBe('Made from your latest save');
  });
});

describe('planFromSnapshot: the route the green box shows (Prefer fewer, 26 Oct 2026)', () => {
  afterEach(() => vi.unstubAllGlobals());
  // A race to 200: 3 ascensions the fastest, 2 ascensions 10 h later, 1 ascension 20 h later.
  const race: SnapLike = {
    at: (T0 - 600) * 1000,
    result: {
      best: route([188, 194, 200], T0 + 30 * H),
      byAscensions: [null, route([200], T0 + 50 * H), route([194, 200], T0 + 40 * H), route([188, 194, 200], T0 + 30 * H)],
    },
    exact: {},
    answerStart: T0,
  };
  const twelve = { kind: 'time' as const, seconds: 12 * H };

  it('a race: the route with the fewest ascensions within 12 h, no runner-up; Off: the fastest', () => {
    const p = planFromSnapshot(race, 'fastest', null, twelve)!;
    expect(p.chain).toEqual([194, 200]);
    expect(p.end).toBe(T0 + 40 * H);
    expect(p.exact).toBe(false);
    expect(p.tableLegs).toHaveLength(2);
    expect(p.runnerUp).toBeNull();
    expect(p.runnerUpHours).toBeNull();
    expect(planFromSnapshot(race, 'fastest', null, { kind: 'time', seconds: 24 * H })!.chain).toEqual([200]);
    const off = planFromSnapshot(race, 'fastest', null, PREFER_OFF)!;
    expect(off.chain).toEqual([188, 194, 200]);
    expect(off.runnerUpHours).toBe(10);
  });

  it('a date: the route with the fewest ascensions reaching the same TE; Off: the highest TE', () => {
    const deadline = T0 + 60 * H;
    const date: SnapLike = {
      ...race,
      result: {
        best: null,
        byAscensions: [],
        byDate: route([188, 194, 200], T0 + 30 * H),
        byDateByAscensions: [null, route([199], T0 + 20 * H), route([194, 200], T0 + 45 * H), route([188, 194, 200], T0 + 30 * H)],
      },
    };
    const same = planFromSnapshot(date, 'date', deadline, { kind: 'te', te: 0 })!;
    expect(same.chain).toEqual([194, 200]);
    expect(same.endTE).toBe(200);
    expect(same.instantTE).toBe(200);
    expect(same.spareHours).toBe(15);
    expect(same.runnerUp).toBeNull();
    // Within 1 TE: the 1-ascension route at 199.
    expect(planFromSnapshot(date, 'date', deadline, { kind: 'te', te: 1 })!.chain).toEqual([199]);
    const off = planFromSnapshot(date, 'date', deadline, PREFER_OFF)!;
    expect(off.chain).toEqual([188, 194, 200]);
    expect(off.spareHours).toBe(30);
  });

  it('by default the margin stored for the screen (the defaults without one): within 12 h, same TE; a stored Off', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    expect(planFromSnapshot(race, 'fastest')!.chain).toEqual([194, 200]);
    store.set(PREFER_KEY, JSON.stringify({ fastest: PREFER_OFF }));
    expect(planFromSnapshot(race, 'fastest')!.chain).toEqual([188, 194, 200]);
  });

  it('Check exactly’s prices (answers saved before 23 Oct 2026) keep their own soonest', () => {
    expect(planFromSnapshot(snap, 'fastest', null, twelve)!.chain).toEqual([190, 200]);
  });
});

describe('the ascension a save puts the account in (29 Nov 2026: Willsalt at 159 TE, plan on "ascension 2")', () => {
  // A1 ends at 190 TE at T0 + 10 h, A2 at 200 TE at T0 + 30 h (route above). The clock alone says ascension 2 from T0 + 10 h;
  // the save decides whether the account prestiged (the events' own rule: save.te >= the prestige's TE).
  const plan = planFromSnapshot(snap, 'fastest')!;
  const NOW = T0 + 12 * H;
  const saveAt = (te: number, egg: string | null = 'resilience') => ({ egg, te });

  it('a save short of the first prestige keeps the account in ascension 1, whatever the clock says', () => {
    expect(ascensionAt(plan, NOW)).toBe(2);
    expect(ascensionFromSave(plan, NOW, T0 + 1, saveAt(189))).toBe(1);
  });

  it('a save that has the first prestige is in ascension 2, and a higher TE than planned counts too', () => {
    expect(ascensionFromSave(plan, NOW, T0 + 11 * H, saveAt(190))).toBe(2);
    expect(ascensionFromSave(plan, NOW, T0 + 11 * H, saveAt(195))).toBe(2);
  });

  it('never ahead of the clock, and no save (or none loaded) is the clock as before', () => {
    expect(ascensionFromSave(plan, T0 + H, T0 + 1, saveAt(250))).toBe(1);
    expect(ascensionFromSave(plan, T0 - 1, T0 - 2, saveAt(250))).toBe(0);
    expect(ascensionFromSave(plan, NOW, T0 + 1, null)).toBe(2);
    expect(ascensionFromSave(plan, T0 + 99 * H, T0 + 1, saveAt(300))).toBe(2);
  });

  it('agrees with Next step: a prestige shown "Not done yet" is the ascension the account is still in', () => {
    const ev = planEvents(plan, NOW, saveAt(189));
    expect(ev.find(e => e.kind === 'prestige')?.notDone).toBe(true);
    expect(ascensionFromSave(plan, NOW, T0 + 1, saveAt(189))).toBe(1);
  });

  it('the table plan (no exact legs) goes by the same rule', () => {
    const table = { ...plan, legs: null, tableLegs: [{ to: 190, endTE: 190, start: T0, end: T0 + 10 * H }, { to: 200, endTE: 200, start: T0 + 11 * H, end: T0 + 30 * H }] };
    expect(ascensionFromSave(table, NOW, T0 + 1, saveAt(189))).toBe(1);
    expect(ascensionFromSave(table, NOW, T0 + 11 * H, saveAt(190))).toBe(2);
  });

  it('a fresh first ascension keeps its clock rule (the save from before its prestige: not started)', () => {
    const fresh = { ...plan, legs: plan.legs!.map((l, i) => (i === 0 ? { ...l, key: '2-sale' as never } : l)) };
    expect(ascensionFromSave(fresh, NOW, T0 - 1800, saveAt(100, null))).toBe(0);
  });

  it('a shift of the next ascension is not shown done by an egg the save already had (29 Nov 2026, Willsalt: prestige at the plan start)', () => {
    // The followed Fast run (sent from another browser, priced from a 9:01 AM save at 159 TE, plan start 5:01 PM) has A1 as a leg
    // of no length: prestige at 160 at the plan start. A2's shifts follow; one of them goes to Resilience, the egg the save was
    // on already. The save at 159 has not made the prestige, so that shift is not evidence of A2, and the prestige is not done
    // "because a later event is".
    const start = T0 + 11 * H;
    const zero = [
      leg(start, start, 190, [], { egg: 'resilience', te: 0 }),
      leg(start, T0 + 40 * H, 200, [
        { at: start + H / 2, egg: 'kindness', fromEgg: 'curiosity', te: 0 },
        { at: start + 2 * H, egg: 'resilience', fromEgg: 'kindness', te: 0 },
        { at: start + 2 * H + 60, egg: 'curiosity', fromEgg: 'resilience', te: 0 },
      ], { egg: 'curiosity', te: 0 }),
    ];
    const run = { ...plan, legs: zero, chain: [190, 200] };
    const now = start + 4 * H;
    const ev = planEvents(run, now, saveAt(189, 'resilience'));
    expect(ev.find(e => e.kind === 'prestige')).toMatchObject({ past: false, notDone: true });
    expect(ev.filter(e => e.kind === 'shift' && e.past)).toHaveLength(0);
    expect(ascensionFromSave(run, now, T0 + 1, saveAt(189, 'resilience'))).toBe(1);
    // The save that has the prestige: it is done, and the shift to the egg the save is on is shown done.
    const done = planEvents(run, now, saveAt(190, 'resilience'));
    expect(done.find(e => e.kind === 'prestige')?.past).toBe(true);
    expect(done.find(e => e.kind === 'shift' && e.egg === 'resilience')?.past).toBe(true);
    expect(ascensionFromSave(run, now, start + 3 * H, saveAt(190, 'resilience'))).toBe(2);
  });

  it('reaching the TE is not making the prestige: the save\'s CLAIMED TE decides, pending TE does not (29 Nov 2026, Willsalt: 141 claimed + 19 pending = 160)', () => {
    // Pending TE rolls into the claimed TE only when the account ascends. A save with the plan's TE only as pending has not
    // prestiged; the TE counting pending is the fallback for a save with no claimed figure.
    const NOWC = T0 + 12 * H;
    const pending = (claimed?: number) => ({ egg: 'curiosity', te: 190, ...(claimed === undefined ? {} : { claimed }) });
    expect(ascensionFromSave(plan, NOWC, T0 + 11 * H, pending(172))).toBe(1);
    expect(planEvents(plan, NOWC, pending(172)).find(e => e.kind === 'prestige')).toMatchObject({ past: false, notDone: true });
    expect(ascensionFromSave(plan, NOWC, T0 + 11 * H, pending(190))).toBe(2);
    expect(ascensionFromSave(plan, NOWC, T0 + 11 * H, pending(195))).toBe(2);
    // No claimed figure: the TE as before.
    expect(ascensionFromSave(plan, NOWC, T0 + 11 * H, pending())).toBe(2);
    expect(ascensionFromSave(plan, NOWC, T0 + 11 * H, { egg: 'curiosity', te: 189 })).toBe(1);
  });
});

describe('a fresh first leg starts with its prestige (2 Dec 2026, Willsalt at 162 TE: 141 claimed + 21 pending, "Prestige now" never shown)', () => {
  // A route sent from another browser: A1 is a fresh start (prestige at the plan start, 162 TE), its shifts follow, it ends at 197.
  // The save is older than the plan start and still short of the prestige: 141 claimed, 21 pending, on Integrity.
  const start = T0 + 11 * H;
  const fresh = (): typeof plan => {
    const a1 = { ...leg(start, start + 20 * H, 197, [
      { at: start + 0.5 * H, egg: 'kindness', fromEgg: 'integrity', te: 0 },
      { at: start + 1 * H, egg: 'integrity', fromEgg: 'kindness', te: 0 },
      { at: start + 2 * H, egg: 'kindness', fromEgg: 'integrity', te: 0 },
    ], { egg: 'kindness', te: 0 }), key: '2-sale' as never };
    return { ...plan, legs: [a1, leg(start + 21 * H, start + 40 * H, 221, [], { egg: 'kindness', te: 0 })], chain: [197, 221], meta: { ...plan.meta!, teByEgg: [30, 30, 34, 34, 34] } };
  };
  const plan = planFromSnapshot(snap, 'fastest')!;
  const NOW = start + 37 * 60;
  const sv = (claimed: number, seconds = start - 40 * 60) => ({ egg: 'integrity', te: 162, claimed, seconds });

  it('the list has a prestige at the plan start, at the TE it starts from, ahead of the shifts', () => {
    const ev = planEvents(fresh(), start - H, sv(141));
    expect(ev[0]).toMatchObject({ kind: 'prestige', at: start, te: 162, starts: true });
    expect(ev.slice(1).every(e => e.at >= start)).toBe(true);
    expect(ev.filter(e => e.kind === 'prestige' && !e.starts).map(e => e.asc)).toEqual([1]);
  });

  it('due and not made (save older than the start, claimed short of 162): "Not done yet" and Next step leads with it; the shifts after it are not', () => {
    const ev = planEvents(fresh(), NOW, sv(141));
    expect(ev[0]).toMatchObject({ kind: 'prestige', starts: true, notDone: true, past: false, next: true });
    const shifts = ev.filter(e => e.kind === 'shift');
    expect(shifts.length).toBe(3);
    expect(shifts[0]).toMatchObject({ past: false, notDone: true });
    expect(shifts.every(e => !e.past)).toBe(true);
    expect(nextStepText(ev, 'fastest', NOW, 'America/Denver')).toMatch(/^Not done yet: prestige at 162 TE \(due /);
    expect(ascensionFromSave(fresh(), NOW, start - 40 * 60, sv(141))).toBe(0);
  });

  it('the save that has made it (claimed 162, after the start): the prestige is done and the shift to the save\'s egg is shown done', () => {
    const ev = planEvents(fresh(), NOW, sv(162, start + 10 * 60));
    expect(ev[0]).toMatchObject({ kind: 'prestige', starts: true, past: true });
    expect(ev.find(e => e.kind === 'shift')?.past).toBe(false);
    expect(ascensionFromSave(fresh(), NOW, start + 10 * 60, sv(162, start + 10 * 60))).toBe(1);
  });

  // 4 Dec 2026, QA on R10.8: the instant route priced before the prestige is a fresh first leg; simulated on a save taken 30 minutes into the
  // ascension its Kindness shift is due AT the leg's start, the same instant as the start prestige. The shift sorted ahead of the prestige,
  // and "every event before the last one shown done is done too" marked it done: no Kindness in the list on the 3:09 and 3:46 PM saves.
  it('a shift due at the same instant as the start prestige comes after it, and is "Not done yet" when the save is not on its egg', () => {
    const p0 = fresh();
    const due = { ...p0, legs: [{ ...p0.legs![0], shifts: [{ at: start, egg: 'kindness', fromEgg: 'curiosity', te: 0 }, { at: start + 20 * 60, egg: 'integrity', fromEgg: 'kindness', te: 0 }] }, ...p0.legs!.slice(1)] } as typeof p0;
    const sv2 = { egg: 'curiosity', te: 162, claimed: 162, seconds: start - 60 };
    const ev = planEvents(due, start + 5 * 60, sv2);
    expect(ev[0]).toMatchObject({ kind: 'prestige', starts: true, past: true });
    const k = ev.find(e => e.kind === 'shift' && e.egg === 'kindness')!;
    expect(k).toMatchObject({ notDone: true, past: false });
    expect(k.done).toBeUndefined();
  });

  it('a continued first leg has no start prestige, and planPrestiges leaves it out', () => {
    const ev = planEvents(plan, NOW, sv(141));
    expect(ev.some(e => e.starts)).toBe(false);
    expect(planPrestiges(fresh()).map(p => p.te)).toEqual([197]);
  });
});

describe('the simulation is a fresh start while the followed route\'s Prestige now is not made (2 Dec 2026, QA on Willsalt\'s save: flipped to a continue)', () => {
  const start = T0 + 11 * H;
  const base = planFromSnapshot(snap, 'fastest')!;
  const fresh = (): typeof base => ({
    ...base,
    legs: base.legs!.map((l, i) => (i === 0 ? { ...l, key: '2-sale' as never, startTime: start, endTime: start + 20 * H, durationSeconds: 20 * H } : l)),
    meta: { ...base.meta!, teByEgg: [30, 30, 34, 34, 34] },
  });
  const sv = (claimed: number, seconds: number) => ({ egg: 'integrity', te: 162, claimed, seconds });

  it('fresh first leg, save with the claimed TE short of the start TE (141 claimed + 21 pending): unmade, even long after the start', () => {
    expect(freshStartUnmade(fresh(), sv(141, start - 40 * 60))).toBe(true);
  });

  it('a save after the start with the claimed TE short of it is unmade; once the claimed TE has it, the prestige is made and Setup\'s rule is back', () => {
    expect(freshStartUnmade(fresh(), sv(141, start + 29 * 60))).toBe(true);
    expect(freshStartUnmade(fresh(), sv(162, start + 29 * 60))).toBe(false);
    expect(freshStartUnmade(fresh(), sv(170, start + 3 * H))).toBe(false);
  });

  it('a post-prestige save is made whatever the plan start says (3 Dec 2026, 2:24 PM save: claimed 162 = the start TE, plan start re-anchored to 2:31 PM)', () => {
    // The route re-priced from the newer save starts "now" (after that save was taken), so "the save is from before the start" is no
    // sign of an unmade prestige: the claimed TE is. A second prestige (the double prestige to re-equip, claimed unchanged) is the same.
    const anchored = start + 7 * 60;
    expect(freshStartUnmade(fresh(), sv(162, start - 7 * 60))).toBe(false);
    expect(freshStartUnmade(fresh(), sv(162, anchored - 7 * 60))).toBe(false);
    const row = planEvents(fresh(), anchored + 22 * 60, sv(162, start - 7 * 60)).find(e => e.starts)!;
    expect(row.past).toBe(true);
    expect(row.notDone).toBeUndefined();
    // And the header's ascension: 1, not "not started" (the clock rule's save-before-the-start test).
    expect(ascensionFromSave(fresh(), anchored + 22 * 60, start - 7 * 60, sv(162, start - 7 * 60))).toBe(1);
    expect(ascensionFromSave(fresh(), anchored + 22 * 60, start - 7 * 60, sv(141, start - 7 * 60))).toBe(0);
  });

  it('a continued first leg, no save, or a TE not known: never', () => {
    expect(freshStartUnmade(base, sv(141, start - 40 * 60))).toBe(false);
    expect(freshStartUnmade(fresh(), null)).toBe(false);
    const noTE = { ...fresh(), meta: { ...base.meta!, teByEgg: undefined } } as typeof base;
    expect(freshStartUnmade(noTE, sv(141, start - 40 * 60))).toBe(false);
  });

  it('agrees with the list: unmade exactly when the start row is not past', () => {
    for (const [claimed, seconds] of [[141, start - 40 * 60], [141, start + 29 * 60], [162, start + 29 * 60], [162, start - 40 * 60]] as const) {
      const save = sv(claimed, seconds);
      const row = planEvents(fresh(), start + 40 * 60, save).find(e => e.starts)!;
      expect(freshStartUnmade(fresh(), save)).toBe(!row.past);
    }
  });

  it('wiring: the simulation is asked as a fresh start (setup key, inputs, no forced build-up, no "fresh is sooner" card) while unmade', () => {
    const src = readFileSync(path.resolve(__dirname, '../composables/useNowPage.ts'), 'utf8');
    expect(src).toContain('const freshOpen = !!p && hasSave.value && freshStartUnmade(p, {');
    expect(src).toContain("const fastest = !freshOpen && store.firstAscension !== 'fresh' && fastestFor(acct, route[0]);");
    expect(src).toContain("const keepGoing = !freshOpen && !fastest && store.firstAscension === 'auto';");
    expect(src).toContain("const firstSetting = freshOpen ? 'fresh' : keepGoing ? 'buildup' : store.firstAscension;");
    expect(src).toContain("const building = !fastest && !!saveBuildLeft.value?.length && firstSetting !== 'fresh';");
    expect(src).toContain("const keep = b.keepGoing && !side ? { firstAscension: 'buildup' as const } : {};");
    expect(src).toContain("b.fastest ? FASTEST_SETUP : b.firstSetting);");
    expect(src).toContain("const fresh = b.freshOpen ? { firstAscension: 'fresh' as const } : {};");
    expect(src).toContain('setting: b.firstSetting,');
  });
});

describe('wiring: a followed route with exact legs priced on an older save (3 Dec 2026, Willsalt: Next step shifted 20 minutes late)', () => {
  const src = readFileSync(path.resolve(__dirname, '../composables/useNowPage.ts'), 'utf8');
  it('the current ascension is simulated on the newest save, and its shifts and Next step replace the run\'s', () => {
    expect(src).toContain('return !!fs?.plan?.plan.legs && typeof saved === \'number\' && saved > 0 && saved + 60 < saveSeconds.value;');
    expect(src).toContain('exactLegs: !!p?.legs && !olderExact.value, planWanted: buildUpWanted.value');
    expect(src).toContain('trackerOnly: !!p?.legs && !olderExact.value');
    expect(src).toContain('const simForTrackerOnly = computed(() => !!followState.value?.plan?.plan?.legs && !olderExact.value);');
    expect(src).toContain('olderExact.value && shifted.followed ? withSimShifts(shifted.plan, sim.leg, currentEgg.value)');
    expect(src).toContain('if (!p || (p.legs && olderExact.value && cardPlan.value?.followed))');
    expect(src).toContain('(!cardPlan.value || olderExact.value) && (simRequest.value?.route.length ?? 0) > 1');
  });
});

describe('a prestige the save shows done is not "load a newer save" (3 Dec 2026, the 2:24 PM save: claimed 162, start row done)', () => {
  const start = T0 + 11 * H;
  const run = (): ReturnType<typeof planFromSnapshot> & object => {
    const base = planFromSnapshot(snap, 'fastest')!;
    return {
      ...base,
      legs: base.legs!.map((l, i) => (i === 0 ? { ...l, key: '2-sale' as never, startTime: start, endTime: start + 20 * H, durationSeconds: 20 * H } : l)),
      meta: { ...base.meta!, teByEgg: [30, 30, 34, 34, 34] },
    };
  };
  const NOW = start + 30 * 60;

  it('done: the save has it (the start row, claimed 162), and the prestige at a later leg\'s end when the save shows it', () => {
    const row = planEvents(run(), NOW, { egg: 'integrity', te: 162, claimed: 162 }).find(e => e.starts)!;
    expect(row).toMatchObject({ past: true, done: true });
  });

  it('not done: no save (the clock\'s word only), and a prestige the save can\'t confirm', () => {
    expect(planEvents(run(), NOW, null).find(e => e.starts)).toMatchObject({ past: true });
    expect(planEvents(run(), NOW, null).find(e => e.starts)!.done).toBeUndefined();
  });

  it('wiring: the table says "load a newer save" only for a past prestige the save does not show done', () => {
    const vue = readFileSync(path.resolve(__dirname, '../components/myruns/EventsTable.vue'), 'utf8');
    expect(vue).toContain(`<p v-if="e.past && !e.done && e.kind === 'prestige'" class="text-small text-amber-800">`);
  });
});

