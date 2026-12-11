import { describe, expect, test } from 'vitest';
import { fingerprintRun, fingerprintSettings, settingsChanges } from './persistence';
import { instantKey, type InstantKeyInput } from './instantSnapshot';
import { simSetupKey } from '@/lib/followSim';
import { pricingSetupKey } from '@/lib/followEstimate';
import { instantExactKey } from '@/lib/exactOptions';

// humility-stay (SearchInputs.humilityStay, 11 Dec 2026): every key the simulation's answers are kept under has it only
// when on, so the keys with it off (or absent) are exactly what they were and an answer with it on is never put back
// for a setup with it off, or the other way round.
describe('humility-stay in the cache keys', () => {
  test('run fingerprint: off is the old key, on differs, reads back and is named as a change', () => {
    const base = { playerId: 'EI0000000000000000', planStart: 1_800_000_000, currentTE: 160, final: 200 };
    const off = fingerprintRun(base);
    expect(fingerprintRun({ ...base, humilityStay: false })).toBe(off);
    const on = fingerprintRun({ ...base, humilityStay: true });
    expect(on).not.toBe(off);
    expect(fingerprintSettings(on)?.humilityStay).toBe(true);
    expect(fingerprintSettings(off)?.humilityStay).toBeUndefined();
    expect(fingerprintSettings(on)?.availability).toBeNull();
    expect(settingsChanges(off, on)).toEqual(['the Humility stay setting changed']);
  });

  test('follow-sim setup key and pricing key', () => {
    const s = { availability: null, useHours: false, timeOff: [], noPrestige: [], firstAscension: 'auto', deferShifts: false };
    expect(simSetupKey({ ...s, humilityStay: false })).toBe(simSetupKey(s));
    expect(simSetupKey({ ...s, humilityStay: true })).not.toBe(simSetupKey(s));
    const p = { ...s, zone: 'UTC', target: 200 };
    expect(pricingSetupKey({ ...p, humilityStay: false })).toBe(pricingSetupKey(p));
    expect(pricingSetupKey({ ...p, humilityStay: true })).not.toBe(pricingSetupKey(p));
  });

  test('exact-answer key and instant key', () => {
    const e = { rawBackup: null, backupTime: 1, chain: [170, 200], hours: null, deferShifts: false, firstAscension: 'auto', planStart: 1 };
    expect(instantExactKey({ ...e, humilityStay: false })).toBe(instantExactKey(e));
    expect(instantExactKey({ ...e, humilityStay: true })).not.toBe(instantExactKey(e));
    const i = {
      playerId: 'EI0000000000000000',
      finalTE: 200,
      currentTE: 160,
      eggsDelivered: {},
      artifacts: [],
      stones: [],
      epic: {},
      availability: null,
      timeOff: null,
      milestones: null,
      useHours: false,
      maxAscensions: null,
    } as unknown as InstantKeyInput;
    expect(instantKey({ ...i, humilityStay: false })).toBe(instantKey(i));
    expect(instantKey({ ...i, humilityStay: true })).not.toBe(instantKey(i));
  });

  test('the ships stay (humilityStayForSeconds): absent is the old key with the boolean on or off, set differs by value', () => {
    const base = { playerId: 'EI0000000000000000', planStart: 1_800_000_000, currentTE: 160, final: 200 };
    for (const humilityStay of [undefined, true]) {
      const b = { ...base, humilityStay };
      expect(fingerprintRun({ ...b, humilityStayForSeconds: undefined })).toBe(fingerprintRun(b));
      const a = fingerprintRun({ ...b, humilityStayForSeconds: 3600 });
      expect(a).not.toBe(fingerprintRun(b));
      expect(a).not.toBe(fingerprintRun({ ...b, humilityStayForSeconds: 7200 }));
      expect(fingerprintSettings(a)?.humilityStayForSeconds).toBe(3600);
      expect(fingerprintSettings(a)?.availability).toBeNull();
      expect(settingsChanges(fingerprintRun(b), a)).toEqual(['the Humility stay setting changed']);
    }
    expect(fingerprintSettings(fingerprintRun(base))?.humilityStayForSeconds).toBeUndefined();

    const s = { availability: null, useHours: false, timeOff: [], noPrestige: [], firstAscension: 'auto', deferShifts: false, humilityStay: true };
    expect(simSetupKey({ ...s, humilityStayForSeconds: undefined })).toBe(simSetupKey(s));
    expect(simSetupKey({ ...s, humilityStayForSeconds: 3600 })).not.toBe(simSetupKey(s));
    const p = { ...s, zone: 'UTC', target: 200 };
    expect(pricingSetupKey({ ...p, humilityStayForSeconds: undefined })).toBe(pricingSetupKey(p));
    expect(pricingSetupKey({ ...p, humilityStayForSeconds: 3600 })).not.toBe(pricingSetupKey(p));
    const e = { rawBackup: null, backupTime: 1, chain: [170, 200], hours: null, deferShifts: false, firstAscension: 'auto', planStart: 1 };
    expect(instantExactKey({ ...e, humilityStayForSeconds: undefined })).toBe(instantExactKey(e));
    expect(instantExactKey({ ...e, humilityStayForSeconds: 3600 })).not.toBe(instantExactKey(e));
    const i = {
      playerId: 'EI0000000000000000',
      finalTE: 200,
      currentTE: 160,
      eggsDelivered: {},
      artifacts: [],
      stones: [],
      epic: {},
      availability: null,
      timeOff: null,
      milestones: null,
      useHours: false,
      maxAscensions: null,
    } as unknown as InstantKeyInput;
    expect(instantKey({ ...i, humilityStayForSeconds: undefined })).toBe(instantKey(i));
    expect(instantKey({ ...i, humilityStayForSeconds: 3600 })).not.toBe(instantKey(i));
  });

  test('ships already out (humilityShipsBackAt, unix seconds): absent is the old key, set differs by value, read back', () => {
    const base = { playerId: 'EI0000000000000000', planStart: 1_800_000_000, currentTE: 160, final: 200, humilityStayForSeconds: 3600 };
    const without = fingerprintRun(base);
    expect(fingerprintRun({ ...base, humilityShipsBackAt: undefined })).toBe(without);
    const a = fingerprintRun({ ...base, humilityShipsBackAt: 1_800_020_000 });
    expect(a).not.toBe(without);
    expect(a).not.toBe(fingerprintRun({ ...base, humilityShipsBackAt: 1_800_030_000 }));
    expect(fingerprintSettings(a)?.humilityShipsBackAt).toBe(1_800_020_000);
    expect(fingerprintSettings(a)?.humilityStayForSeconds).toBe(3600);
    expect(fingerprintSettings(without)?.humilityShipsBackAt).toBeUndefined();
    expect(settingsChanges(without, a)).toEqual(['the Humility stay setting changed']);

    const s = { availability: null, useHours: false, timeOff: [], noPrestige: [], firstAscension: 'auto', deferShifts: false };
    expect(simSetupKey({ ...s, humilityShipsBackAt: undefined })).toBe(simSetupKey(s));
    expect(simSetupKey({ ...s, humilityShipsBackAt: 1_800_020_000 })).not.toBe(simSetupKey(s));
    const p = { ...s, zone: 'UTC', target: 200 };
    expect(pricingSetupKey({ ...p, humilityShipsBackAt: undefined })).toBe(pricingSetupKey(p));
    expect(pricingSetupKey({ ...p, humilityShipsBackAt: 1_800_020_000 })).not.toBe(pricingSetupKey(p));
    const e = { rawBackup: null, backupTime: 1, chain: [170, 200], hours: null, deferShifts: false, firstAscension: 'auto', planStart: 1 };
    expect(instantExactKey({ ...e, humilityShipsBackAt: undefined })).toBe(instantExactKey(e));
    expect(instantExactKey({ ...e, humilityShipsBackAt: 1_800_020_000 })).not.toBe(instantExactKey(e));
    const i = {
      playerId: 'EI0000000000000000',
      finalTE: 200,
      currentTE: 160,
      eggsDelivered: {},
      artifacts: [],
      stones: [],
      epic: {},
      availability: null,
      timeOff: null,
      milestones: null,
      useHours: false,
      maxAscensions: null,
    } as unknown as InstantKeyInput;
    expect(instantKey({ ...i, humilityShipsBackAt: undefined })).toBe(instantKey(i));
    expect(instantKey({ ...i, humilityShipsBackAt: 1_800_020_000 })).not.toBe(instantKey(i));
  });
});
