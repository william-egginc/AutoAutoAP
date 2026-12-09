/**
 * The Friday stay (orchestrator, 9 Dec 2026): Jordan picks his targets on the route's pass-through Humility card before Friday,
 * then shifts and loads a Humility save, so the stop becomes the off-route one with a new visit id (keyed by the save's time).
 * An off-route stop with no settings of its own copies ALL the settings of the pass-through visit that started within 24 h
 * before the save (the same stay); otherwise it starts as before.
 */
const storage: Record<string, string> = {};
Object.assign(globalThis, { window: { location: { pathname: '/' } }, localStorage: storage });

import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import type { HumilityVisit } from 'lib/mission-optimizer/plan/read';
import { useHumilityOptimizerStore } from './humilityOptimizer';

const visit = (arrival: number) => ({ visitId: `myruns-humility-${arrival}` }) as HumilityVisit;
const SAVE = 1_797_010_000;
const FRIDAY = 1_797_008_400;

beforeEach(() => {
  for (const k of Object.keys(storage)) delete storage[k];
  setActivePinia(createPinia());
});

describe('carrying the pass-through visit\'s settings to the off-route stop', () => {
  it('carries all of them: targets, duration, effort, hours tick and the rest', () => {
    const s = useHumilityOptimizerStore();
    s.update(visit(FRIDAY), { targetIds: ['legendary-metronome'], duration: '6d', effort: 'high', useMyHours: false, capCrafting: true });
    const off = visit(SAVE);
    expect(s.carryFromStay(off, SAVE)).toBe(true);
    expect(s.hasSettings(off)).toBe(true);
    expect(s.settingsFor(off)).toEqual(s.settingsFor(visit(FRIDAY)));
    expect(s.settingsFor(off)).toMatchObject({ targetIds: ['legendary-metronome'], duration: '6d', effort: 'high', useMyHours: false, capCrafting: true });
  });
  it('nothing carried when the pass-through began more than 24 h before the save', () => {
    const s = useHumilityOptimizerStore();
    s.update(visit(SAVE - 86400 - 1), { targetIds: ['legendary-metronome'] });
    const off = visit(SAVE);
    expect(s.carryFromStay(off, SAVE)).toBe(false);
    expect(s.hasSettings(off)).toBe(false);
  });
  it('24 h exactly still counts as the same stay', () => {
    const s = useHumilityOptimizerStore();
    s.update(visit(SAVE - 86400), { targetIds: ['legendary-metronome'] });
    expect(s.carryFromStay(visit(SAVE), SAVE)).toBe(true);
  });
  it('nothing carried when the pass-through had no saved settings', () => {
    const s = useHumilityOptimizerStore();
    expect(s.carryFromStay(visit(SAVE), SAVE)).toBe(false);
    expect(s.hasSettings(visit(SAVE))).toBe(false);
  });
  it('a visit after the save, or the off-route stop itself, is not a source', () => {
    const s = useHumilityOptimizerStore();
    s.update(visit(SAVE + 60), { targetIds: ['x'] });
    expect(s.carryFromStay(visit(SAVE), SAVE)).toBe(false);
    s.update(visit(SAVE), { targetIds: ['mine'] });
    expect(s.carryFromStay(visit(SAVE), SAVE)).toBe(false);
  });
  it('an off-route stop\'s own saved settings win', () => {
    const s = useHumilityOptimizerStore();
    s.update(visit(FRIDAY), { targetIds: ['legendary-metronome'], duration: '6d' });
    s.update(visit(SAVE), { targetIds: ['mine'], duration: '2d' });
    expect(s.carryFromStay(visit(SAVE), SAVE)).toBe(false);
    expect(s.settingsFor(visit(SAVE))).toMatchObject({ targetIds: ['mine'], duration: '2d' });
  });
  it('the nearest earlier visit within the day is the source', () => {
    const s = useHumilityOptimizerStore();
    s.update(visit(SAVE - 80_000), { targetIds: ['older'] });
    s.update(visit(FRIDAY), { targetIds: ['newer'] });
    s.carryFromStay(visit(SAVE), SAVE);
    expect(s.settingsFor(visit(SAVE)).targetIds).toEqual(['newer']);
  });
});
