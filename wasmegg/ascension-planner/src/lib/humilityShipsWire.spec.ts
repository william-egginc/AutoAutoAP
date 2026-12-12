/**
 * humility-stay, ships (11 Dec 2026), page side: Tables' `humilityShipsStaySeconds` (lib/humilityShipsStay.ts) wired to the search inputs.
 * Only while the wait for the ships is on (humilityShipsOn: the hidden mode 'wait', lib/humilityWaitMode.spec.ts), so with it off nothing is
 * read and every key is what it was. The ships-out wait needs only the save; the launch plan is the loaded humility missions file's FIRST
 * visit (lowest visitIndex): the leg's first Humility stop.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ei } from 'lib';
import { shipsStayInputs } from './humilityShipsWire';
import type { HumilityMissionsFile, HumilityMissionsVisit } from './humilityMissions';

const START = 1_800_000_000;
const visit = (visitIndex: number, count: number): HumilityMissionsVisit =>
  ({ visitId: `shift_${visitIndex}`, visitIndex, label: `H${visitIndex}`, launches: [{ ship: 'HENERPRISE', duration: 'LONG', targetAfxId: 25, count }] }) as unknown as HumilityMissionsVisit;
const file = (...v: HumilityMissionsVisit[]) => ({ visits: v }) as unknown as HumilityMissionsFile;
const backup = (returnIn: number) =>
  ({
    artifactsDb: { missionInfos: [{ ship: 0, type: 1, status: 10, startTimeDerived: START - 600, durationSeconds: returnIn + 600 }] },
  }) as unknown as ei.IBackup;

describe('shipsStayInputs', () => {
  it('off: nothing, whatever is loaded', () => {
    expect(shipsStayInputs({ on: false, file: file(visit(0, 2)), ftlLevel: 0, backup: backup(3600), planStart: START })).toEqual({});
  });
  it('on with no file and no ships out: nothing', () => {
    expect(shipsStayInputs({ on: true, file: null, ftlLevel: 0, backup: null, planStart: START })).toEqual({});
  });
  it('on: the ships out in the save set shipsBackAt, and the first visit (lowest visitIndex, not file order) sets forSeconds', () => {
    const a = shipsStayInputs({ on: true, file: file(visit(5, 9), visit(2, 2), visit(7, 1)), ftlLevel: 0, backup: backup(3600), planStart: START });
    const b = shipsStayInputs({ on: true, file: file(visit(2, 2)), ftlLevel: 0, backup: null, planStart: START });
    expect(a.humilityShipsBackAt).toBeGreaterThan(START);
    expect(a.humilityStayForSeconds).toBe(b.humilityStayForSeconds);
    expect(b.humilityStayForSeconds).toBeGreaterThan(0);
    expect('humilityShipsBackAt' in b).toBe(false);
  });
});

describe('the store hands it to the search inputs and every key', () => {
  const root = new URL('../', import.meta.url);
  const chain = readFileSync(new URL('stores/chainSearch.ts', root), 'utf8');
  it('collectInputs spreads it, the store returns the computed, and both fingerprints, the tails memo and the result key carry it', () => {
    expect(chain).toMatch(/function collectInputs\(\): SearchInputs \{[\s\S]*?\.\.\.humilityShips\.value/);
    expect(chain).toMatch(/\n    humilityShips,\n/);
    expect((chain.match(/fingerprintRun\(\{[\s\S]*?\.\.\.humilityShips\.value/g) ?? []).length).toBe(2);
    expect(chain).toMatch(/inputs\.humilityStayForSeconds \?\? ''/);
    expect(chain).toMatch(/\.\.\.\(humilityStay\.value \? \['humility'\] : \[\]\),\s*\.\.\.shipsKeyParts\(humilityShips\.value\)/);
  });
  it('My runs and the instant page carry it in the keys that carry humilityStay', () => {
    const now = readFileSync(new URL('composables/useNowPage.ts', root), 'utf8');
    for (const k of ['pricingSetupKey', 'instantKey', 'simSetupKey']) expect(now).toMatch(new RegExp(`${k}\\(\\{[\\s\\S]*?\\.\\.\\.store\\.humilityShips`));
  });
});
