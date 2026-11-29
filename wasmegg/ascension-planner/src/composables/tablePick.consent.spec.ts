/**
 * `shareTableUse` (R10.1, 25 Nov 2026): the "which table answered" ping's consent. ON until the player says no, per
 * account, a stored No stays off, Withdraw turns it off (and only the ping: nothing else follows it). Placeholder IDs only.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { WITHDRAW_CONSENTS, WITHDRAW_TURNS_OFF } from '@/lib/study';
import { consentAgreed, consentRecord, resetConsents, setConsent, setConsentAccount, CONSENT_DEFAULTS, type StorageLike } from './useConsent';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { answerNo, answerYes, resetStudy, tablePickAllowed, withdrawStudy } from './useStudy';

const A = 'EI1234567890123456';
const B = 'EI0000000000000000';
function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } satisfies StorageLike;
}
let st: StorageLike;
beforeEach(() => {
  setActivePinia(createPinia());
  st = mem();
  resetConsents(st);
  resetStudy(st);
});

describe('shareTableUse', () => {
  it('is on by default, remembered, with nothing chosen yet', async () => {
    expect(CONSENT_DEFAULTS.shareTableUse).toEqual({ agreed: true, remember: true });
    await setConsentAccount(A);
    expect(consentAgreed('shareTableUse')).toBe(true);
    expect(consentRecord('shareTableUse').at).toBe(0);
  });

  it('a No is stored for the account, stays off after a reload, and another account is not touched', async () => {
    await setConsentAccount(A);
    setConsent('shareTableUse', false);
    expect(consentAgreed('shareTableUse')).toBe(false);
    resetConsents(st);
    await setConsentAccount(A);
    expect(consentAgreed('shareTableUse')).toBe(false);
    await setConsentAccount(B);
    expect(consentAgreed('shareTableUse')).toBe(true);
  });

  it('Withdraw turns it off, but it is not one of the choices that make Withdraw appear', async () => {
    expect(WITHDRAW_TURNS_OFF).toContain('shareTableUse');
    expect(WITHDRAW_CONSENTS).not.toContain('shareTableUse');
    await setConsentAccount(A);
    answerYes({ share: false, csv: false, diag: false, checks: true }, 'anon', '');
    expect(consentAgreed('shareTableUse')).toBe(true);
    withdrawStudy();
    expect(consentAgreed('shareTableUse')).toBe(false);
    expect(consentAgreed('keepSharingChecks')).toBe(false);
  });

  it('is independent of the two share ticks: on with both off, and unticking them leaves it', async () => {
    await setConsentAccount(A);
    expect(consentAgreed('keepSharingChecks')).toBe(false);
    expect(consentAgreed('shareGearDetail')).toBe(false);
    expect(consentAgreed('shareTableUse')).toBe(true);
    setConsent('keepSharingChecks', true);
    setConsent('keepSharingChecks', false);
    expect(consentAgreed('shareTableUse')).toBe(true);
  });

  it('No thanks on the first-visit banner is that No: it turns this account\u2019s ping off, and the other choices are untouched', async () => {
    await setConsentAccount(A);
    expect(answerNo()).toBe(true);
    expect(consentAgreed('shareTableUse')).toBe(false);
    expect(consentRecord('shareTableUse').at).toBeGreaterThan(0);
    expect(consentAgreed('keepSharingChecks')).toBe(false);
    expect(consentAgreed('sendCsv')).toBe(true);
    resetConsents(st);
    await setConsentAccount(A);
    expect(consentAgreed('shareTableUse')).toBe(false);
  });

  it('a stale tab’s No thanks after a Yes changes nothing (the yes wins, as before)', async () => {
    await setConsentAccount(A);
    answerYes({ share: false, csv: false, diag: false, checks: true }, 'anon', '');
    expect(answerNo()).toBe(false);
    expect(consentAgreed('shareTableUse')).toBe(true);
  });

  it('No thanks with no account on screen yet writes no consent', () => {
    expect(answerNo()).toBe(true);
    expect(consentAgreed('shareTableUse')).toBe(true);
  });

  it('a browser-wide No: a later account on the same browser starts with the ping off, and can tick it back on', async () => {
    await setConsentAccount(A);
    answerNo();
    await setConsentAccount(B);
    expect(consentAgreed('shareTableUse')).toBe(false);
    expect(consentRecord('shareTableUse').at).toBeGreaterThan(0);
    setConsent('shareTableUse', true);
    expect(consentAgreed('shareTableUse')).toBe(true);
    await setConsentAccount(A);
    await setConsentAccount(B);
    expect(consentAgreed('shareTableUse')).toBe(true); // B’s own later choice is not overridden
  });

  it('a browser whose answer is Yes (or none) leaves a later account on', async () => {
    await setConsentAccount(A);
    answerYes({ share: false, csv: false, diag: false, checks: true }, 'anon', '');
    await setConsentAccount(B);
    expect(consentAgreed('shareTableUse')).toBe(true);
  });

  it('a No answered in an earlier visit applies to the account that loads next', async () => {
    await setConsentAccount(A);
    answerNo();
    resetConsents(st);
    resetStudy(st);
    await setConsentAccount(B);
    expect(consentAgreed('shareTableUse')).toBe(false);
  });
});

/**
 * Whether the page sends the ping (29 Nov 2026 review): with no account on screen (a downloaded save) the account's
 * consent is only the default, so a No thanks or an untick of this browser must still stop it; and nothing while an
 * account's records load.
 */
describe('tablePickAllowed (the page’s enabled)', () => {
  it('no account, nothing answered: on (the default)', () => {
    expect(tablePickAllowed()).toBe(true);
  });
  it('no account, after No thanks: off, though no consent was written', () => {
    answerNo();
    expect(consentAgreed('shareTableUse')).toBe(true);
    expect(tablePickAllowed()).toBe(false);
  });
  it('no account, after No thanks the tick turned back on this visit: on', () => {
    answerNo();
    setConsent('shareTableUse', true);
    expect(tablePickAllowed()).toBe(true);
  });
  it('no account, unticked this visit: off', () => {
    setConsent('shareTableUse', false);
    expect(tablePickAllowed()).toBe(false);
  });
  it('off while an account’s records load, then the account’s own choice', async () => {
    const loading = setConsentAccount(A);
    expect(tablePickAllowed()).toBe(false);
    await loading;
    expect(tablePickAllowed()).toBe(true);
    setConsent('shareTableUse', false);
    expect(tablePickAllowed()).toBe(false);
  });
  it('an account after a browser-wide No: off', async () => {
    answerNo();
    await setConsentAccount(A);
    expect(tablePickAllowed()).toBe(false);
  });
  it('the page passes it to both sends', () => {
    const src = readFileSync(join(__dirname, '../components/auto/InstantRoute.vue'), 'utf8');
    const calls = src.split('sendTablePick(').slice(1).map(c => c.slice(0, c.indexOf(');')));
    expect(calls.length).toBe(2);
    for (const c of calls) expect(c).toContain('enabled: tablePickAllowed');
  });
});
