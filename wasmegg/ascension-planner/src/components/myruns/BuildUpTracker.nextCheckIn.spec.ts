/**
 * THE "NEXT CHECK-IN" LINE (wireframes/research-bundles-proposal-2026-12-12.md 3a): plain text under the "Now" paragraph; the next check-in not fully
 * ticked (cheap sweeps and skipped ones excluded, as `trackerSummary` does); "Check in now" only once Jordan OKs it (CHECK_IN_NOW_OFFERED, off);
 * not shown with no next check-in or in a state with no plan.
 */
import { describe, expect, it } from 'vitest';
import { renderHtml, textWithDots as textOf } from '@/test/renderComponent';
import BuildUpTracker from './BuildUpTracker.vue';
import { buildUpTracker, trackerSummary } from '@/lib/buildUpTracker';
import { fixturePlan, HOURS, mt, NO_BUY_TIME, ZONE } from '@/lib/buildUpTracker.fixture';
import { CHECK_IN_NOW_OFFERED, NEXT_CHECK_IN_WORDS } from '@/lib/researchBundleWords';
import { nextCheckInClock } from '@/lib/buildUpNext';
import type { TrackerState } from '@/composables/useBuildUpTracker';

const plan = fixturePlan();
const run = (now: number) => buildUpTracker({ actions: plan.actions, zone: ZONE, hours: HOURS, siloSeconds: plan.siloSeconds, startSilos: 1, startEgg: 'curiosity', now, sendShips: false, ...NO_BUY_TIME });
const html = async (state: TrackerState, now: number, ticks: ReadonlySet<string> = new Set()) => {
  const result = run(now);
  return renderHtml(BuildUpTracker, {
    state,
    open: true,
    result: state === 'ready' ? result : null,
    ticks,
    summary: state === 'ready' ? trackerSummary(result, ticks) : null,
    now,
    zone: ZONE,
    saveSeconds: now - 300,
    planSave: mt(10, 30, 8, 41),
  });
};

describe('the "Next check-in" line', () => {
  const NOW = mt(10, 30, 8, 30);
  it('shows the next check-in\'s time under the "Now" paragraph, and the header says the same time', async () => {
    const h = await html('ready', NOW);
    const result = run(NOW);
    const next = trackerSummary(result, new Set()).next!;
    const clock = nextCheckInClock(next.at, ZONE, NOW);
    expect(h).toContain('data-testid="buildup-nextcheckin"');
    expect(textOf(h)).toContain(NEXT_CHECK_IN_WORDS(clock));
    expect(textOf(h)).toContain(`next ${clock}`);
    expect(h.indexOf('data-testid="buildup-now"')).toBeLessThan(h.indexOf('data-testid="buildup-nextcheckin"'));
  });
  it('capitals, "about", and no dashes', async () => {
    const t = textOf(await html('ready', NOW));
    expect(t).toMatch(/Next check-in about \d{1,2}:\d{2} (AM|PM)/);
  });
  it('due or overdue: "Check in now" is off, so no line (the Due now fold says it)', async () => {
    expect(CHECK_IN_NOW_OFFERED).toBe(false);
    const late = run(mt(10, 30, 8, 30));
    const next = trackerSummary(late, new Set()).next!;
    const h = await html('ready', next.at + 600);
    expect(h).not.toContain('data-testid="buildup-nextcheckin"');
    expect(textOf(h)).not.toContain('Check in now');
  });
  it('nothing left to buy: no line', async () => {
    const result = run(NOW);
    const all = new Set(result.lines.filter(l => l.tickable).map(l => l.key));
    expect(await html('ready', NOW, all)).not.toContain('data-testid="buildup-nextcheckin"');
  });
  it.each(['noSave', 'noRoute', 'notBuilding', 'working', 'failed', 'checking'] as TrackerState[])('no line in state %s', async state => {
    expect(await html(state, NOW)).not.toContain('data-testid="buildup-nextcheckin"');
  });
});
