/**
 * My Runs' Build-up tracker (BuildUpTracker.vue): each fold state, the lines in the oracle format, ticks shown from
 * what is kept, days collapsed or open, and the template rules (type scale, explicit spaces). Rendered on the server
 * (test/renderComponent.ts), placeholder plan (lib/buildUpTracker.fixture.ts), fixed clock.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSSRApp, h, type Component } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { renderHtml, textWithDots as textOf } from '@/test/renderComponent';
import BuildUpTracker from './BuildUpTracker.vue';
import { buildUpTracker, CHECK_IN_GAP, dayView, lineText, trackerSummary } from '@/lib/buildUpTracker';
// The placeholder plan is pinned to the pre-window 60 s rule (`gapSeconds`): the check-in window (13 Dec 2026) is pinned in lib/buildUpTracker.window.spec.ts.
import { fixturePlan, HOURS, mt, NO_BUY_TIME, ZONE } from '@/lib/buildUpTracker.fixture';
import { boughtFromSave, effectiveTicks, farmOfStart, type SaveFarm } from '@/lib/buildUpBought';
import type { TrackerState } from '@/composables/useBuildUpTracker';

const NOW = mt(10, 30, 12, 10);
const plan = fixturePlan();
const result = buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions: plan.actions, zone: ZONE, hours: HOURS, siloSeconds: plan.siloSeconds, startSilos: 1, startEgg: 'curiosity', now: NOW, sendShips: false, ...NO_BUY_TIME });

function props(state: TrackerState, over: Record<string, unknown> = {}) {
  const ticks = new Set<string>();
  return {
    state,
    open: true,
    result: state === 'ready' ? result : null,
    ticks,
    summary: state === 'ready' ? trackerSummary(result, ticks) : null,
    now: NOW,
    zone: ZONE,
    saveSeconds: mt(10, 30, 12, 5),
    planSave: mt(10, 30, 8, 41),
    ...over,
  };
}
const render = async (state: TrackerState, over: Record<string, unknown> = {}) => renderHtml(BuildUpTracker, props(state, over));
/** Rendered with `poke` run on the component's setup state first (a press played, as PanelFold.spec does). */
async function renderOpened(p: Record<string, unknown>, poke: (s: Record<string, unknown>) => void): Promise<string> {
  const app = createSSRApp({ render: () => h(BuildUpTracker as Component, p) });
  app.mixin({
    created(this: { $: { type: { __file?: string }; setupState: Record<string, unknown> } }) {
      if (this.$.type.__file?.endsWith('/BuildUpTracker.vue')) poke(this.$.setupState);
    },
  });
  return renderToString(app);
}

describe('BuildUpTracker: the states', () => {
  it('not on virtue: nothing', async () => {
    expect(textOf(await render('hidden'))).toBe('');
  });
  it.each([
    ['noSave', 'load your save to see it', 'Load your save to see your build-up here.'],
    ['noRoute', 'follow a route first', 'Follow a route on Right now and its build-up shows here.'],
    ['notBuilding', 'nothing to buy until your next prestige', 'Nothing to buy until your next prestige'],
    // The dots are drawn (AnimatedDots, spec-dots 1 Nov 2026): read here as the "..." they show.
    ['working', 'working it out...', 'Working out your build-up'],
    ['failed', 'could not be worked out', "The build-up list could not be worked out (worker ran out of memory). Right now's shifts still hold."],
  ] as const)('%s: its hint and its line', async (state, hint, body) => {
    const html = await render(state, { failReason: 'worker ran out of memory', open: false });
    expect(html).toContain('data-testid="buildup-tracker"');
    expect(textOf(html)).toContain(`Build-up tracker ${hint}`);
    expect(textOf(html)).toContain(body);
  });
  it('closed by default when the page says so, open when it says so', async () => {
    expect(await render('notBuilding', { open: false })).not.toMatch(/<details[^>]*\sopen/);
    expect(await render('ready')).toMatch(/<details[^>]*\sopen/);
  });
});

