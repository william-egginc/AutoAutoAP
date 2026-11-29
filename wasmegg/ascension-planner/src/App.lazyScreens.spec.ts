/**
 * 29 Nov 2026 review (entry chunk, step 1): My Runs and the Science screens were imported eagerly, while Fastest,
 * By a date, the Auto Planner, the Leaderboard and Explorer load on first use. MyRunsView also pulls LeaderboardPanel in
 * eagerly, so App.vue's own lazy LeaderboardPanel saved nothing. They now load on first use too, through
 * safeAsyncComponent (retry, and a reload offer after a deploy), like the others.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync(new URL('./App.vue', import.meta.url), 'utf8');
const script = app.slice(app.indexOf('<script setup'));

const LAZY: [string, string][] = [
  ['MyRunsView', '@/components/MyRunsView.vue'],
  ['SweepRunner', '@/components/science/SweepRunner.vue'],
  ['HowItWorks', '@/components/science/HowItWorks.vue'],
  ['StartTimeCard', '@/components/auto/StartTimeCard.vue'],
];

describe('My Runs and Science screens load on first use', () => {
  it.each(LAZY)('%s is a safeAsyncComponent, never a static import', (name, file) => {
    expect(script).not.toMatch(new RegExp(`^import ${name} from`, 'm'));
    expect(script).toContain(`const ${name} = safeAsyncComponent(() => import('${file}'));`);
  });
});
