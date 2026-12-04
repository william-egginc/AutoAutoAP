import { describe, expect, it } from 'vitest';
import { FOLLOW_CANNOT_LATER, FOLLOW_CANNOT_LATER_NOTE, followCannotLine, followOldPlanLabel } from './followMissWords';

describe('no route makes the date (Words, 17 Nov 2026)', () => {
  const all = [
    followCannotLine('Jul 14, 2027', false),
    followCannotLine('Jul 14, 2027', true),
    FOLLOW_CANNOT_LATER,
    FOLLOW_CANNOT_LATER_NOTE,
    followOldPlanLabel('Nov 14, 2026 at 9:00 AM'),
  ];
  it('each is under 170 characters, with no banned phrase', () => {
    for (const s of all) {
      expect(s.length).toBeLessThan(170);
      expect(s).not.toMatch(/this device|this computer|^Your plan|[io]n your plan/i);
    }
  });
  it('says the date or Egg Day', () => {
    expect(all[0]).toContain('No route can make Jul 14, 2027 now');
    expect(all[1]).toContain('No route can make Egg Day now');
  });
  it("'See By a date for this date' is gone: searching the same date again cannot help (orchestrator, 17 Nov 2026)", async () => {
    expect(await import('./followMissWords')).not.toHaveProperty('FOLLOW_CANNOT_SEE');
  });
});

describe('followOldPlanLabel: which part is from which save (UI, 3 Dec 2026; DRAFT for Words)', () => {
  it('the usual line without the flag; with it, Next step and the ascension\'s shifts are the newest save\'s and the prestige times the route\'s', () => {
    expect(followOldPlanLabel('Dec 3 at 3:13 PM')).toBe('This is the route you follow, worked out on your save from Dec 3 at 3:13 PM. It was not checked against your newest save.');
    const t = followOldPlanLabel('Dec 3 at 3:13 PM', true);
    expect(t).toBe("This is the route you follow, worked out on your save from Dec 3 at 3:13 PM. Next step and this ascension's shifts are worked out on your newest save; the prestige times are the route's.");
    expect(t).not.toContain('not checked');
    expect(t.length).toBeLessThan(220);
  });
});

describe('wiring: the header line and the diagnostic', () => {
  it('Right now passes the flag; the page publishes window.__aaapNow', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const card = readFileSync(path.resolve(__dirname, '../components/myruns/RightNowCard.vue'), 'utf8');
    const page = readFileSync(path.resolve(__dirname, '../composables/useNowPage.ts'), 'utf8');
    expect(card).toContain('followOldPlanLabel(dateAt(f.pricedSave, props.now, props.zone), !!p.simShifts)');
        expect(page).toContain('(window as unknown as { __aaapNow?: unknown }).__aaapNow = { ...d, at: Date.now() };');
  });
});

describe('wiring: "checking..." is said only while a pricing record is asked for or worked out (QA, 3 Dec 2026: record needed, nothing asking)', () => {
  it('the stale-record label needs a request, and the diagnostic says why none is made', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const page = readFileSync(path.resolve(__dirname, '../composables/useNowPage.ts'), 'utf8');
    expect(page).toContain('...(pick.source.stale && pricingRecordPending() ? { staleAt: pick.source.at } : {}),');
    expect(page).toContain("return st === 'working' || st === 'waiting';");
    expect(page).toContain('instantNeedWhy: instantNeedWhy.value,');
    for (const why of ['typed starting TE', 'no account', 'no pricing setup', 'start wait', 'setup not loaded', 'final TE not above the save'])
      expect(page).toContain(`'${why}'`);
  });
});