describe('BuildUpTracker: the list', () => {
  it('summary, now and save lines, day headers, oracle lines, the footer', async () => {
    const t = textOf(await render('ready'));
    expect(t).toContain('Build-up tracker 0 of ');
    expect(t).toMatch(/check-ins done · next 8:41 AM \(3 h 29 min ago\)/);
    expect(t).toMatch(/Now Fri Oct 30 12:10 PM · your save Fri Oct 30 12:05 PM \(5 min old\) ?\./);
    // Behind the "?" after the save line since 5 Nov 2026 (UX fluff review 2, item R12): a HelpTip, read from the source.
    expect(t).not.toContain('Plan from your save of');
    expect(fs.readFileSync(path.join(__dirname, 'BuildUpTracker.vue'), 'utf8').replace(/\s+/g, ' ')).toContain('<HelpTip data-testid="buildup-plan" :glyph="TIP_GLYPH" >{{ PLAN_TIP_WORDS(dayClock(planSave, zone, now)) }}{{ \' \' }}{{ SPACING_TIP_WORDS }}');
    expect(t).toContain('Fri Oct 30 18 check-ins Show less');
    expect(t).toContain('Fri Nov 13 1 check-in 10:00 AM');
    expect(t).toContain('9:02 AM · buy 14 Hyperloop Trains (slots 1-14), cars to 5 · offline 1 min');
    // Fri Oct 30 is open with 32 lines: its first 8, then "Show all 32" (UX fluff review 2, 5 Nov 2026, item R12; the
    // cap is BuildUpTracker.cap.spec's). Its later lines, such as the wait for the sale, are the plan's still.
    // The cap counts lines still to do since spec-trackercompact (8 Nov 2026): "Show all N still to do".
    expect(t).toContain(`9:04 AM · buy 1 Hyperloop Train (slot 17), cars to 5 Show all ${result.days[0].lines.filter(l => l.tickable).length} still to do Sat Oct 31`);
    expect(result.lines.map(lineText)).toContain('wait for the sale: offline until Fri Oct 30 10:00 AM (25 min)');
    expect(t).toContain('clocks go back 1 h at 2:00 AM');
    expect(t).toContain('Times are in your time zone (America/Denver), rounded down to the minute. Times include a little time for each thing you buy, such as research, habs, vehicles and silos, and for each artifact set swap.');
  });
  it('bold lines are bold, research is not', async () => {
    const html = await render('ready');
    expect(html).toMatch(/<span class="font-bold">shift to Kindness<\/span>/);
    expect(html).toMatch(/<span class="">buy Grav Plating \(17 → 18\), Crystalline Shelling \(58 → 67\), Autonomous Vehicles \(1 → 2\)<\/span>/);
  });
  it('a checkbox per check-in line with its label; kept ticks show checked', async () => {
    const key = result.checkIns[1].keys[0];
    const html = await render('ready', { ticks: new Set([key]), summary: trackerSummary(result, new Set([key])) });
    const box = html.match(new RegExp(`<input[^>]*data-testid="buildup-tick-${key.replace(':', '\\:')}"[^>]*>`))?.[0] ?? '';
    expect(box).toContain('checked');
    expect(box).toContain('aria-label="Done: 8:42 AM · buy Comfortable Nests (0 → max)');
    expect(html.match(/type="checkbox"/g)?.length).toBeGreaterThan(10);
    // Event and wait lines have no checkbox.
    expect(html).not.toMatch(/aria-label="Done: wait for the sale/);
    expect(html).not.toMatch(/aria-label="Done: 10:00 AM · research sale starts/);
  });
  it('today and tomorrow open; a later day collapsed to its bold lines, with "+ N more · show all"', async () => {
    const t = textOf(await render('ready'));
    // Fri Nov 6 (collapsed): its research beyond the first is hidden.
    expect(t).toContain('10:00 AM · buy Multiversal Layering (1 → 2)');
    expect(t).not.toContain('buy Enlightened Chickens (95 → 96)');
    expect(t).toContain('+ 1 more · show all');
    expect(t).toContain('Show all ');
    expect(t).toContain('Show less');
  });
  it('a collapsed day has one way to show all, under its lines: not "Show all N" in its header too (spec-tidy)', async () => {
    const html = await render('ready');
    const more = [...html.matchAll(/data-testid="buildup-more-([\d-]+)"/g)].map(m => m[1]);
    expect(more.length).toBeGreaterThan(0);
    for (const ymd of more) expect(html, ymd).not.toContain(`data-testid="buildup-showall-${ymd}"`);
  });
  it('the silo strip when the trick does not fit', async () => {
    const short = buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions: plan.actions, zone: ZONE, hours: HOURS, siloSeconds: 3600, startSilos: 1, startEgg: 'curiosity', now: NOW });
    const t = textOf(await render('ready', { result: short, summary: trackerSummary(short, new Set()), siloWarnings: 2 }));
    expect(t).toContain('The silo trick does not fit 2 times: see the amber lines.');
    expect(t).toContain('Your silos hold 9 h: going offline Mon Nov 2 12:59 AM does not reach Mon Nov 2 10:01 AM.');
  });
});

