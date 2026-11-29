/**
 * Review, 29 Nov 2026: on a laptop (768 to about 1535 px wide) the Manual planner's floating stats panel started open
 * and sat over Available Actions (the Initial State "Apply" button, the delivery-set switch, the Rockets fuel figures).
 * It now starts folded below 1536 px, and a player's own open/closed choice is kept across reloads. Phones (below md)
 * start folded as before, whatever was chosen on a wider screen; the phone bubble's place is untouched.
 */
import '../../scripts/node-shims';

import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getActivePinia } from 'pinia';
import { syntheticInputs } from '@/test/syntheticSave';
import { renderHtml } from '@/test/renderComponent';
import { tippyStub } from '@/test/teWait';
import FloatingStats from 'ui/components/planners/FloatingStats.vue';
import { PLANNER_PROFILE_KEY } from 'ui/composables/planners/plannerProfile';
import {
  FLOATING_STATS_OPEN_FROM,
  floatingStatsKey,
  floatingStatsStartsCollapsed,
} from 'ui/composables/planners/floatingStatsOpen';
import { PROFILE } from '@/lib/profile';
import type { App } from 'vue';

const profilePlugin = { install: (app: App) => app.provide(PLANNER_PROFILE_KEY, PROFILE) };
const src = fs.readFileSync(path.resolve(__dirname, '../../../../ui/components/planners/FloatingStats.vue'), 'utf8');
const g = globalThis as unknown as { innerWidth?: number };

describe('where the panel starts', () => {
  it('phone: folded, even if it was left open on a wider screen', () => {
    expect(floatingStatsStartsCollapsed(390, null)).toBe(true);
    expect(floatingStatsStartsCollapsed(767, 'open')).toBe(true);
  });
  it('laptop widths: folded unless the player opened it', () => {
    expect(FLOATING_STATS_OPEN_FROM).toBe(1536);
    for (const w of [768, 1024, 1280, 1440, 1535]) expect(floatingStatsStartsCollapsed(w, null)).toBe(true);
    expect(floatingStatsStartsCollapsed(1280, 'open')).toBe(false);
  });
  it('wide screens: open unless the player folded it', () => {
    expect(floatingStatsStartsCollapsed(1536, null)).toBe(false);
    expect(floatingStatsStartsCollapsed(1920, 'closed')).toBe(true);
  });
  it('no known width (server render, specs): open, as before', () => {
    expect(floatingStatsStartsCollapsed(undefined, null)).toBe(false);
  });
  it('the key starts with the planner’s storage prefix, so the planners don’t share it', () => {
    expect(floatingStatsKey('ascension')).toBe('ascension_floating_stats_open');
  });
});

describe('FloatingStats uses it', () => {
  afterEach(() => {
    delete g.innerWidth;
    try {
      localStorage.removeItem(floatingStatsKey(PROFILE.storagePrefix));
    } catch {
      /* no storage */
    }
  });
  /** The panel's own class list (the first element drawn). */
  async function panelClass(): Promise<string[]> {
    await syntheticInputs();
    const html = await renderHtml(FloatingStats, {}, {}, [getActivePinia()!, tippyStub, profilePlugin]);
    return (html.match(/<div class="([^"]*)"/)?.[1] ?? '').split(/\s+/);
  }
  it('starts folded at 1280 px, open after the player opened it there', async () => {
    g.innerWidth = 1280;
    const folded = await panelClass();
    expect(folded).toContain('fixed');
    expect(folded).toContain('w-12');
    localStorage.setItem(floatingStatsKey(PROFILE.storagePrefix), 'open');
    expect(await panelClass()).not.toContain('w-12');
  });
  it('the toggle saves the choice', () => {
    expect(src).toMatch(/@click="toggleCollapsed"/);
    expect(src).toMatch(/function toggleCollapsed[\s\S]{0,200}saveFloatingStatsChoice\(/);
  });
  it('the phone place is unchanged', () => {
    expect(src).toContain('bottom-28 md:bottom-auto md:top-20');
  });
});
