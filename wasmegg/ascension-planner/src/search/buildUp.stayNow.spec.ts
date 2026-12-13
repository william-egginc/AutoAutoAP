/**
 * humility-stay now (13 Dec 2026; Jordan's beta 00b892d6c at 2:52 PM: a save on Humility with "Wait for ships, then shift" was
 * sent to Kindness at once): what the search hands the build-up for a farm already on Humility (search/leg.ts
 * `buildUpStayNow`), and that H1 then does not stay a second time (`buildUpH1Params`). No simulation.
 */
import { describe, expect, it } from 'vitest';
import type { EngineState } from '@/auto/types';
import type { SearchInputs } from './types';
import { buildUpH1Params, buildUpStayNow } from './leg';

const START = 1_800_000_000;
const RATE = 1e12;
const rateOf = () => RATE;

/** A farm part-way through its ascension (research and vehicles bought), on `egg`. */
const farm = (egg = 'humility', o: Partial<EngineState> = {}): EngineState =>
  ({ currentEgg: egg, researchLevels: { comfy_nests: 10 }, vehicles: [{ vehicleId: 11, trainLength: 6 }], ...o }) as EngineState;
const inputs = (o: Partial<SearchInputs> = {}): SearchInputs => ({ ...o }) as SearchInputs;

describe('the build-up stay for a save already on Humility', () => {
  it('wait for ships with the default plan only: the stay is the plan, from the plan start', () => {
    expect(buildUpStayNow(inputs({ humilityStayForSeconds: 138240 }), farm(), START, rateOf)).toEqual({
      shipsSeconds: 138240,
      rate: RATE,
    });
  });

  it('(c) ships already out, back later than the default: the stay lasts until they are back', () => {
    const s = buildUpStayNow(inputs({ humilityStayForSeconds: 138240, humilityShipsBackAt: START + 200000 }), farm(), START, rateOf);
    expect(s).toEqual({ shipsSeconds: 200000, rate: RATE });
  });

  it('ships already out, back sooner than the default: the default (the longer of the two)', () => {
    const s = buildUpStayNow(inputs({ humilityStayForSeconds: 138240, humilityShipsBackAt: START + 1000 }), farm(), START, rateOf);
    expect(s).toEqual({ shipsSeconds: 138240, rate: RATE });
  });

  it('(b) next TE, then leave: a next-TE stay', () => {
    expect(buildUpStayNow(inputs({ humilityStay: true }), farm(), START, rateOf)).toEqual({ nextTe: true, rate: RATE });
  });

  it('(d) a save on another egg: none', () => {
    expect(buildUpStayNow(inputs({ humilityStayForSeconds: 138240 }), farm('curiosity'), START, rateOf)).toBeUndefined();
    expect(buildUpStayNow(inputs({ humilityStay: true }), farm('kindness'), START, rateOf)).toBeUndefined();
  });

  it('(e) the mode off: none, and the rate is not even worked out', () => {
    let asked = 0;
    expect(buildUpStayNow(inputs(), farm(), START, () => (asked++, RATE))).toBeUndefined();
    expect(asked).toBe(0);
  });

  it('a bare farm on Humility (the opening visit, nothing bought yet) builds first: none', () => {
    const bare = farm('humility', { researchLevels: {}, vehicles: [{ vehicleId: 0, trainLength: 1 }] as never });
    expect(buildUpStayNow(inputs({ humilityStayForSeconds: 138240 }), bare, START, rateOf)).toBeUndefined();
  });

  it('no rate: none', () => {
    expect(buildUpStayNow(inputs({ humilityStayForSeconds: 138240 }), farm(), START, () => 0)).toBeUndefined();
  });
});

describe('H1 after the stay now: one stay per leg', () => {
  it('stayed now: H1 gets no stay params', () => {
    expect(buildUpH1Params(inputs({ humilityStayForSeconds: 138240 }), true)).toBeUndefined();
    expect(buildUpH1Params(inputs({ humilityStay: true }), true)).toBeUndefined();
  });

  it('not stayed now: H1 gets the stay params as before', () => {
    expect(buildUpH1Params(inputs({ humilityStayForSeconds: 138240, humilityShipsBackAt: START + 5 }), false)).toEqual({
      humilityStayForSeconds: 138240,
      humilityShipsBackAt: START + 5,
    });
    expect(buildUpH1Params(inputs({ humilityStay: true }), false)).toEqual({ humilityStay: true });
    expect(buildUpH1Params(inputs(), false)).toBeUndefined();
  });
});