describe('A1 CHOICE (spec-a1choice): finishing without buying followed', () => {
  it('picked: "You chose to finish without buying" in place of the generic line, and in the closed hint', async () => {
    const html = await render('notBuilding', { finishChosen: 'picked', open: false });
    const t = textOf(html);
    expect(html).toContain('data-testid="buildup-finish-chosen"');
    expect(t).toContain('Build-up tracker you chose to finish without buying');
    expect(t).toContain('You chose to finish without buying: nothing to buy until your next prestige.');
    expect(t).not.toContain('the build-up list shows while you build');
  });
  it('by default: why (the sooner), never "You chose"', async () => {
    const t = textOf(await render('notBuilding', { finishChosen: 'default' }));
    expect(t).toMatch(/Finishing without buying ends this ascension no later than building on/);
    expect(t).not.toContain('You chose');
  });
  it('not chosen: the generic line as before', async () => {
    expect(textOf(await render('notBuilding'))).toContain('Nothing to buy until your next prestige: the build-up list shows while you build.');
  });
});

describe('dayView (per-day show all)', () => {
  const fri = result.days[0];
  it('open: every line; collapsed: bold and event lines and the first line not ticked', () => {
    expect(dayView(fri, true, new Set()).lines).toHaveLength(fri.lines.length);
    const c = dayView(fri, false, new Set());
    expect(c.lines.filter(l => l.granular)).toHaveLength(1);
    expect(c.hidden).toBe(fri.lines.filter(l => l.granular).length - 1);
    const firstResearch = fri.lines.find(l => l.granular)!;
    const after = dayView(fri, false, new Set([firstResearch.key]));
    expect(after.lines.find(l => l.granular)).not.toBe(firstResearch);
  });
});

