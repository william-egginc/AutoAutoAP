/**
 * DIAGNOSTICS ON THE BETA SITE ONLY (Jordan, 22 Dec 2026; lib/diagnosticsAllowed.ts). On a live host nothing asks for them, no sentence says they can be sent,
 * and none leave by any send, though the account's stored choice, a kept result's own yes or the caller says so. On beta all of it is as it was. Placeholder IDs.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
import { renderHtml, textOf } from '@/test/renderComponent';

const A = 'EI1234567890123456';
const LIVE = 'egg.williamstest.fyi';
const BETA = 'egg-beta.williamstest.fyi';
const SNAPSHOT = { workers: 7, app: 'x' };

let pinia: Pinia;
const map = new Map<string, string>();
const st = {
  getItem: (k: string) => map.get(k) ?? null,
  setItem: (k: string, v: string) => void map.set(k, v),
  removeItem: (k: string) => void map.delete(k),
};
const load = async () => ({
  consent: await import('@/composables/useConsent'),
  study: await import('@/composables/useStudy'),
  extras: (await import('@/composables/useShareExtras')).useShareExtras(),
  search: await import('@/stores/chainSearch'),
});
let m: Awaited<ReturnType<typeof load>>;
beforeAll(async () => {
  (globalThis as { __AAP_SUBMIT_URL__?: string }).__AAP_SUBMIT_URL__ = 'https://collector.invalid/submit';
  m = await load();
}, 60_000);

/** The page on `host`, with an account that said yes to everything earlier, diagnostics by default included. */
async function page(host: string): Promise<void> {
  vi.stubGlobal('localStorage', st);
  vi.stubGlobal('location', { hostname: host, host, search: '', href: `https://${host}/` });
  pinia = createPinia();
  setActivePinia(pinia);
  m.consent.resetConsents(st);
  m.study.resetStudy(st);
  await m.consent.setConsentAccount(A);
  m.consent.setConsent('leaderboard', true, true);
  m.consent.setConsent('diagnosticsDefault', true, true);
  m.extras.sendDiagnostics.value = true;
}
beforeEach(() => map.clear());
afterEach(() => vi.unstubAllGlobals());

function posts(): Record<string, unknown>[] {
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/submit')) bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ ok: true, id: 'abcd1234' }), { status: 200 });
    })
  );
  return bodies;
}
const PAYLOAD = {
  nickname: '',
  chain: [212, 280, 400],
  finalTE: 400,
  currentTE: 200,
  days: 100,
  deadline: 1_800_000_000,
};
const keptResult = () => ({
  id: 'k1',
  kind: 'deadline' as const,
  key: 'deadline:1',
  label: '400 TE by Jul 14, 2027',
  createdAt: 1,
  payload: { ...PAYLOAD } as never,
  diagnostics: SNAPSHOT,
  consent: { nickname: '', sendCsv: false, sendDiagnostics: true },
});

describe.each([
  [LIVE, false],
  [BETA, true],
])('sends from %s', (host, on) => {
  it('any send of a result: diagnostics and their timeline go only from beta', async () => {
    await page(host);
    const bodies = posts();
    const res = await m.search
      .useChainSearchStore()
      .sendSubmission({ ...PAYLOAD, diagnostics: SNAPSHOT, timing: { v: 1 } } as never);
    expect(res.ok).toBe(true);
    expect(bodies).toHaveLength(1);
    expect('diagnostics' in bodies[0]).toBe(on);
    expect('timing' in bodies[0]).toBe(on);
    expect(bodies[0]).toMatchObject({ chain: PAYLOAD.chain, finalTE: 400 });
  });

  it('Send it now for a kept result whose own yes had them', async () => {
    await page(host);
    const s = m.search.useChainSearchStore();
    s.pendingSends = [keptResult()] as never;
    const bodies = posts();
    expect((await s.sendPending('k1')).ok).toBe(true);
    expect('diagnostics' in bodies[0]).toBe(on);
    if (on) expect(bodies[0].diagnostics).toMatchObject({ ...SNAPSHOT, sentFrom: 'kept' });
  });

  it('the choice every progress and final send reads', async () => {
    await page(host);
    expect(m.extras.sendDiagnostics.value).toBe(on);
    expect(m.extras.diagnosticsGo.value).toBe(on);
  });

  it('Yes to all turns them on on beta only, and leaves the stored choice alone on live', async () => {
    await page(host);
    m.consent.setConsent('diagnosticsDefault', false, true);
    m.study.yesToAll('anon', '');
    expect(m.consent.consentAgreed('diagnosticsDefault')).toBe(on);
    expect(m.study.studyState.rec.ticks.diag).toBe(on);
    m.consent.setConsent('diagnosticsDefault', true, true);
    m.study.answerYes({ share: true, csv: false, diag: false, checks: false }, 'anon', '');
    expect(m.consent.consentAgreed('diagnosticsDefault')).toBe(!on);
  });
});

