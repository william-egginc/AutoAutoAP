/**
 * The build-up tracker's list (lib/buildUpTracker.ts) against the format oracle (notes/jordan-a2-buildup-2026-10-29.md
 * section D). Fixed clock, placeholder plan (buildUpTracker.fixture.ts), no wall-clock waits. The buys differ from
 * the oracle's (it re-timed a library plan); where the fixture makes the same buys at the same times, the lines must
 * be the oracle's lines exactly (its bold marks stripped), but for one thing: research ranges. The oracle writes them
 * as Reliability's tracker does ('Crystalline Shelling 59-67', 'Grav Plating 18'); ours follow the Manual Planner
 * (spec-rangewords, R7: 'Crystalline Shelling (58 → 67)', 'Grav Plating (17 → 18)', from the level before the buy;
 * lib/buildUpWords.ts), so `oracle()` turns the oracle's research ranges into that form and the rest stays verbatim.
 */
import { describe, expect, it, beforeEach, vi } from 'vitest';
import {
  buildUpTracker,
  buildPart,
  gapWords,
  lineText,
  rangeWords,
  readTicks,
  ticksKey,
  trackerSummary,
  writeTicks,
  clock12,
  type TrackerResult, CHECK_IN_GAP } from './buildUpTracker';
// These pin what they pin under the pre-window 60 s rule (`gapSeconds`): the check-in window (13 Dec 2026) is pinned in buildUpTracker.window.spec.ts.
import { fixtureActions, fixturePlan, HOURS, mt, NO_BUY_TIME, ZONE } from './buildUpTracker.fixture';
import type { BuildUpAction } from '@/search/buildUpActions';

const NOW = mt(10, 30, 12, 10);

function run(over: Partial<Parameters<typeof buildUpTracker>[0]> = {}): TrackerResult {
  const p = fixturePlan();
  return buildUpTracker({ gapSeconds: CHECK_IN_GAP,
    actions: p.actions,
    zone: ZONE,
    hours: HOURS,
    siloSeconds: p.siloSeconds,
    startSilos: p.start?.siloCount,
    startEgg: p.start?.egg,
    now: NOW,
    sendShips: false, // the oracle (Jordan's A2 build-up) has no "send your ships" line: its own spec is buildUpTracker.sendships.spec.ts
    ...NO_BUY_TIME, // the oracle's FORMAT is pinned here; the buying times have their own spec (buildUpTracker.buytime.spec.ts)
    ...over,
  });
}
const texts = (r: TrackerResult) => r.lines.map(lineText);
/** The oracle's research line ranges in the Manual Planner's form: 'Name 59-67' → 'Name (58 → 67)', 'Name 18' →
 *  'Name (17 → 18)'. Only plain (research) buy lines: bold lines keep their slots and silos as they are. */
const manualRanges = (s: string) =>
  s.replace(/(· buy )([^*·]+?)( · |$)/, (_m, pre: string, list: string, post: string) =>
    pre + list.split(', ').map(p => p.replace(/ (\d+)(?:-(\d+))?$/, (_n, a: string, b?: string) => ` (${Number(a) - 1} → ${b ?? a})`)).join(', ') + post
  );
const oracle = (s: string) => manualRanges(s).replace(/\*\*/g, '');

