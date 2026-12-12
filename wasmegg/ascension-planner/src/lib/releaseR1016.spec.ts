/** R10.16 release-note entry: Jordan's short version (11 Dec 2026), the exact app string, and no forced reload. */
import { describe, expect, it } from 'vitest';
import release from '../../release';

const entry = release.history.find(h => h.note.includes('Working out your shifts'));

describe('release.ts R10.16 entry', () => {
  it('is the newest entry and small (no level)', () => {
    expect(entry).toBeDefined();
    expect(release.history[0]).toBe(entry);
    expect(release.note).toBe(entry!.note);
    expect(entry!.level).toBeUndefined();
  });
  it('quotes the app string exactly, with a capital W', () => {
    expect(entry!.note).toContain('“Working out your shifts”');
    expect(entry!.note).not.toContain('working out your shifts');
  });
  it('says what was fixed and that it happens once', () => {
    expect(entry!.note).toMatch(/newer save/);
    expect(entry!.note).toMatch(/switching accounts/);
    expect(entry!.note).toMatch(/half-loaded farm/);
    expect(entry!.note).toMatch(/once/i);
  });
  it('fits the 200-character cut and uses no banned words', () => {
    expect(entry!.note.length).toBeLessThanOrEqual(200);
    expect(entry!.note).not.toMatch(/this device|this computer/i);
  });
  it('does not ask open tabs to reload', () => {
    expect(release.reloadIfBuiltBefore).toBe('2026-11-19T02:12:18.000Z');
  });
});
