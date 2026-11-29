/**
 * R10.4 (29 Nov 2026, UX review): on a phone the instant answer's loading line also shows near the top, beside the
 * open sharing box, with a "Jump to answer" button. Never moves or folds the sharing box (layoutContract.consent).
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import InstantWaitLine from './InstantWaitLine.vue';
import { instantWait, JUMP_TO_ANSWER } from '@/lib/instantWait';
import { renderHtml, textOf } from '@/test/renderComponent';

const read = (f: string) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');

afterEach(() => {
  instantWait.text = '';
});

describe('the wait line near the top', () => {
  it('says nothing when nothing is loading', async () => {
    expect(await renderHtml(InstantWaitLine)).not.toContain('instant-wait-line');
  });
  it('while loading: the answer line\'s words, and Jump to answer; phones only', async () => {
    instantWait.text = 'Working out every route';
    const html = await renderHtml(InstantWaitLine);
    expect(textOf(html)).toContain('Working out every route');
    expect(textOf(html)).toContain('Jump to answer');
    expect(JUMP_TO_ANSWER).toBe('Jump to answer');
    expect(html).toMatch(/class="sm:hidden/);
    expect(textOf(html)).not.toMatch(/this device|this computer|press/i);
  });
  it('App.vue draws it once, after the sharing box; the box stays where it was; InstantRoute feeds it', () => {
    const app = read('App.vue');
    expect(app).toContain('<StudyBox v-if="playerId && chainSearchStore.submitUrl" class="mt-3" />\n      <InstantWaitLine />');
    expect(app.match(/<InstantWaitLine\b/g)).toHaveLength(1);
    expect(read('components/auto/InstantRoute.vue')).toContain("instantWait.text = status.value === 'loading' && !deadlineStale.value ? loadingText.value : ''");
  });
});
