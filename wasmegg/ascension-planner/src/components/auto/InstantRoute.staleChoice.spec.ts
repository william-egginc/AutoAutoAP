/**
 * A superseded run writes nothing (29 Nov 2026 review): its chooser can resolve after a newer run's, and its table and
 * gear fields (stampHash, deliveryUsed, playerDelivery, keptGear) went into the newer answer's record. They are set only
 * after the run-number guard.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const t = fs.readFileSync(path.join(__dirname, 'InstantRoute.vue'), 'utf8');

describe('InstantRoute run: a superseded chooser', () => {
  const after = t.slice(t.indexOf('const choice = await chooseInstantTable({'));
  const guard = after.indexOf('if (id !== runs) return;');
  it('checks the run number before it writes the chosen table and gear', () => {
    expect(guard).toBeGreaterThan(0);
    for (const set of [
      'stampHash.value = choice.stampHash;',
      "deliveryUsed.value = choice.deliveryKey ?? '';",
      "playerDelivery.value = choice.playerDeliveryKey ?? '';",
      'keptGear.value = withSetTableAnswered(choice.playerGear ?? null, url);',
    ]) {
      expect(after.indexOf(set), set).toBeGreaterThan(guard);
    }
  });
  it('still clears them before the await', () => {
    const before = t.slice(t.indexOf('async function run('), t.indexOf('const choice = await chooseInstantTable({'));
    for (const clear of ["stampHash.value = '';", "deliveryUsed.value = '';", "playerDelivery.value = '';", 'keptGear.value = null;'])
      expect(before, clear).toContain(clear);
  });
});
