/**
 * The diagnostics tick is the account's on screen, for the whole visit (22 Dec 2026: once the panel that first asked for it had closed, a tick stayed on
 * for the next account loaded, whose player had not given it).
 */
import { effectScope } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const backing = new Map<string, string>();
const storage = {
  getItem: (k: string) => backing.get(k) ?? null,
  setItem: (k: string, v: string) => void backing.set(k, v),
  removeItem: (k: string) => void backing.delete(k),
};
/** A page just opened: nothing has asked for the choices yet. */
async function visit() {
  vi.resetModules();
  const consent = await import('./useConsent');
  consent.resetConsents(storage, async id => `h${id}`);
  const { useShareExtras } = await import('./useShareExtras');
  return { ...consent, useShareExtras };
}
beforeEach(() => backing.clear());

describe('the diagnostics tick, with the panel that first asked for it closed', () => {
  it("is not the next account's", async () => {
    const { useShareExtras, setConsentAccount } = await visit();
    const panel = effectScope();
    const x = panel.run(() => useShareExtras())!;
    await setConsentAccount('A');
    x.sendDiagnostics.value = true;
    panel.stop();
    await setConsentAccount('B');
    expect(x.sendDiagnostics.value).toBe(false);
    expect(x.diagnosticsGo.value).toBe(false);
  });
  it('nor with "Tick this by default from now on": that is the account\'s own, and ticks its box again', async () => {
    const { useShareExtras, setConsentAccount } = await visit();
    const panel = effectScope();
    const x = panel.run(() => useShareExtras())!;
    await setConsentAccount('A');
    x.diagnosticsByDefault.value = true;
    x.sendDiagnostics.value = true;
    panel.stop();
    await setConsentAccount('B');
    expect(x.diagnosticsGo.value).toBe(false);
    await setConsentAccount('A');
    expect(x.diagnosticsGo.value).toBe(true);
  });
});
