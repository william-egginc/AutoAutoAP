/**
 * THE TIPS (wireframes/research-bundles-proposal-2026-12-12.md 3b, 3c): the "Now" tip says the new spacing sentence and no longer "at least 1 min apart";
 * every research row has one payback tip (its first buy's payback), none on rows with no payback, on ticked rows or on non-research rows; the tip
 * is not in the row's text or `lineText()`, so ticking, strike-through and "Bought so far" are unchanged.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSSRApp, h, type Component } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { renderHtml, textWithDots as textOf } from '@/test/renderComponent';
import BuildUpTracker from './BuildUpTracker.vue';
import { buildUpTracker, lineText, trackerSummary } from '@/lib/buildUpTracker';
import { fixturePlan, HOURS, mt, NO_BUY_TIME, ZONE } from '@/lib/buildUpTracker.fixture';
import { PLAN_TIP_WORDS, SPACING_TIP_WORDS, TICK_TIP_WORDS } from '@/lib/researchBundleWords';
import type { BuildUpAction } from '@/search/buildUpActions';

const NOW = mt(10, 30, 8, 30);
const base = fixturePlan();
const withPayback = (seconds: number | null): BuildUpAction[] =>
  base.actions.map(a => (a.kind === 'research' && seconds !== null ? { ...a, payback: seconds, gain: 1 } : a));
const run = (actions: BuildUpAction[]) => buildUpTracker({ actions, zone: ZONE, hours: HOURS, siloSeconds: base.siloSeconds, startSilos: 1, startEgg: 'curiosity', now: NOW, sendShips: false, ...NO_BUY_TIME });
const propsFor = (result: ReturnType<typeof run>, ticks: ReadonlySet<string> = new Set()) => ({
  state: 'ready',
  open: true,
  result,
  ticks,
  summary: trackerSummary(result, ticks),
  now: NOW,
  zone: ZONE,
  saveSeconds: NOW - 300,
  planSave: mt(10, 30, 8, 41),
});
/** The rendered HTML, and the component's setup state (to read `paybackTip`). */
async function renderWith(p: Record<string, unknown>): Promise<{ html: string; state: Record<string, unknown> }> {
  let state: Record<string, unknown> = {};
  const app = createSSRApp({ render: () => h(BuildUpTracker as Component, p) });
  app.mixin({
    created(this: { $: { type: { __file?: string }; setupState: Record<string, unknown> } }) {
      if (this.$.type.__file?.endsWith('/BuildUpTracker.vue')) state = this.$.setupState;
    },
  });
  return { html: await renderToString(app), state };
}

describe('the "Now" tip', () => {
  const vue = readFileSync(new URL('./BuildUpTracker.vue', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  it('reads the three sentences from the Words file, and "at least 1 min apart" is gone', () => {
    expect(vue).toContain('{{ PLAN_TIP_WORDS(dayClock(planSave, zone, now)) }}');
    expect(vue).toContain('{{ SPACING_TIP_WORDS }}');
    expect(vue).toContain('{{ TICK_TIP_WORDS }}');
    expect(vue).not.toMatch(/at least 1 min apart/);
    expect(vue).toMatch(/\{\{ TICK_TIP_WORDS \}\}<template v-if="shown\.buyRule"/);
  });
  it('the sentences are the approved ones', () => {
    expect(PLAN_TIP_WORDS('8:41 AM')).toBe('Plan from your save of 8:41 AM.');
    expect(SPACING_TIP_WORDS).toMatch(/^Check-ins are spaced by how fast each buy pays for itself/);
    expect(TICK_TIP_WORDS).toBe('Lines tick themselves from your save; tick the rest by hand.');
  });
});

describe('the payback tip on a research row', () => {
  it('each research row has one, with the first buy\'s payback ("2 h 13 min")', async () => {
    const result = run(withPayback(7980));
    const { html, state } = await renderWith(propsFor(result));
    const rows = result.lines.filter(l => l.kind === 'research' && l.payback);
    expect(rows.length).toBeGreaterThan(0);
    // A collapsed later day lists fewer lines: every research row that IS on the page has its tip, and the page has some.
    const onPage = rows.filter(l => html.includes(`data-testid="buildup-tick-${l.key}"`));
    expect(onPage.length).toBeGreaterThan(0);
    for (const l of onPage) {
      expect(html).toContain(`data-testid="buildup-payback-${l.key}"`);
      expect((state.paybackTip as (l: unknown) => string)(l)).toBe('Pays for itself in about 2 h 13 min');
    }
    expect((html.match(/data-testid="buildup-payback-/g) ?? []).length).toBe(onPage.length);
  });
  it('none when no payback is known (a plan kept before the field), under a minute, or a day and over', async () => {
    for (const p of [null, 30, 59, 86400, 200000]) {
      const result = run(withPayback(p));
      const { html } = await renderWith(propsFor(result));
      expect(html).not.toContain('data-testid="buildup-payback-');
    }
  });
  it('none on a ticked row, and none on a row that is not research', async () => {
    const result = run(withPayback(7980));
    const first = result.lines.find(l => l.kind === 'research' && l.payback)!;
    const { html, state } = await renderWith(propsFor(result, new Set([first.key])));
    expect(html).not.toContain(`data-testid="buildup-payback-${first.key}"`);
    for (const l of result.lines.filter(l => l.kind !== 'research')) expect((state.paybackTip as (l: unknown) => string)(l)).toBe('');
  });
  it('the tip is in no line\'s text, so ticks and "bought" are unchanged', () => {
    const result = run(withPayback(7980));
    for (const l of result.lines) expect(`${lineText(l)} ${l.text}`).not.toMatch(/Pays for itself/);
    // lineText is time, text and tail only: the payback fields never enter it.
    for (const l of result.lines) expect(lineText(l)).toBe([l.time, l.text, l.tail].filter(Boolean).join(' · '));
  });
  it('the row text does not carry the tip', async () => {
    const result = run(withPayback(7980));
    const { html } = await renderWith(propsFor(result));
    expect(textOf(html)).not.toContain('Pays for itself');
  });
});
