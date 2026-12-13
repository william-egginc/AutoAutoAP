/**
 * "SEND YOUR SHIPS" AT THE HUMILITY STOP (Jordan, 9 Dec 2026, screenshot of his alt's tracker on live: "my runs forgot to include
 * sending ships ... I'll do sending my ships out and THEN I'll switch to kindness"). The H1 check-in goes research, shift to
 * Humility, set swap, shift to Kindness at the same minute; in real life the ships go out between the swap and the shift off.
 * Display only: a bold line (hand tick, nothing the save can tick) and a time allowance on that check-in, an ESTIMATE (nothing is
 * measured on virtue: 4 s to open the missions screen + 8 s a launch, 3 launches). On by default; `sendShips: false` is the Setup
 * tick's skip. The route's dates, and the actions, are untouched. The words are a DRAFT (lib/sendShipsWords.ts).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUY_SECONDS_SHIP_LAUNCH,
  BUY_SECONDS_SHIPS_OPEN,
  SHIP_LAUNCHES,
  buildUpTracker,
  type TrackerResult, CHECK_IN_GAP } from './buildUpTracker';
// These pin what they pin under the pre-window 60 s rule (`gapSeconds`): the check-in window (13 Dec 2026) is pinned in buildUpTracker.window.spec.ts.
import { mt, NO_BUY_TIME, ZONE } from './buildUpTracker.fixture';
import { sendShipsLine } from './sendShipsWords';
import type { BuildUpAction } from '@/search/buildUpActions';

const NOW = mt(10, 29, 12, 0);
const T0 = mt(10, 29, 12, 0, 0);
const research = (t: number, id: string, from: number, to: number): BuildUpAction => ({ t, kind: 'research', label: id, id, fromLevel: from, level: to });
const shift = (t: number, egg: string): BuildUpAction => ({ t, kind: 'shift', label: egg, id: egg });
const set = (t: number, id: string): BuildUpAction => ({ t, kind: 'artifactSet', label: `${id} set`, id, detail: 'equip_artifact_set' });
const cars = (t: number, slot: number, from: number, to: number): BuildUpAction => ({ t, kind: 'trainCar', label: 'train car', slot, fromLevel: from, level: to });
const run = (actions: BuildUpAction[], over: Partial<Parameters<typeof buildUpTracker>[0]> = {}): TrackerResult =>
  buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions, zone: ZONE, hours: null, now: NOW, ...over });
const kinds = (r: TrackerResult, ci = 0) => r.lines.filter(l => l.checkIn === ci).map(l => l.kind);
const at = (r: TrackerResult) => r.checkIns.map(c => c.at);
/** The H1 check-in as Jordan's screenshot has it: research, shift to Humility, set swap, shift to Kindness, train cars, all at one minute. */
const h1 = (t: number): BuildUpAction[] => [research(t, 'comfy_nests', 0, 5), shift(t, 'humility'), set(t, 'elr'), shift(t, 'kindness'), cars(t, 0, 8, 9)];

describe('the estimate', () => {
  it('is 4 s to open the missions screen and 8 s a launch, 3 launches: about 28 s (a guess, said so on the Setup row)', () => {
    expect(BUY_SECONDS_SHIPS_OPEN).toBe(4);
    expect(BUY_SECONDS_SHIP_LAUNCH).toBe(8);
    expect(SHIP_LAUNCHES).toBe(3);
    expect(BUY_SECONDS_SHIPS_OPEN + SHIP_LAUNCHES * BUY_SECONDS_SHIP_LAUNCH).toBe(28);
  });
});

