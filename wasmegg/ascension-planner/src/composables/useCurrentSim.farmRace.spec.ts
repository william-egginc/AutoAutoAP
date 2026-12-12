/**
 * THE HALF-APPLIED SAVE (QA + Tables, 11 Dec 2026, notes/qa-34e53655e-2026-12-11.md addendum 3): on a newer save the
 * "plan wanted" run read the stores about 3 s after its key settled, while the save was still being set up (the account
 * switch's quick load: the farm moved on to the clock minute, population 0). The same key then kept a plan whose first
 * buy was 1 h 34 min late. Made-up farms only.
 *
 *   - The key carries the farm it was made with (lib/followSim.ts `farmPrint`, in `simSetupKey`), so a raced result can
 *     never be kept under the good key, and a record kept on another farm is not found.
 *   - A run whose inputs' farm is not its key's does not run: it waits and reads again, and simulates the save's farm.
 *   - The farm handed to the worker is a copy: the stores' farm changed in place afterwards (catchUpFarmState) is not
 *     what the run simulates.
 *   - My Runs asks for no simulation while the save is still being set up (`startWait`), as the instant answer waits.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { setSimRunner, setSimTiming, useCurrentSim, type SimRequest, type SimRunner } from './useCurrentSim';
import { farmPrint, findSimRecord, readSimRecords, recordSim, simKey, simSetupKey } from '@/lib/followSim';
import type { LegSummary, SearchInputs } from '@/search/types';

const T0 = 1_800_000_000;
/** The made-up save's own farm, and what the stores hold mid-load (moved on to the clock minute, nobody on it). */
const SAVE_FARM = { lastStepTime: T0 - 1.1, deliveredEggs: 3.1e16, population: 9.05e9, cash: 4.42e42, numSilos: 4 };
const MIDLOAD_FARM = { lastStepTime: T0 + 300, deliveredEggs: 2.3e18, population: 0, cash: 1.66e15, numSilos: 4 };

let mem: Map<string, string>;
let runs: { inputs: SearchInputs; resolve: (l: LegSummary | null) => void }[];

