/**
 * Code review 22 Nov 2026, rel-composables-gaps-2: switching account mid-run (the header's Load, a saved-account pill:
 * App.vue's `setConsentAccount`) ended that run's phone link, then began a new one under the other account's stored
 * tick, and wrote the other account's Stepping-away ticks into the running run's mark. The run's link and mark now
 * belong to the account the run started on; the box still shows the account on screen. The collector is a stub:
 * `fetch` is replaced, nothing is posted anywhere real. Accounts are the plain strings 'A' and 'B'.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';

const backing = new Map<string, string>();
function stubBrowser(): void {
  backing.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => void backing.set(k, String(v)),
    removeItem: (k: string) => void backing.delete(k),
  });
  vi.stubGlobal('window', { location: { href: 'https://planner.test/' } });
}
const mem = () => ({
  getItem: (k: string) => backing.get(k) ?? null,
  setItem: (k: string, v: string) => void backing.set(k, String(v)),
  removeItem: (k: string) => void backing.delete(k),
});
const flush = async () => {
  for (let i = 0; i < 5; i++) {
    await nextTick();
    await new Promise(r => setTimeout(r, 0));
  }
};

/** One fresh module graph: the consent, phone link and Stepping away? modules share their state. */
async function setup() {
  vi.resetModules();
  stubBrowser();
  const consent = await import('./useConsent');
  const watch = await import('./useWatchLink');
  const step = await import('./useStepAway');
  const sa = await import('@/search/stepAway');
  const st = mem();
  // B's own choices, stored on an earlier visit: the phone link, the watcher tab and the automatic carry-on.
  consent.resetConsents(st, async id => id);
  await consent.setConsentAccount('B');
  consent.setConsent('watchPhone', true, true);
  consent.setConsent('watchTab', true, true);
  consent.setConsent('carryOn', true, true);
  // This visit: A on screen, with the phone link ticked and nothing else.
  consent.resetConsents(st, async id => id);
  await consent.setConsentAccount('A');
  consent.setConsent('watchPhone', true, true);
  await flush();

  const calls: { url: string; body: Record<string, unknown> }[] = [];
  let running: 'smart' | 'sweep' | 'deadline' | null = null;
  watch.resetWatchLink();
  watch.installWatchLink({
    collector: () => 'https://c.example',
    buildCollector: () => 'https://c.example',
    progress: () => ({ done: 100, total: 400, secondsLeft: 3600, best: null }),
    workers: () => 8,
    deadline: () => null,
    running: () => running,
    origin: () => 'https://site.example',
    base: () => '/ascension-planner/',
    fetch: (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) });
      return new Response('{}');
    }) as typeof fetch,
  });
  step.installStepAway({ workerBudget: ref(8), machineThreads: 16, account: async () => 'A', log: () => undefined });
  return {
    consent,
    watch,
    step,
    sa,
    calls,
    startRun: async () => {
      running = 'deadline';
      watch.watchLinkRunStarted('deadline');
      await step.stepAwayRunStarted('deadline');
      await flush();
    },
  };
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe("another account loaded mid-run leaves the run's phone link and mark alone (code review 22 Nov 2026, rel-composables-gaps-2)", () => {
  it("no 'stopped' post, the same link, and the run's mark unchanged", async () => {
    const t = await setup();
    await t.startRun();
    const link = t.watch.activeWatch.value!;
    expect(link.status).toBe('running');
    const id = link.link.id;
    const mark = t.sa.readRunMark();
    expect(mark?.autoCarryOn).toBe(false);
    t.calls.length = 0;

    // The player loads alt B; B's stored choices (phone link, watcher tab, carry-on on) come in.
    await t.consent.setConsentAccount('B');
    await flush();

    expect(t.calls.filter(c => c.url.endsWith('/watch'))).toEqual([]);
    expect(t.watch.activeWatch.value?.status).toBe('running');
    expect(t.watch.activeWatch.value?.link.id).toBe(id);
    expect(t.sa.readRunMark()).toEqual(mark);
    // The box shows the account on screen.
    expect(t.step.stepAwayOptions.value.autoCarryOn).toBe(true);
  });
});