describe('buildUpTracker: the oracle format (section D)', () => {
  // A research line reads in the game's order since 5 Dec 2026 (buildUpTracker.order.spec.ts): the oracle's 8:47 AM line is
  // written here with Crystalline Shelling (tier 12) before Autonomous Vehicles; the buys, the times and the ranges are the oracle's.
  const r = run();
  // The oracle has no sale-end tag: 9:49 AM is inside the sale's last 30 minutes, so our line carries it since 6 Dec 2026
  // (buildUpTracker.timing.spec.ts); it is left out here, the buys, times and ranges are what the oracle says.
  const all = texts(r).map(t => t.replace(' (Before the sale ends)', ''));

  it.each([
    '8:47 AM · buy Grav Plating 18, Crystalline Shelling 59-67, Autonomous Vehicles 2 · offline 14 min',
    '9:01 AM · buy Crystalline Shelling 84, Telepathic Will 11',
    '9:01 AM · **shift to Kindness** · offline 1 min',
    '9:02 AM · **buy 14 Hyperloop Trains (slots 1-14), cars to 5** · offline 1 min',
    '9:03 AM · **buy 2 Hyperloop Trains (slots 15-16), cars to 5** · offline 1 min',
    '9:04 AM · **buy 1 Hyperloop Train (slot 17), cars to 5**',
    '9:04 AM · **shift to Integrity** · offline 1 min',
    '9:05 AM · **buy Planet Portal in hab slot 1**',
    '9:05 AM · **buy Chicken Universe in hab slot 1** · offline 1 min',
    '9:06 AM · **buy Chicken Universe in hab slot 2**',
    '9:06 AM · **buy Chicken Universe in hab slot 4**',
    '9:06 AM · **shift to Curiosity** · offline 1 min',
    '9:35 AM · buy Atomic Purification 24',
    'wait for the sale: offline until Fri Oct 30 10:00 AM (25 min)',
    '10:00 AM · **research sale starts**',
    '10:30 AM · buy Eggsistor Miniturization 27 · offline 1 h 33 min',
    '12:03 PM · buy Graviton Coupling 3',
    '12:03 PM · **shift to Kindness**',
    '12:03 PM · **train cars: all 17 trains to 8**',
    '12:03 PM · **shift to Resilience**',
    '12:03 PM · **buy silos #2-5** · offline 1 min',
    '12:04 PM · **buy silos #6-8** · offline 12 min',
    '12:16 PM · **buy silo #9**',
    '12:16 PM · **shift to Curiosity** · offline 1 min',
    '12:57 AM · buy Timeline Diversion 41 · offline 6 h 3 min',
    '9:49 AM · buy Timeline Diversion 42 · offline 22 h 57 min',
    '10:00 AM · **research sale ends**',
    '7:46 AM · **last Sunday check-in: collect, then go offline until Mon 10:01 AM (26 h 15 min)**',
    '10:01 AM · **back online inside the 2x event (nothing to buy)**',
    'wait for the sale: offline until Fri Nov 6 10:00 AM (3 d 23 h 59 min) (open the farm once a day; nothing to buy)',
    '10:00 AM · **shift to Humility**',
    '10:00 AM · **set swap: equip the ELR set**',
  ])('has the oracle line %s', line => {
    expect(all).toContain(oracle(line));
  });

  it("the oracle's research ranges in the Manual Planner's form", () => {
    expect(oracle('8:47 AM · buy Grav Plating 18, Crystalline Shelling 59-67, Autonomous Vehicles 2 · offline 14 min')).toBe(
      '8:47 AM · buy Grav Plating (17 → 18), Crystalline Shelling (58 → 67), Autonomous Vehicles (1 → 2) · offline 14 min'
    );
    expect(oracle('9:02 AM · **buy 14 Hyperloop Trains (slots 1-14), cars to 5** · offline 1 min')).toBe('9:02 AM · buy 14 Hyperloop Trains (slots 1-14), cars to 5 · offline 1 min');
  });

  it('merges research per check-in, tiers apart, plan order', () => {
    expect(all).toContain(
      '8:42 AM · buy Comfortable Nests (0 → max), Excitable Chickens (0 → max), Bigger Eggs (0 → 1), Internal Hatchery Expansion (tier 5) (0 → max), Internal Hatchery Expansion (tier 7) (0 → 5) · offline 5 min'
    );
  });

  it('bold lines: shifts, trains, cars, habs, silos, the set swap, the prestige, the silo trick; research is granular', () => {
    for (const l of r.lines) {
      if (['shift', 'trains', 'trainCars', 'hab', 'silo', 'setSwap', 'prestige', 'siloTrick', 'back'].includes(l.kind)) expect(l.bold, l.text).toBe(true);
      if (l.kind === 'research') expect(l.granular && !l.bold).toBe(true);
    }
  });

  it('check-ins are at least 1 minute apart, never before the planned time', () => {
    const at = r.checkIns.map(c => c.at);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(60);
    // Every planned buy is at or after its own time: the earliest check-in is the prestige.
    expect(at[0]).toBe(mt(10, 30, 8, 41));
  });

  it('each offline tail equals the next check-in time minus its own (as shown)', () => {
    const ci = r.lines.filter(l => l.checkIn >= 0);
    for (const l of ci) {
      if (!l.tail) continue;
      const next = r.checkIns[l.checkIn + 1];
      expect(l.tail).toBe(`offline ${gapWords(Math.floor(next.at / 60) * 60 - Math.floor(l.at / 60) * 60)}`);
    }
  });

  it('sale buys are fixed to the clock: the engine said 9:59:58, the line says 10:00 AM', () => {
    expect(all).toContain('10:00 AM · buy Eggsistor Miniturization (15 → 22), Neural Net Refinement (9 → 11) · offline 30 min');
  });

  it('nothing inside the night: a buy due at 3:10 AM is at 7:00 AM, still before the sale ends', () => {
    expect(all).toContain('7:00 AM · buy Wormhole Dampening (11 → 12), Eggsistor Miniturization (39 → 40) · offline 2 h 49 min');
    for (const c of r.checkIns) {
      const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', hourCycle: 'h23' }).format(c.at * 1000));
      expect(h >= 1 && h < 7, clock12(c.at, ZONE)).toBe(false);
    }
  });

  it('the build-up stops at the first wait for TE', () => {
    expect(buildPart(fixtureActions()).some(a => a.id === 'wait_for_te')).toBe(false);
    expect(r.lines[r.lines.length - 1].text).toBe('set swap: equip the ELR set');
    expect(r.lines[r.lines.length - 1].tail).toBe('');
  });

  it('days in the zone with the clock change noted and the right check-in counts', () => {
    expect(r.days.map(d => d.title)).toEqual(['Fri Oct 30', 'Sat Oct 31', 'Sun Nov 1', 'Mon Nov 2', 'Fri Nov 6', 'Sat Nov 7', 'Sun Nov 8', 'Mon Nov 9', 'Fri Nov 13']);
    expect(r.days[2].clockNote).toBe('clocks go back 1 h at 2:00 AM');
    expect(r.days.filter(d => d.clockNote).length).toBe(1);
    expect(r.days.reduce((n, d) => n + d.checkIns, 0)).toBe(r.checkIns.length);
  });

  it('today and the next day with check-ins start open, the others collapsed', () => {
    expect(r.days.filter(d => d.openByDefault).map(d => d.title)).toEqual(['Fri Oct 30', 'Sat Oct 31']);
    const later = run({ now: mt(11, 3, 12, 0) });
    expect(later.days.filter(d => d.openByDefault).map(d => d.title)).toEqual(['Fri Nov 6']);
  });
});