describe('the line', () => {
  it('H1: between the set swap and the shift to Kindness, as the player does it', () => {
    const r = run(h1(T0), { sendShips: true });
    expect(kinds(r)).toEqual(['research', 'shift', 'setSwap', 'sendShips', 'shift', 'trainCars']);
  });
  it('is bold, a hand tick (no items for the save to tick), and says the launches from the draft words', () => {
    const l = run(h1(T0)).lines.find(x => x.kind === 'sendShips')!;
    expect(l.bold).toBe(true);
    expect(l.tickable).toBe(true);
    expect(l.items).toBeUndefined();
    expect(l.text).toBe(sendShipsLine(SHIP_LAUNCHES));
    expect(l.checkIn).toBe(0);
  });
  it('with no set swap it follows the shift to Humility straight away', () => {
    const r = run([shift(T0, 'humility'), shift(T0, 'kindness')]);
    expect(kinds(r)).toEqual(['shift', 'sendShips', 'shift']);
  });
  it('a stay on Humility (the shift off days later) has it on arrival, once: not again when leaving', () => {
    const r = run([shift(T0, 'humility'), set(T0, 'elr'), shift(T0 + 3 * 86400, 'kindness')]);
    expect(kinds(r, 0)).toEqual(['shift', 'setSwap', 'sendShips']);
    expect(kinds(r, 1)).toEqual(['shift']);
  });
  it('a plan that ends on Humility (a wait there, H2) still has it on arrival', () => {
    const r = run([shift(T0, 'humility')]);
    expect(kinds(r)).toEqual(['shift', 'sendShips']);
  });
  it('each visit to Humility has its own', () => {
    const r = run([shift(T0, 'humility'), shift(T0, 'kindness'), shift(T0 + 7 * 86400, 'humility')]);
    expect(r.lines.filter(l => l.kind === 'sendShips').length).toBe(2);
  });
  it('shifts to other eggs have none, and neither does a plan without a shift to Humility', () => {
    expect(run([shift(T0, 'kindness'), shift(T0, 'curiosity'), research(T0, 'a', 0, 1)]).lines.some(l => l.kind === 'sendShips')).toBe(false);
  });
  it('is on by default: leaving `sendShips` out is the same as true', () => {
    const a = run(h1(T0));
    const b = run(h1(T0), { sendShips: true });
    expect(a.lines.map(l => l.text)).toEqual(b.lines.map(l => l.text));
    expect(kinds(a)).toContain('sendShips');
  });
  it('the Setup tick skips it: no line, the other lines as they were', () => {
    const off = run(h1(T0), { sendShips: false });
    expect(kinds(off)).toEqual(['research', 'shift', 'setSwap', 'shift', 'trainCars']);
  });
  it('the key of the line is its check-in\'s, with its own place in the order, so ticks stay one per line', () => {
    const r = run(h1(T0));
    const keys = r.lines.filter(l => l.checkIn === 0).map(l => l.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('the allowance', () => {
  // Nothing else takes time (NO_BUY_TIME), so only the ships move the next check-in.
  const NONE = { ...NO_BUY_TIME, buyRates: { ...NO_BUY_TIME.buyRates, shipsOpen: BUY_SECONDS_SHIPS_OPEN, shipLaunch: BUY_SECONDS_SHIP_LAUNCH } };
  const after = (t: number) => research(t, 'zz_after', 0, 1);
  it('the check-in with the line takes 28 s longer: the next one, planned a second later, is 60 s + 28 s after it', () => {
    const r = run([shift(T0, 'humility'), after(T0 + 1)], NONE);
    expect(at(r)[1] - at(r)[0]).toBe(60 + 28);
  });
  it('skipped: 60 s, as before', () => {
    const r = run([shift(T0, 'humility'), after(T0 + 1)], { ...NONE, sendShips: false });
    expect(at(r)[1] - at(r)[0]).toBe(60);
  });
  it('a stay on Humility pays it once, at arrival', () => {
    const r = run([shift(T0, 'humility'), after(T0 + 1), shift(T0 + 86400, 'kindness'), after(T0 + 86400 + 1)], NONE);
    expect(at(r)[1] - at(r)[0]).toBe(60 + 28);
    expect(at(r)[3] - at(r)[2]).toBe(60);
  });
  it('it adds to the other buying in that check-in (the set swap\'s 48 s)', () => {
    const r = run([shift(T0 - 7200, 'humility'), after(T0 - 7199), shift(T0, 'humility'), set(T0, 'elr'), after(T0 + 1)], { ...NONE, buyRates: { ...NONE.buyRates, setItem: 8 } });
    const i = r.checkIns.findIndex(c => c.at === T0);
    expect(r.checkIns[i + 1].at - r.checkIns[i].at).toBe(60 + 48 + 28);
  });
  it('moves check-in times only: the actions it is given are not changed, and the first check-in stays at its plan time', () => {
    const acts = h1(T0);
    const copy = JSON.parse(JSON.stringify(acts));
    const r = run([...acts, after(T0 + 3600)]);
    expect(acts).toEqual(copy);
    expect(at(r)[0]).toBe(T0);
  });
});

describe('the calendar feed', () => {
  it('gets no event of its own for it: the shift\'s event is the reminder (the feed\'s kind map says null)', () => {
    expect(readFileSync(new URL('./calendarFeedEvents.ts', import.meta.url), 'utf8')).toMatch(/sendShips: null,/);
  });
});