const run = {
  findDisabled: false,
  running: false,
  optIn: true,
  anonymous: true,
  nickname: '',
  bestSoFarKind: 'fastest',
};
/** Every place that asked for them or said they can go. */
const PLACES: [string, () => Promise<{ default: unknown }>, Record<string, unknown>][] = [
  ['the two boxes', () => import('./auto/ShareExtras.vue'), {}],
  ['the agreement’s one line', () => import('./auto/ConsentSummary.vue'), {}],
  ['Before you send', () => import('./auto/FindBar.vue'), run],
  ['Before you send, not agreed', () => import('./auto/FindBar.vue'), { ...run, optIn: false }],
  ['Help improve the planner', () => import('./StudyForm.vue'), {}],
  ['Setup › Help improve the planner', () => import('./auto/StudySetup.vue'), {}],
  ['How It Works', () => import('./science/HowItWorks.vue'), {}],
];
describe('what the page says', () => {
  it.each(PLACES)('%s: nothing of diagnostics on live, as before on beta', async (_name, comp, props) => {
    const c = (await comp()).default as never;
    await page(LIVE);
    const live = await renderHtml(c, props, {}, [pinia]);
    expect(live.replace(/<!--[\s\S]*?-->/g, '')).not.toMatch(/diagnostic/i);
    await page(BETA);
    expect(textOf(await renderHtml(c, props, {}, [pinia]))).toMatch(/diagnostics/i);
  });

  it('the agreement under Run, as each site shows it', async () => {
    const c = (await import('./auto/FindBar.vue')).default as never;
    const words = async (host: string) => {
      await page(host);
      return textOf(await renderHtml(c, { ...run, optIn: false }, {}, [pinia]));
    };
    const live = await words(LIVE);
    expect(live).toContain('and never shown), plus my CSV if ticked below. Stop it early');
    expect(live).toContain('with the CSV so far if ticked below; that row');
    const beta = await words(BETA);
    expect(beta).toContain('plus my CSV if ticked below and, if ticked, private diagnostics (never shown). Stop it early');
    expect(beta).toContain('with the CSV so far and diagnostics if ticked below; that row');
  });

  it('Setup: with only an old diagnostics yes, nothing is shared on live and there is nothing to withdraw', async () => {
    const c = (await import('./auto/StudySetup.vue')).default as never;
    await page(LIVE);
    m.consent.setConsent('leaderboard', false, true);
    m.study.answerNo();
    const html = await renderHtml(c, {}, {}, [pinia]);
    expect(textOf(html)).toContain('Nothing is shared from this account.');
    expect(html).not.toContain('study-setup-withdraw"');
  });

  it('every other sentence that names them is behind the one check', () => {
    for (const f of ['ShareResult', 'RunProgressBar', 'StepAwayOptions', 'UnsentResults', 'YourSetup']) {
      const src = readFileSync(new URL(`./auto/${f}.vue`, import.meta.url), 'utf8');
      const template = src.slice(0, src.indexOf('<script')).replace(/<!--[\s\S]*?-->/g, '');
      expect(template, f).toContain('diagnosticsAllowed()');
      // Whatever names them sits within a few lines of the check.
      for (const hit of template.matchAll(/diagnostics(?!Allowed)/gi))
        expect(
          template.slice(Math.max(0, hit.index - 700), hit.index),
          `${f}: ${template.slice(hit.index - 40, hit.index + 30)}`
        ).toContain('diagnosticsAllowed()');
    }
  });

  it('About says only how long the ones already sent are kept', () => {
    const about = readFileSync(new URL('../../public/about.html', import.meta.url), 'utf8');
    expect(about.match(/diagnostics/gi)).toHaveLength(1);
    expect(about).toContain('<td>Private diagnostics, instant-answer checks, refused results</td>');
  });
});