describe('the template rules', () => {
  const src = fs.readFileSync(path.join(__dirname, 'BuildUpTracker.vue'), 'utf8');
  const tpl = src.slice(0, src.lastIndexOf('</template>'));
  it('type scale tokens only, no caps or weight classes outside .label', () => {
    expect(tpl).not.toMatch(/text-\[\d|uppercase|font-medium|font-semibold|font-mono|text-xs|text-sm\b|text-base|text-lg/);
    expect(tpl).toContain('tabular-nums');
    expect(tpl).toContain('class="label');
  });
  it('44 px targets for the boxes and the show-all buttons', () => {
    expect(tpl).toMatch(/<label[\s\S]*?min-h-\[44px\] min-w-\[44px\]/);
    // 3: the open day's "Show all N" under its first 8 lines (5 Nov 2026).
    expect(tpl.match(/min-h-\[44px\] px-2/g)?.length).toBe(3);
  });
});

// ------------------------------------------------------------------ Phase 2: ticks from the save
describe('BuildUpTracker Phase 2: ticks from the save', () => {
  const START = plan.start!;
  const save = (levels: Record<string, number>, over: Partial<SaveFarm> = {}): SaveFarm => ({ ...farmOfStart(START), researchLevels: levels, ...over });
  /** Props as the composable makes them, for a save and the player's overrides. */
  function fromSave(f: SaveFarm, on: string[] = [], off: string[] = [], over: Record<string, unknown> = {}) {
    const b = boughtFromSave({ lines: result.lines, save: f, start: START, startEgg: 'curiosity' });
    const auto = new Map(result.lines.filter(l => l.tickable).map(l => [l.key, b.lines.get(l.key)?.auto ?? null] as const));
    const e = effectiveTicks(auto, new Set(on), new Set(off));
    return props('ready', { ticks: e.ticked, summary: trackerSummary(result, e.ticked), bought: b.lines, tickSource: e.source, saveFit: b.fit, ...over });
  }
  const first = result.lines.find(l => l.kind === 'research')!;
  const PART = { comfy_nests: 50, excitable_chickens: 25, bigger_eggs: 1 };

  it('a partly bought line: "3 of 5 bought" in amber, the bought names struck through (and said for screen readers)', async () => {
    const html = await renderHtml(BuildUpTracker, fromSave(save(PART)));
    const t = textOf(html);
    expect(t.replace(/ ,/g, ',')).toContain(
      '8:42 AM · buy Comfortable Nests (0 → max) (bought), Excitable Chickens (0 → max) (bought), Bigger Eggs (0 → 1) (bought), Internal Hatchery Expansion (tier 5) (0 → max), Internal Hatchery Expansion (tier 7) (0 → 5) · offline 5 min · 3 of 5 bought'
    );
    expect(html).toMatch(/<span class="tabular-nums text-amber-800"[^>]*>3 of 5 bought<\/span>/);
    expect(html.match(/class="line-through decoration-slate-400"/g)?.length).toBe(3);
    expect(html).toMatch(/<span class="line-through decoration-slate-400">Comfortable Nests \(0 → max\)<span class="sr-only"> \(bought\)<\/span><\/span>/);
    // Not ticked: the checkbox is empty.
    const box = html.match(new RegExp(`<input[^>]*data-testid="buildup-tick-${first.key.replace(':', '\\:')}"[^>]*>`))![0];
    expect(box).not.toContain('checked');
  });

  it('a bought line: ticked, "bought", and the label says it came from the save', async () => {
    // Both lines ticked from the save are the day's leading done run, folded into one green line since
    // spec-trackercompact (8 Nov 2026): opened here (its press played on the setup state) to read the line.
    const html = await renderOpened(fromSave(save({ ...PART, internal_hatchery3: 15, internal_hatchery4: 5 })), s => (s.toggleRun as (y: string) => void)('2026-10-30'));
    const box = html.match(new RegExp(`<input[^>]*data-testid="buildup-tick-${first.key.replace(':', '\\:')}"[^>]*>`))![0];
    expect(box).toContain('checked');
    expect(box).toMatch(/aria-label="Done: 8:42 AM · buy Comfortable Nests \(0 → max\), [^"]*, from your save"/);
    expect(html).toMatch(/<label[^>]*title="from your save"/);
    expect(html).toMatch(/<span class="text-green-700"[^>]*>bought<\/span>/);
    expect(textOf(html)).toContain('Build-up tracker 2 of ');
  });

  it('the player\'s override: "ticked by you" / "unticked by you", with "use save" (44 px) to go back', async () => {
    const f = save({ ...PART, internal_hatchery3: 15, internal_hatchery4: 5 });
    const second = result.lines.filter(l => l.kind === 'research')[1];
    const html = await renderHtml(BuildUpTracker, fromSave(f, [second.key], [first.key]));
    const boxOf = (k: string) => html.match(new RegExp(`<input[^>]*data-testid="buildup-tick-${k.replace(':', '\\:')}"[^>]*>`))![0];
    expect(boxOf(first.key)).not.toContain('checked');
    expect(boxOf(first.key)).toMatch(/, unticked by you"/);
    expect(boxOf(second.key)).toContain('checked');
    expect(boxOf(second.key)).toMatch(/, ticked by you"/);
    const clear = html.match(new RegExp(`<button[^>]*data-testid="buildup-clear-${first.key.replace(':', '\\:')}"[^>]*>`))![0];
    expect(clear).toContain('min-h-[44px] min-w-[44px]');
    expect(clear).toMatch(/aria-label="Use what your save says: 8:42 AM · buy Comfortable Nests/);
    // The status words give way to the override.
    expect(html).not.toMatch(new RegExp(`data-testid="buildup-status-${first.key.replace(':', '\\:')}"`));
  });

  it('"to buy" only on buy lines; a shift or a set swap the save has not done is "to do" (spec-uxpass item 3, 8 Nov 2026)', async () => {
    const html = await renderHtml(BuildUpTracker, fromSave(save(PART)));
    /** Each rendered line of `kind`, its whole <li>. */
    const lis = (kind: string) => html.split('<li').filter(x => x.includes(`data-testid="buildup-line-${kind}"`));
    const shifts = lis('shift');
    const swaps = lis('setSwap');
    expect(shifts.length).toBeGreaterThan(0);
    expect(swaps.length).toBeGreaterThan(0);
    for (const li of [...shifts, ...swaps]) {
      expect(li).not.toContain('to buy');
      expect(li).toMatch(/<span class="sr-only"> · to do<\/span>/);
    }
    // A research line with nothing bought keeps "to buy".
    const research = lis('research').filter(li => !li.includes('bought'));
    expect(research.length).toBeGreaterThan(0);
    expect(research[0]).toMatch(/<span class="sr-only"> · to buy<\/span>/);
    // Done from the save: "bought" on a buy line, "done" on the others (the same rule, read from the template).
    expect(fs.readFileSync(path.join(__dirname, 'BuildUpTracker.vue'), 'utf8')).toContain(`{{ isBuy(l) ? 'bought' : 'done' }}`);
  });

  it('a save older than the plan, or from before its prestige: said, nothing ticked', async () => {
    const older = await renderHtml(BuildUpTracker, fromSave(save({}, { siloCount: 0 })));
    expect(textOf(older)).toContain("This save is older than the plan's start, so nothing is ticked from it.");
    const pre = await renderHtml(BuildUpTracker, props('ready', { saveFit: 'beforePrestige' }));
    expect(textOf(pre)).toContain("This save is from before the plan's prestige, so nothing is ticked from it yet.");
  });
});

describe('BuildUpTracker Phase 2: Re-plan from this save', () => {
  const R = { shown: true, working: false, error: '', behind: 2 * 3600 + 600, offPlan: ['Comfortable Nests 51', 'silo #5', 'hab slot 2', 'vehicle slot 1'], keepsTicks: true };
  it('shown: why (behind, off-plan), the 44 px button, and that matching ticks are kept', async () => {
    const html = await render('ready', { replan: R });
    const t = textOf(html);
    expect(t).toContain('You are 2 h 10 min behind this plan.');
    expect(t).toContain('Your save has bought things this plan buys later, or not at all: Comfortable Nests 51, silo #5, hab slot 2 and 1 more.');
    expect(t).toContain('Re-plan from this save This keeps your ticks that still match.');
    expect(html).toMatch(/<button[^>]*class="min-h-\[44px\][^"]*"[^>]*data-testid="buildup-replan-button"/);
  });
  it('working: the button says so and is off; the old plan stays', async () => {
    const html = await render('ready', { replan: { ...R, working: true } });
    expect(html).toMatch(/<button[^>]*disabled[^>]*data-testid="buildup-replan-button"[^>]*>\s*(?:<!--\[-->)?Re-planning<span class="animated-dots" aria-hidden="true"/);
    expect(textOf(html)).toContain('Working out a new plan from this save. The plan below stays until it is in.');
    expect(textOf(html)).toContain('9:02 AM · buy 14 Hyperloop Trains');
  });
  it('working: the button gives the wait, "(about half a minute)" (DRAFT words, R7 red-team 1 Nov 2026); not when idle', async () => {
    const working = await render('ready', { replan: { ...R, working: true } });
    const button = /<button[^>]*data-testid="buildup-replan-button"[^>]*>([\s\S]*?)<\/button>/.exec(working);
    expect(button![0]).toMatch(/<button[^>]*disabled/);
    expect(textOf(button![1])).toBe('Re-planning... (about half a minute)');
    // The strip's line is as it was.
    expect(textOf(working)).toContain('Working out a new plan from this save. The plan below stays until it is in.');
    const idle = await render('ready', { replan: R });
    expect(textOf(idle)).not.toContain('about half a minute');
    expect(textOf(idle)).not.toContain('Re-planning');
    expect(idle).not.toMatch(/<button[^>]*disabled[^>]*data-testid="buildup-replan-button"/);
  });
  it('failed: the reason, and the plan stays', async () => {
    const t = textOf(await render('ready', { replan: { ...R, error: 'the worker ran out of memory' } }));
    expect(t).toContain('The new plan could not be worked out (the worker ran out of memory). The plan below stays as it was.');
    expect(t).toContain('9:02 AM · buy 14 Hyperloop Trains');
  });
  it('hidden without it', async () => {
    expect(await render('ready')).not.toContain('buildup-replan');
  });
});

describe('the template rules (Phase 2)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'BuildUpTracker.vue'), 'utf8');
  const tpl = src.slice(0, src.lastIndexOf('</template>'));
  it('no text-[Npx], caps, medium/semibold weights or mono; every button at least 44 px', () => {
    expect(tpl).not.toMatch(/text-\[\d+px\]|uppercase|font-medium|font-semibold|font-mono/);
    const buttons = tpl.match(/<button[\s\S]*?<\/button>/g) ?? [];
    // 6: R7 red-team #3 added "Show <goal>" (a route followed for another goal); 7: the open day's cap (5 Nov 2026);
    // 9: List and Compact (spec-trackercompact, 8 Nov 2026); 10: a Compact day's header (jumps to List); 11: "Pick a
    // route to follow" with nothing followed (spec-kenzie, 9 Nov 2026); 13: the silo trick hint's "Open Setup", in List
    // and in Compact (spec-silotrick-ui, 10 Nov 2026).
    expect(buttons.length).toBe(13);
    for (const b of buttons) expect(b).toMatch(/class="[^"]*min-h-\[44px\]/);
  });
  it('meaningful spaces are explicit', () => {
    expect(tpl).toContain(`buy{{ ' ' }}`);
    expect(tpl).toContain(`<span class="sr-only">{{ ' ' }}(bought)</span>`);
  });
});

// ------------------------------------------------------------------ spec-buylabel: the Smart Buy line, cheap sweep marks
describe('BuildUpTracker: the Smart Buy line (DRAFT words)', () => {
  const withRule = (saleCount: number) =>
    buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions: plan.actions, zone: ZONE, hours: HOURS, siloSeconds: plan.siloSeconds, startSilos: 1, startEgg: 'curiosity', now: NOW, saleCount });
  it('behind the plan line\'s "?" since 5 Nov 2026 (UX fluff review 2, item R12); the words are the lib\'s', async () => {
    expect(withRule(3).buyRule).toBe("Buys follow Smart Buy, set to 3 sales (the Manual Planner's 70% Return card with its stepper on 3)");
    expect(fs.readFileSync(path.join(__dirname, 'BuildUpTracker.vue'), 'utf8').replace(/\s+/g, ' ')).toMatch(/\{\{ TICK_TIP_WORDS \}\}<template v-if="shown\.buyRule" >\{\{ ' ' \}\}\{\{ shown\.buyRule \}\}<\/template >/);
    expect(textOf(await render('ready', { result: withRule(3) }))).not.toContain('Buys follow Smart Buy');
  });
  it('1 sale, singular', async () => {
    expect(withRule(1).buyRule).toContain('set to 1 sale (the Manual Planner');
  });
  it("none for a plan that buys nothing ('continue')", async () => {
    const r = buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions: plan.actions, zone: ZONE, hours: HOURS, now: NOW, variantKey: 'continue' });
    expect(await render('ready', { result: r })).not.toContain('buildup-buyrule');
  });
  it('a mixed line (sweep and non-sweep buys) marks the sweep names', async () => {
    const acts = plan.actions.map(a => (a.kind === 'research' && a.id === 'comfy_nests' ? { ...a, cheap: true as const } : a));
    const r = buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions: acts, zone: ZONE, hours: HOURS, now: NOW, startEgg: 'curiosity' });
    expect(textOf(await render('ready', { result: r }))).toContain('buy Comfortable Nests (0 → max) (cheap sweep), Excitable Chickens (0 → max)');
  });

  // R7 (31 Oct 2026): the first check-in all sweep, as on a fresh ascension.
  const firstAt = result.lines.find(l => l.kind === 'research')!.at;
  const sweepActs = plan.actions.map(a => (a.kind === 'research' && a.t <= firstAt ? { ...a, cheap: true as const } : a));
  const sweepResult = buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions: sweepActs, zone: ZONE, hours: HOURS, siloSeconds: plan.siloSeconds, startSilos: 1, startEgg: 'curiosity', now: NOW });
  const ALL_SWEEP =
    '8:42 AM · buy Comfortable Nests (0 → max), Bigger Eggs (0 → 1) (cheap sweep) · offline 5 min';
  // The fixture's other sweep buys here (Excitable Chickens, the two Internal Hatchery Expansions) are held to the 10:00 am sale: they
  // are research with no earnings value and the sale starts within 3 hours (buildUpTracker.holdsweep.spec.ts).

  it('an all-sweep line: one mark at the end, before the offline tail', async () => {
    const t = textOf(await render('ready', { result: sweepResult }));
    expect(t).toContain(ALL_SWEEP);
    expect(sweepResult.lines.find(l => l.kind === 'research')!.key).toBe(result.lines.find(l => l.kind === 'research')!.key);
  });

  it('an all-sweep line partly bought (ticks from the save): bought names struck, the one mark still at the end', async () => {
    const START = plan.start!;
    const f: SaveFarm = { ...farmOfStart(START), researchLevels: { comfy_nests: 50 } };
    const b = boughtFromSave({ lines: sweepResult.lines, save: f, start: START, startEgg: 'curiosity' });
    const auto = new Map(sweepResult.lines.filter(l => l.tickable).map(l => [l.key, b.lines.get(l.key)?.auto ?? null] as const));
    const e = effectiveTicks(auto, new Set(), new Set());
    const html = await renderHtml(
      BuildUpTracker,
      props('ready', { result: sweepResult, ticks: e.ticked, summary: trackerSummary(sweepResult, e.ticked), bought: b.lines, tickSource: e.source, saveFit: b.fit })
    );
    const t = textOf(html).replace(/ ,/g, ',');
    expect(t).toContain(
      '8:42 AM · buy Comfortable Nests (0 → max) (bought), Bigger Eggs (0 → 1) (cheap sweep) · offline 5 min · 1 of 2 bought'
    );
    expect(t.match(/cheap sweep/g)).toHaveLength(1);
    expect(html.match(/class="line-through decoration-slate-400"/g)?.length).toBe(1);
    expect(html).toMatch(/<span class="line-through decoration-slate-400">Comfortable Nests \(0 → max\)<span class="sr-only"> \(bought\)<\/span><\/span>/);
  });
});

