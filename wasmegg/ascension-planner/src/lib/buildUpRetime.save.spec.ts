/**
 * THE RE-TIME ON WILLSALT'S REAL SAVES OF 4 DEC 2026 (ID-scrubbed, ~/code/aaap-tools/saves): the plan for the 2:19 PM save
 * has "7:41 PM buy Atomic Purification (28 → 29)" and "9:04 PM Eggsistor (24 → 25)"; the plan for the 7:48 PM save (the
 * doubler had lapsed, he was about 10 minutes short) has them later. The 2:19 PM plan re-timed from the 7:48 PM one shows
 * the later times, with every buy still there in the same order, the bought part and the plan's start untouched.
 * The clock of both runs is the save + 10 minutes (what `useCurrentSim` is given), so the first overdue buy is "now".
 *
 * SKIPPED when the saves are absent, and unless AAP_SLOW_SPECS=1:
 *   AAP_SLOW_SPECS=1 TZ=America/Denver npx vitest run src/lib/buildUpRetime.save.spec.ts
 */
import '../../scripts/node-shims';

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { markRaw } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { resolveColleggtibleContracts } from 'lib';
import { initPlanFuture } from '@/lib/modes/planFuture';
import { useChainSearchStore } from '@/stores/chainSearch';
import { createChainEvaluator } from '@/search/chain';
import { buildUpPlanFromSegments } from './followSim';
import { buildUpTracker } from './buildUpTracker';
import { retimePlan } from './buildUpRetime';

const DIR = process.env.AAP_SAVES ?? join(homedir(), 'code/aaap-tools/saves');
const f1419 = join(DIR, 'alt-2026-12-04-1419.json');
const f1948 = join(DIR, 'alt-2026-12-04-1948.json');

