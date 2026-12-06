/**
 * NOTHING ON THE INSTANT PATH READS THE PAGE'S RAW SAVE CACHE (6 Dec 2026, review of the form G's call-order effect).
 * getOptimalELRSet keeps the first artifact structure it finds per backup object (lib/planners/artifacts/virtue.ts
 * structureCache), so a search on the page's own save seeds it for every later one. `instantDeliveryScale` (leg.ts) is
 * the first thing chooseInstantTable reads, at the maxed table's research, with the same cache key as the form G's
 * shift: it seeded the structure that made Iron's compass vanish. It now takes its set from tableGear.ts
 * `deliverySetOf` (a fresh copy per research), like the stamp and instantGearShift.
 *
 * Source pin: the dynamic effect needs a save whose effective rate differs by structure; on Tables' A and B saves the
 * scale is the same either way (the compass adds nothing at the maxed research), see instantGear.compass.save.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync(new URL('./leg.ts', import.meta.url), 'utf8');
const body = (name: string) => {
  const at = src.indexOf(`export function ${name}(`);
  expect(at, name).toBeGreaterThan(-1);
  return src.slice(at, src.indexOf('\n}\n', at));
};

describe('instantDeliveryScale', () => {
  const fn = body('instantDeliveryScale');
  it('reads the player’s delivery set through deliverySetOf (a fresh copy of the save per research)', () => {
    expect(fn).toMatch(/deliverySetOf\(inputs, k3\.research\)/);
  });
  it('never searches the page’s own save itself', () => {
    expect(fn).not.toMatch(/getOptimalELRSet\(/);
  });
});