beforeEach(() => {
  mem = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  runs = [];
  setSimTiming({ delayMs: 0 });
  setSimRunner(
    (): SimRunner => ({
      run: inputs => new Promise(resolve => runs.push({ inputs, resolve })),
      terminate: () => undefined,
    })
  );
});
afterEach(() => {
  setSimTiming(null);
  setSimRunner(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const legOf = (end: number) =>
  ({
    key: 'continue',
    endTE: 226,
    durationSeconds: end - T0,
    maxELR: 1,
    endTime: end,
    startTime: T0,
    tier13Unlocked: false,
    buildPhaseEndTime: T0,
    shifts: [],
  }) as LegSummary;
const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await nextTick();
    await new Promise(r => setTimeout(r, 0));
  }
};
const setupOf = (farm: string) =>
  simSetupKey({
    availability: null,
    useHours: false,
    timeOff: [],
    noPrestige: [],
    firstAscension: 'buildup',
    deferShifts: false,
    farm,
  });

/** A request made on the save's farm whose inputs read `farms()` (the stores' farm at the moment of the read). */
function req(farms: () => object): SimRequest {
  const farm = farmPrint(SAVE_FARM);
  const setup = setupOf(farm);
  return {
    key: simKey({ account: 'acct', backupTime: T0, route: [226, 490], setup }),
    account: 'acct',
    backupTime: T0,
    route: [226, 490],
    setup,
    farm,
    inputs: () => ({ planStart: T0, currentFarmState: farms() }) as unknown as SearchInputs,
  };
}

describe('the key carries the farm it was made with', () => {
  it('another farm is another key; a record kept on one farm is not found on the other', () => {
    expect(farmPrint(SAVE_FARM)).not.toBe(farmPrint(MIDLOAD_FARM));
    expect(farmPrint(null)).toBe('');
    // Only the farm's own facts, not the object: an equal copy prints the same.
    expect(farmPrint({ ...SAVE_FARM })).toBe(farmPrint(SAVE_FARM));
    const good = setupOf(farmPrint(SAVE_FARM));
    const raced = setupOf(farmPrint(MIDLOAD_FARM));
    expect(good).not.toBe(raced);
    recordSim({
      account: 'acct',
      backupTime: T0,
      route: [226, 490],
      setup: raced,
      at: T0,
      ms: 1,
      leg: { endTime: T0 + 9000, shifts: [] } as never,
    });
    expect(
      findSimRecord(readSimRecords(), { account: 'acct', backupTime: T0, route: [226, 490], setup: good })
    ).toBeNull();
  });
});

describe('a run reads the farm its key was made with', () => {
  it('inputs read mid-load (the default farm first, the save next): it waits, then simulates the save farm', async () => {
    const reads = [MIDLOAD_FARM, SAVE_FARM];
    let n = 0;
    const r = req(() => reads[Math.min(n++, reads.length - 1)]);
    const request = ref<SimRequest | null>(r);
    const scope = effectScope();
    const { state } = scope.run(() => useCurrentSim(request, ref(false)))!;
    await flush();
    expect(n).toBeGreaterThanOrEqual(2);
    expect(runs).toHaveLength(1);
    expect(runs[0].inputs.currentFarmState).toMatchObject({
      lastStepTime: SAVE_FARM.lastStepTime,
      population: SAVE_FARM.population,
    });
    runs[0].resolve(legOf(T0 + 3600));
    await flush();
    expect(state.value).toMatchObject({ key: r.key, status: 'done' });
    expect(readSimRecords()).toHaveLength(1);
    scope.stop();
  });

  it('a farm that never matches is never simulated under the key: said failed, nothing kept', async () => {
    const r = req(() => MIDLOAD_FARM);
    const request = ref<SimRequest | null>(r);
    const scope = effectScope();
    const { state } = scope.run(() => useCurrentSim(request, ref(false)))!;
    await flush();
    await flush();
    expect(runs).toHaveLength(0);
    // Said with the run's own failure line (no new player words): the ascension could not be simulated.
    expect(state.value).toMatchObject({ key: r.key, status: 'failed', reason: 'the ascension to 226 TE could not be simulated' });
    expect(readFileSync(resolve(__dirname, 'useCurrentSim.ts'), 'utf8')).not.toContain('still being set up when');
    expect(readSimRecords()).toHaveLength(0);
    scope.stop();
  });

  it('the farm handed to the worker is a copy: changed in place afterwards, the run keeps the farm it read', async () => {
    const storeFarm = { ...SAVE_FARM };
    const request = ref<SimRequest | null>(req(() => storeFarm));
    const scope = effectScope();
    scope.run(() => useCurrentSim(request, ref(false)));
    await flush();
    expect(runs).toHaveLength(1);
    expect(runs[0].inputs.currentFarmState).not.toBe(storeFarm);
    // catchUpFarmState moving the stores' farm on, in place.
    storeFarm.population = 0;
    storeFarm.lastStepTime = T0 + 300;
    expect(runs[0].inputs.currentFarmState).toMatchObject({
      population: SAVE_FARM.population,
      lastStepTime: SAVE_FARM.lastStepTime,
    });
    scope.stop();
  });

  it('a request without a farm (older callers) runs as before', async () => {
    const { farm: _f, ...r } = req(() => MIDLOAD_FARM);
    void _f;
    const request = ref<SimRequest | null>(r);
    const scope = effectScope();
    scope.run(() => useCurrentSim(request, ref(false)));
    await flush();
    expect(runs).toHaveLength(1);
    scope.stop();
  });
});

describe('a set-up starting while a run goes (QA t1370, 11 Dec 2026: an account load of the same save mid-run)', () => {
  it('the run is let go (its answer never kept); asked again under the same key once set up, it runs and is kept', async () => {
    const r = req(() => SAVE_FARM);
    const request = ref<SimRequest | null>(r);
    const scope = effectScope();
    const { state } = scope.run(() => useCurrentSim(request, ref(false)))!;
    await flush();
    expect(runs).toHaveLength(1);
    // The load starts: no request while the save is being set up (useNowPage simBase, startWait).
    request.value = null;
    await flush();
    runs[0].resolve(legOf(T0 + 9999));
    await flush();
    expect(readSimRecords()).toHaveLength(0);
    // Set up again from the same save: the same key, asked again.
    request.value = req(() => SAVE_FARM);
    await flush();
    expect(runs).toHaveLength(2);
    runs[1].resolve(legOf(T0 + 3600));
    await flush();
    expect(state.value).toMatchObject({ key: r.key, status: 'done', leg: { endTime: T0 + 3600 } });
    expect(readSimRecords()).toHaveLength(1);
    scope.stop();
  });
});

describe('My Runs asks for no simulation while the save is still being set up', () => {
  const src = readFileSync(resolve(__dirname, 'useNowPage.ts'), 'utf8');
  const simBase = src.slice(src.indexOf('const simBase = computed('), src.indexOf('const a1PickVersion'));
  it('simBase waits for startWait (the account switch’s quick load, a save not set up yet), as the instant answer does', () => {
    expect(simBase).toMatch(/if \(store\.startWait\) return null;/);
    // Not saveNotReady: a Manual planner recalculation would let a running simulation go.
    expect(simBase).not.toMatch(/store\.saveNotReady/);
  });
  it('every setup key and the request carry the save’s own farm (never the initial-state store’s: NowPage.switch.spec)', () => {
    expect(simBase).toMatch(/const farmKey = farmPrint\(farm\.value\)/);
    expect(simBase).toMatch(/simSetupKey\(\{[^}]*\bfarm: farmKey,/);
    const simRequest = src.slice(
      src.indexOf('const simRequest = computed<SimRequest'),
      src.indexOf('// The Setup the request is made under')
    );
    expect(simRequest).toMatch(/farm: b\.farm,/);
    const fresh = src.slice(src.indexOf('const freshRequest = computed<SimRequest'), src.indexOf('const freshBusy'));
    expect(fresh).toMatch(/farm: b\.farm,/);
  });
});