describe.skipIf(!existsSync(f1419) || !existsSync(f1948) || !process.env.AAP_SLOW_SPECS)('re-time on the real saves of 4 Dec 2026 (1419 → 1948)', () => {
  afterAll(() => vi.useRealTimers());

  async function planFor(path: string) {
    const backup = JSON.parse(readFileSync(path, 'utf8'));
    const now = Math.floor(backup.approxTime) + 600;
    vi.useFakeTimers({ now: now * 1000, toFake: ['Date'] });
    setActivePinia(createPinia());
    backup.eiUserId = 'EI0000000000000000';
    resolveColleggtibleContracts(backup);
    await initPlanFuture('file', markRaw(backup));
    const store = useChainSearchStore();
    store.setFirstAscension('buildup');
    store.pinPlanStart(now);
    const inputs = store.collectInputs();
    const route = createChainEvaluator(inputs).evaluate([197], { keepPurchases: true })!;
    const plan = buildUpPlanFromSegments(route.legs, { accountKey: 'acct-synthetic', siloSeconds: 0 })!;
    return { plan: { ...plan, from: { backupTime: Math.floor(backup.approxTime) } }, now };
  }
  const linesOf = (plan: { actions: never[] | unknown[]; start?: { siloCount: number; egg: string } }, now: number) =>
    buildUpTracker({ actions: plan.actions as never, zone: 'America/Denver', hours: null, siloSeconds: 0, startSilos: plan.start?.siloCount ?? null, startEgg: plan.start?.egg ?? null, now }).lines;
  const clock = (t: number) => new Date(t * 1000).toLocaleTimeString('en-US', { timeZone: 'America/Denver', hour: 'numeric', minute: '2-digit' });

  it('Atomic Purification 28 → 29 and Eggsistor 24 → 25 move to the 7:48 PM save\'s times; the buys and their order stay', async () => {
    const a = await planFor(f1419);
    const b = await planFor(f1948);
    const before = linesOf(a.plan, b.now);
    const old = (what: string) => before.find(l => l.kind === 'research' && l.text.includes(what))!;
    expect(old('Atomic Purification (28 → 29)').time).toBe('7:41 PM');
    expect(old('Eggsistor Miniturization (24 → 25)').time).toBe('9:04 PM');

    const r = retimePlan(a.plan, b.plan)!;
    expect(r, 'the plan moved').not.toBeNull();
    const after = linesOf(r.plan, b.now);
    const nowLine = (what: string) => after.find(l => l.kind === 'research' && l.text.includes(what))!;
    // The harness clock is 7:58 PM (save + 10 min): the overdue buy is due at once. Wonky, on the live page, said 7:52 PM.
    expect(clock(r.plan.actions.find(x => x.id === 'atomic_purification' && x.level === 29)!.t)).toBe(clock(b.plan.actions.find(x => x.id === 'atomic_purification' && x.level === 29)!.t));
    expect(nowLine('Eggsistor Miniturization (24 → 25)').time).toBe(clock(b.plan.actions.find(x => x.id === 'eggsistor' && x.level === 25)!.t));
    expect(nowLine('Eggsistor Miniturization (24 → 25)').time).toBe('9:17 PM');

    // The same buys in the same order; the bought part (before the 7:48 PM save) is as it was.
    // The unbought buys (those the 7:48 PM save's plan still holds), in the kept order; what is bought keeps its early place.
    const player = new Set(['research', 'vehicle', 'trainCar', 'hab', 'silo', 'shift', 'prestige', 'artifactSet']);
    const sig = (x: { kind: string; id?: string; level?: number; count?: number; slot?: number; itemId?: number }) => `${x.kind} ${x.id ?? ''} ${x.level ?? x.count ?? ''} ${x.slot ?? ''} ${x.itemId ?? ''}`;
    const inFresh = new Set(b.plan.actions.map(sig));
    const words = (xs: typeof r.plan.actions) => xs.filter(x => player.has(x.kind) && inFresh.has(sig(x))).map(x => `${x.kind} ${x.id ?? ''} ${x.level ?? x.count ?? ''} ${x.slot ?? ''}`);
    expect(words(r.plan.actions)).toEqual(words(a.plan.actions));
    // Waits and events (the game's times) are all still there, with their own times.
    const fixed = (xs: typeof r.plan.actions) => xs.filter(x => !player.has(x.kind)).map(x => `${x.kind} ${x.id ?? ''} ${x.t}`).sort();
    expect(fixed(r.plan.actions)).toEqual(fixed(a.plan.actions));
    const gone = a.plan.actions.map((x, i) => ({ x, i })).filter(({ x }) => x.kind !== 'wait' && !inFresh.has(sig(x)));
    expect(gone.length, 'some of the 2:19 PM plan is already bought at 7:48 PM').toBeGreaterThan(0);
    const keeps = new Set(r.plan.actions.map(x => `${sig(x)} @${x.t}`));
    for (const { x } of gone) expect(keeps.has(`${sig(x)} @${x.t}`), `${sig(x)} keeps its time`).toBe(true);
    expect(r.plan.start).toEqual(a.plan.start);
    // The player's actions (not waits, events or the engine's own notes) never go backwards in time.
    const ts = r.plan.actions.filter(x => player.has(x.kind)).map(x => x.t);
    expect(ts).toEqual([...ts].sort((x, y) => x - y));
  }, 900_000);
});

/**
 * THE SAME FOR THE SALE-END ORDER (4 Dec 2026, 10:45 PM): Willsalt's plan from the 3 Dec 11:21 PM save, priced with awake hours
 * 10 AM-12 AM, re-timed from the 10:36 PM save's plan priced with the Setup he has now (8 AM-1 AM): Atomic Purification
 * 29 → 30 is bought at 8:00 AM, before the research sale ends (Sat 10:00 AM), not at 12:15 PM at full price. The simulation holds
 * its buys to the hours it is priced with, so the tracker's times are the hours of the plan they came from: a plan priced
 * with 10-0 shows the 12:15 PM line, which is why a plan must be timed again when the Setup changes (retimedKey).
 * Both passed before the key: the key decides WHEN the plan is re-timed, the re-time itself already took the new times.
 *   AAP_SLOW_SPECS=1 TZ=America/Denver npx vitest run src/lib/buildUpRetime.save.spec.ts
 */
