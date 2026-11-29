/**
 * The auto-save of the plan draft (triggerAutoSave) runs saveActiveDraft() from a timeout with nothing awaiting it.
 * A failed write (quota, the 30 s bound) must be a console warning, not an unhandled rejection that lands in the
 * page's error log (Joo manual-drafts note, 29 Nov 2026: "our follow-up that can land now").
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync(new URL('./App.vue', import.meta.url), 'utf8');
const body = app.slice(app.indexOf('function triggerAutoSave()'), app.indexOf('actionsStore.$subscribe(triggerAutoSave);'));

describe('the auto-save of the plan draft', () => {
  it('catches a failed save as a warning', () => {
    expect(body).toContain("void saveActiveDraft().catch(e => console.warn('Draft not saved:', e));");
  });
  it('has no other bare saveActiveDraft() call in App.vue', () => {
    const calls = app.match(/saveActiveDraft\(\)/g) ?? [];
    expect(calls.length).toBe(1);
  });
});
