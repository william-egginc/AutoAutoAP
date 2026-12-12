/**
 * Every board row says which level made it.
 *  - Fastest's Smart search sends its effort as `level`, a Full sweep 'exhaustive'.
 *  - By a date sends the level bar's level for a Nearby routes (Simple) run, 'exhaustive' for the boxes.
 * Light's own send (`level: 'light'`) is gone (code review 22 Nov 2026, dead-lib-6); old 'light' rows are
 * still read (search/submission.ts, lib/boardRowGuard.ts, lib/leaderboardRank.ts, search/sentOnBoard.ts).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

function memoryStorage() {
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
  });
  return mem;
}

const START = 1_800_000_000;
const DAY = 86400;
const TE = 200;

async function fresh() {
  vi.stubEnv('VITE_SUBMIT_URL', 'https://collector.test/submit');
  vi.resetModules();
  setActivePinia(createPinia());
  const { useChainSearchStore } = await import('./chainSearch');
  const submission = await import('@/search/submission');
  const s = useChainSearchStore();
  return { s, submission };
}

beforeAll(async () => {
  await import('./chainSearch');
}, 60_000);
afterAll(() => vi.resetModules());
beforeEach(() => {
  vi.unstubAllGlobals();
  memoryStorage();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('every kind of row says its level', () => {
  it('Fastest Smart search: its effort; a Full sweep: exhaustive', async () => {
    const { s } = await fresh();
    s.bestChain = [212, 280, 490];
    s.bestDays = 700;
    s.effort = 'normal';
    expect(s.buildRunSubmission('')!.level).toBe('normal');
    s.effort = 'thorough';
    expect(s.buildRunSubmission('')!.level).toBe('thorough');
    s.effort = 'quick';
    expect(s.buildRunSubmission('')!.level).toBe('quick');
    expect(s.buildRunSubmission('')!.effort).toBe('quick');
    s.searchSpace = { mode: 'range', range: { lo: 200, hi: 300, step: 10 }, chains: 10, chainsPriced: 10 } as never;
    expect(s.buildRunSubmission('')!.level).toBe('exhaustive');
  });

  it("the level is the SENDING run's, not the last Exhaustive setup's (bf6034eb: a Fast row went out as exhaustive)", async () => {
    const { s } = await fresh();
    s.bestChain = [212, 280, 490];
    s.bestDays = 700;
    s.effort = 'quick';
    // An earlier Exhaustive setup is still stated in the store; the result on screen is from a Fast (Smart) run.
    s.searchSpace = { mode: 'range', range: { lo: 200, hi: 300, step: 10 }, chains: 10, chainsPriced: 10 } as never;
    s.runKindUsed = 'smart';
    expect(s.buildRunSubmission('')!.level).toBe('quick');
    // And the reverse: an Exhaustive run's row says exhaustive whatever the effort left in the store reads.
    s.runKindUsed = 'full';
    expect(s.buildRunSubmission('')!.level).toBe('exhaustive');
    s.effort = 'thorough';
    expect(s.buildRunSubmission('')!.level).toBe('exhaustive');
    // A Smart run after it says its own effort.
    s.runKindUsed = 'smart';
    expect(s.buildRunSubmission('')!.level).toBe('thorough');
  });

  it('every start sets the run kind (source)', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const src = fs.readFileSync(path.join(__dirname, 'chainSearch.ts'), 'utf8');
    expect(src).toContain("runKindUsed.value = 'full';");
    expect(src).toContain("runKindUsed.value = 'smart';");
    expect(src).toContain("runKindUsed.value = summary.space ? 'full' : 'smart';");
    expect(src).toContain("(runKindUsed.value ?? (searchSpace.value ? 'full' : 'smart')) === 'full' ? 'exhaustive'");
  });

  it("By a date: the level bar's for Nearby routes, exhaustive for the boxes, none when not recorded", async () => {
    const { s } = await fresh();
    const route = { chain: [212, 300], reachAt: START + 300 * DAY, ascendAt: START + 300 * DAY, spare: 0, legs: [] };
    const run = { deadline: START + 400 * DAY, planStart: START, te: TE, priced: 5 };
    const near = s.buildDeadlineSubmission(route, '', { ...run, simple: true, level: 'normal' })!;
    expect(near.level).toBe('normal');
    expect(near.mode).toBe('simple');
    expect(near.effort).toBe('deadline');
    expect(s.buildDeadlineSubmission(route, '', { ...run, simple: true, level: 'quick' })!.level).toBe('quick');
    expect(s.buildDeadlineSubmission(route, '', { ...run, simple: true, level: 'thorough' })!.level).toBe('thorough');
    expect(s.buildDeadlineSubmission(route, '', { ...run })!.level).toBe('exhaustive');
    // A Nearby routes answer saved before 15 Oct: left off, never guessed.
    expect('level' in s.buildDeadlineSubmission(route, '', { ...run, simple: true })!).toBe(false);
  });
});

describe('an older collector', () => {
  it('the new fields are optional: a row without them is valid, and they are only set when known', async () => {
    const { submission } = await fresh();
    const base = {
      chain: [212, 280, 490],
      seconds: 700 * DAY,
      legs: [],
      planStart: START,
      timezone: 'UTC',
      currentTE: TE,
      finalTE: 490,
      effort: 'quick',
      availability: null,
      holdShifts: false,
      artifacts: [],
      stones: [],
      chainsPriced: 1,
    };
    const plain = submission.buildSubmission(base);
    expect('level' in plain || 'atOnce' in plain || 'lightFrom' in plain).toBe(false);
    expect(submission.validateSubmission(plain)).toEqual([]);
    const withLevel = submission.buildSubmission({ ...base, level: 'quick' });
    expect(withLevel.level).toBe('quick');
    // Anything else is never sent, and refused by the shared rules if a hand-made body has it.
    expect('level' in submission.buildSubmission({ ...base, level: 'balanced' as never })).toBe(false);
    expect(submission.validateSubmission({ ...plain, level: 'balanced' })).toEqual([
      expect.stringMatching(/^level must be one of/),
    ]);
    expect(submission.validateSubmission({ ...plain, level: 'x'.repeat(100) })).toHaveLength(1);
    expect(submission.validateSubmission({ ...plain, atOnce: 'yes' })).toEqual(['atOnce must be true or false']);
    expect(submission.validateSubmission({ ...plain, lightFrom: 'somewhere' })).toHaveLength(1);
  });
});