const f2321 = join(DIR, 'alt-2026-12-03-2321.json');
const f2236 = join(DIR, 'alt-2026-12-04-2236.json');
describe.skipIf(!existsSync(f2321) || !existsSync(f2236) || !process.env.AAP_SLOW_SPECS)('sale-end order on the real saves (priced 10-0, Setup 8-1)', () => {
  afterAll(() => vi.useRealTimers());
  async function planFor(path: string, hours: [number, number]) {
    const backup = JSON.parse(readFileSync(path, 'utf8'));
    const now = Math.floor(backup.approxTime) + 600;
    vi.useFakeTimers({ now: now * 1000, toFake: ['Date'] });
    setActivePinia(createPinia());
    backup.eiUserId = 'EI0000000000000000';
    resolveColleggtibleContracts(backup);
    await initPlanFuture('file', markRaw(backup));
    const store = useChainSearchStore();
    store.setFirstAscension('buildup');
    store.scheduleEnabled = true;
    store.availableFrom = hours[0];
    store.availableTo = hours[1];
    store.pinPlanStart(now);
    const route = createChainEvaluator(store.collectInputs()).evaluate([197], { keepPurchases: true })!;
    const plan = buildUpPlanFromSegments(route.legs, { accountKey: 'acct-synthetic', siloSeconds: 0 })!;
    return { plan: { ...plan, from: { backupTime: Math.floor(backup.approxTime) } }, now };
  }
  const hours = (from: number, to: number) => ({ days: [], fromHour: from, toHour: to, timezone: 'America/Denver' });
  const linesOf = (plan: { actions: unknown[]; start?: { siloCount: number; egg: string } }, now: number, h: ReturnType<typeof hours>) =>
    buildUpTracker({ actions: plan.actions as never, zone: 'America/Denver', hours: h, siloSeconds: 0, startSilos: plan.start?.siloCount ?? null, startEgg: plan.start?.egg ?? null, now }).lines;
  const clock = (t: number) => new Date(t * 1000).toLocaleTimeString('en-US', { timeZone: 'America/Denver', hour: 'numeric', minute: '2-digit' });
  const ap = (xs: { id?: string; level?: number; t: number }[]) => xs.find(x => x.id === 'atomic_purification' && x.level === 30)!;

  it('re-timed from the plan priced with the current hours: Atomic Purification 29 → 30 at 8:00 AM, before the sale ends', async () => {
    const kept = await planFor(f2321, [10, 0]);
    const fresh = await planFor(f2236, [8, 1]);
    const r = retimePlan(kept.plan, fresh.plan, 'key-8-1');
    expect(clock(ap(r.plan.actions).t)).toBe(clock(ap(fresh.plan.actions).t));
    const line = linesOf(r.plan, fresh.now, hours(8, 1)).find(l => l.kind === 'research' && l.text.includes('Atomic Purification (29 → 30)'))!;
    expect(line.time).toBe('8:00 AM');
    const saleEnd = linesOf(r.plan, fresh.now, hours(8, 1)).findIndex(l => l.kind === 'saleEnd');
    expect(linesOf(r.plan, fresh.now, hours(8, 1)).indexOf(line)).toBeLessThan(saleEnd);
  }, 900_000);

  it('re-timed from a plan priced with 10-0 it is the 12:15 PM line, after the sale (the hours are in the plan it came from)', async () => {
    const kept = await planFor(f2321, [10, 0]);
    const fresh = await planFor(f2236, [10, 0]);
    const r = retimePlan(kept.plan, fresh.plan, 'key-10-0');
    const line = linesOf(r.plan, fresh.now, hours(8, 1)).find(l => l.kind === 'research' && l.text.includes('Atomic Purification (29 → 30)'))!;
    expect(line.time).toBe('12:15 PM');
  }, 900_000);
});