describe('BuildUpTracker: the "Due now" batch (6 Dec 2026, placeholder words)', () => {
  it('overdue unticked research check-ins are one block above the days; its folded lines are not drawn again in List', async () => {
    // The prestige line (8:41 AM) is a non-research line and ends a block, so it is ticked first, as a player past it has.
    const prestige = result.lines.find(l => l.tickable)!;
    const ticks = new Set([prestige.key]);
    const html = await render('ready', { ticks, summary: trackerSummary(result, ticks) });
    const t = textOf(html);
    expect(html).toContain('data-testid="buildup-due-now"');
    expect(t).toMatch(/Due now \(\d+ check-ins\): buy each of these once, top to bottom/);
    expect(t).toContain('Missed check-ins are joined here, so each research is bought once up to its highest level.');
    expect(t).toContain('Ticking a line marks every check-in it covers as done.');
    // The block ends at the first due non-research line (the shift to Kindness at 9:01 AM): the list below still has it.
    expect(t).toContain('shift to Kindness');
  });
  it('one box ticks every line it folds (the component emits one tick per folded key)', () => {
    const src = fs.readFileSync(path.join(__dirname, 'BuildUpTracker.vue'), 'utf8');
    expect(src).toMatch(/for \(const l of dueBlock\.value\?\.lines \?\? \[\]\) emit\('tick', l\.key, on\)/);
  });
  it('nothing overdue: no block', async () => {
    const html = await renderHtml(BuildUpTracker, { ...props('ready'), now: mt(10, 30, 8, 0) });
    expect(html).not.toContain('data-testid="buildup-due-now"');
  });
});

describe('BuildUpTracker: the note on a date that rests on a tight sale buy (6 Dec 2026, placeholder words)', () => {
  const NOTE = 'This date needs the sale buys above. If you miss them, it moves later.';
  it('shown while a tight line (a check-in in the sale\'s last 30 minutes) is not ticked', async () => {
    const t = textOf(await render('ready'));
    expect(result.lines.some(l => l.tight?.length)).toBe(true);
    expect(t).toContain(NOTE);
  });
  it('gone once every tight line is ticked', async () => {
    const ticks = new Set(result.lines.filter(l => l.tight?.length).map(l => l.key));
    const t = textOf(await render('ready', { ticks, summary: trackerSummary(result, ticks) }));
    expect(t).not.toContain(NOTE);
  });
});