describe('buildUpTracker: set swaps only on Humility', () => {
  it('the starting set (equipped at the prestige, before any shift) is not a swap: said on the prestige line, no note', () => {
    const r = run();
    expect(lineText(r.lines[0])).toBe('8:41 AM · prestige: start the ascension on Curiosity (earnings set on) · offline 1 min');
    expect(r.days[0].lines.filter(l => l.kind === 'note' && /8:41/.test(l.time))).toHaveLength(0);
  });
  it('drops a swap made off Humility during the build-up, with a note after the check-in\'s own lines', () => {
    const r = run();
    expect(r.droppedSwaps).toBe(1);
    const notes = r.lines.filter(l => l.kind === 'note');
    expect(notes.map(l => lineText(l))).toEqual(['12:03 PM · set swap left out: sets are swapped only on Humility (the plan had it on Resilience)']);
    expect(notes[0].tickable).toBe(false);
    // The offline tail stays on the check-in's last own line.
    expect(texts(r)).toContain('12:03 PM · buy silos #2-5 · offline 1 min');
  });
  it("H1's update + equip of the ELR set on Humility is one bold line", () => {
    const swaps = run().lines.filter(l => l.kind === 'setSwap');
    expect(swaps.map(l => lineText(l))).toEqual(['10:00 AM · set swap: equip the ELR set']);
    expect(swaps[0].bold).toBe(true);
  });
});

describe('buildUpTracker: the silo trick against the silo time S', () => {
  it('claims it when the stretch fits, with the spare', () => {
    const t = run().lines.filter(l => l.kind === 'siloTrick');
    expect(t).toHaveLength(2);
    expect(t[0].sub).toBe('27 h of silos, 45 min spare');
  });

  it('silos too short (S = 9 h): no trick, a warning, the plan as it is', () => {
    const r = run({ siloSeconds: 3600 });
    expect(r.lines.some(l => l.kind === 'siloTrick' || l.kind === 'back')).toBe(false);
    // The silo warnings only: the "Tight:" flag on a sale buy with minutes left (buildUpTracker.saleedge.spec.ts) is another warning.
    const w = r.lines.filter(l => l.kind === 'warning' && !/^Tight:/.test(l.text));
    expect(w.length).toBe(2);
    // 9 h back from Mon 10:01 am is inside the night: going offline at 12:59 am, the last awake minute, is 2 min too long.
    expect(w[0].text).toBe(
      'Your silos hold 9 h: going offline Mon Nov 2 12:59 AM does not reach Mon Nov 2 10:01 AM. No silo trick this week: check in as planned.'
    );
  });

  it('S unknown: a warning, no trick', () => {
    const r = run({ siloSeconds: null });
    expect(r.lines.some(l => l.kind === 'siloTrick')).toBe(false);
    expect(r.lines.filter(l => l.kind === 'warning' && !/^Tight:/.test(l.text))[0].text).toMatch(/silo time is not known/);
  });

  it('a check-in inside the stretch: no trick', () => {
    const extra: BuildUpAction = { t: mt(11, 1, 18, 0), kind: 'research', label: 'Eggsistor Miniturization', id: 'eggsistor', fromLevel: 40, level: 41 };
    const r = run({ actions: [...fixtureActions(), extra].sort((a, b) => a.t - b.t) });
    const sun = r.days.find(d => d.title === 'Sun Nov 1')!;
    expect(sun.lines.some(l => l.kind === 'siloTrick')).toBe(false);
    expect(sun.lines.some(l => l.kind === 'warning' && /check-in at Sun Nov 1 6:00 PM/.test(l.text))).toBe(true);
  });
});

