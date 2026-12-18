/** R11 release-note entry: Words' short version (notes/release-note-next-2026-12-13.md), big, the exact option name, and no forced reload. */
import { describe, expect, it } from 'vitest';
import release from '../../release';
import { HUMILITY_MODE_OPTIONS } from './sendShipsWords';

const entry = release.history.find(h => h.note.includes('one check-in'));

describe('release.ts R11 entry', () => {
  it('is the newest entry and big', () => {
    expect(entry).toBeDefined();
    expect(release.history[0]).toBe(entry);
    expect(release.note).toBe(entry!.note);
    expect(entry!.level).toBe('big');
  });
  it('is the short note, word for word', () => {
    expect(entry!.note).toBe(
      'Research buys close together are now one check-in, so there are fewer, with “Next check-in” under Now. New Humility option “Wait for ships, then shift”. Kept answers are worked out again once.'
    );
  });
  it('names the Humility option exactly as the app shows it, in curly quotes', () => {
    expect(entry!.note).toContain(`“${HUMILITY_MODE_OPTIONS.wait}”`);
    expect(entry!.note).toContain('“Wait for ships, then shift”');
    expect(entry!.note).not.toMatch(/["']/);
  });
  it('fits the 200-character cut and uses no banned words', () => {
    expect(entry!.note.length).toBeLessThanOrEqual(200);
    expect(entry!.note).not.toMatch(/this device|this computer/i);
  });
  it('does not ask open tabs to reload', () => {
    expect(release.reloadIfBuiltBefore).toBe('2026-11-19T02:12:18.000Z');
  });
});
