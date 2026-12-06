/**
 * Who sends what waits when the page is left (6 Dec 2026, QA finding d): the three debounced writers register with
 * lib/pageLeave.ts. Source pins; the behavior is in prefs.cloud.spec.ts, useOverrideSync.spec.ts and useTrackerSync.spec.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => fs.readFileSync(path.resolve(__dirname, f), 'utf8');

describe('page leave wiring', () => {
  it('the tracker sync flushes with keepalive on pagehide AND when hidden (it listened to pagehide only)', () => {
    const s = read('../composables/useTrackerSync.ts');
    expect(s).toMatch(/onPageLeave\(\(\) => void flushTrackerSync\(\{ keepalive: true \}\)\)/);
    expect(s).not.toMatch(/addEventListener\('pagehide'/);
  });
  it('the typed starting TE (override sync) flushes with keepalive when the page is left', () => {
    const s = read('../composables/useOverrideSync.ts');
    expect(s).toMatch(/onPageLeave\(\(\) => void flushOverrideSync\(\{ keepalive: true \}\)\)/);
  });
  it('the prefs store flushes both kinds with keepalive when the page is left', () => {
    const s = read('../stores/prefs.ts');
    expect(s).toMatch(/onPageLeave\(/);
    expect(s).toMatch(/flush\(kind, true\)/);
  });
});