describe('buildUpTracker: no hours, other zones', () => {
  it('without hours a night buy stays at its time', () => {
    const r = run({ hours: null });
    expect(texts(r)).toContain('3:10 AM · buy Wormhole Dampening (11 → 12) · offline 2 h 10 min');
  });

  it('a player in another zone sees the same sale at their clock', () => {
    const r = run({ zone: 'Europe/London' });
    expect(texts(r)).toContain('wait for the sale: offline until Fri Oct 30 4:00 PM (25 min)');
  });
});

describe('words', () => {
  it('gapWords and rangeWords', () => {
    expect(gapWords(60)).toBe('1 min');
    expect(gapWords(3600)).toBe('1 h');
    expect(gapWords(93 * 60)).toBe('1 h 33 min');
    expect(gapWords((3 * 1440 + 23 * 60 + 59) * 60)).toBe('3 d 23 h 59 min');
    expect(rangeWords([3, 1, 2, 5])).toBe('1-3, 5');
  });
});

describe('ticks', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      clear: () => m.clear(),
    });
  });
  it('are stored per account and ascension, and restored; the summary counts whole check-ins', () => {
    const r = run();
    const multi = r.checkIns.find(c => c.keys.length > 1)!;
    // The first check-in whole, and half of a two-line one: one check-in bought.
    const t = new Set([...r.checkIns[0].keys, multi.keys[0]]);
    writeTicks('acct', 1000, t);
    expect(localStorage.getItem(ticksKey('acct', 1000))).not.toBeNull();
    expect([...readTicks('acct', 1000)].sort()).toEqual([...t].sort());
    expect(readTicks('acct', 2000).size).toBe(0);
    const s = trackerSummary(r, readTicks('acct', 1000));
    expect(s.done).toBe(1);
    // With the plan's lines: check-ins before the last one with a ticked line were skipped, so the half-ticked one is next (4 Dec 2026).
    expect(s.next).toBe(multi);
    expect(trackerSummary({ checkIns: r.checkIns }, readTicks('acct', 1000)).next).toBe(r.checkIns[1]);
  });
  // 4 Dec 2026, QA on Willsalt's 10:22 AM save: "26 of 55 check-ins done · next 11:22 PM (11 h 6 min ago)". The 11:22 PM check-in is one
  // unbought all-cheap-sweep line, and every check-in after it was bought: it was skipped, or optional, not what the player is waiting on.
  it('next skips an all-cheap-sweep check-in and check-ins before the last one with a bought line (the same rule as "behind")', () => {
    const L = (key: string, sweep?: boolean[]) => ({ key, ...(sweep ? { sweep } : {}) });
    const r = {
      checkIns: [1, 2, 3, 4, 5].map(i => ({ at: i * 100, keys: [`k${i}`] })),
      lines: [L('k1'), L('k2', [true]), L('k3'), L('k4'), L('k5', [true])],
    } as unknown as Parameters<typeof trackerSummary>[0];
    // k1 (a real buy) not bought, k2 (sweep) not bought, k3 bought, k4 not bought, k5 (sweep) not bought: waiting on k4.
    expect(trackerSummary(r, new Set(['k3'])).next).toBe(r.checkIns[3]);
    // Nothing bought: the first real check-in, the sweep one before it is optional... k1 is first anyway.
    expect(trackerSummary(r, new Set()).next).toBe(r.checkIns[0]);
    // The first check-in is a sweep: skipped even with nothing bought.
    const first = { checkIns: r.checkIns, lines: [L('k1', [true]), L('k2'), L('k3'), L('k4'), L('k5')] } as unknown as typeof r;
    expect(trackerSummary(first, new Set()).next).toBe(r.checkIns[1]);
    // Only sweep check-ins left: nothing to wait on, null; the count of done check-ins is as it was.
    const s = trackerSummary(r, new Set(['k1', 'k3', 'k4']));
    expect(s.next).toBeNull();
    expect(s.done).toBe(3);
    // A mixed check-in (a real line among sweep ones) still counts.
    const mixed = { checkIns: [{ at: 1, keys: ['m1', 'm2'] }], lines: [L('m1', [true]), L('m2', [false, true])] } as unknown as typeof r;
    expect(trackerSummary(mixed, new Set()).next).toBe(mixed.checkIns[0]);
  });
  it('a broken record reads as none', () => {
    localStorage.setItem(ticksKey('acct', 1), '{nope');
    expect(readTicks('acct', 1).size).toBe(0);
  });
});
