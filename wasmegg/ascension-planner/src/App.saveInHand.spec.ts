/**
 * 29 Nov 2026 review: loading an ID fetched the save (submitPlayerId -> requestSave), then initAutoOnce ->
 * prepareAutoPlanner -> initPlanFuture(id) fetched the same save again, one after the other (about 1.4 MB and
 * 3-11 s on a phone). Now submitPlayerId marks the save it just fetched, and prepareAutoPlanner sets the planner up
 * from it ('fresh'), keeping its after-load steps. A plain tab click, My Runs and the page's own mount still fetch.
 */
import { readFileSync } from 'node:fs';
import type { ei } from 'lib';
import { describe, expect, it } from 'vitest';
import { saveInHandFor } from '@/lib/saveInHand';

const app = readFileSync(new URL('./App.vue', import.meta.url), 'utf8');
function fn(head: string): string {
  const start = app.indexOf(head);
  expect(start, head).toBeGreaterThan(0);
  return app.slice(start, app.indexOf('\n}\n', start));
}

const ID = 'EI9876543210987654';
const save = (eiUserId: string) => ({ eiUserId }) as ei.IBackup;

describe('saveInHandFor', () => {
  it('gives the save only when it was marked for this account and is this account’s', () => {
    expect(saveInHandFor(ID, ID, save(ID))).toEqual(save(ID));
    expect(saveInHandFor('', ID, save(ID))).toBeUndefined();
    expect(saveInHandFor('EI0000000000000000', ID, save(ID))).toBeUndefined();
    expect(saveInHandFor(ID, ID, save('EI0000000000000000'))).toBeUndefined();
    expect(saveInHandFor(ID, ID, null)).toBeUndefined();
    expect(saveInHandFor(ID, '', save(ID))).toBeUndefined();
  });
});

describe('an ID load sets the Auto Planner up from the save it just fetched', () => {
  it('submitPlayerId marks the save right before initAutoOnce', () => {
    const body = fn('async function submitPlayerId(');
    const call = body.indexOf('await initAutoOnce();');
    expect(body.lastIndexOf('saveFetchedFor = id;', call)).toBeGreaterThan(body.indexOf('if (newPlayerLanding) {'));
  });

  it('initAutoOnce takes the mark (once) and clears it however it ends', () => {
    const body = fn('async function initAutoOnce(');
    expect(body.indexOf("saveFetchedFor = '';")).toBeLessThan(body.indexOf('if (plannerTab.value'));
    expect(body).toMatch(/try \{\s*await handleAutoPlannerTabClick\(\);\s*\} finally \{\s*setUpFromFetchedFor = '';/);
  });

  it('prepareAutoPlanner uses the marked save, else fetches, with the same after-load steps', () => {
    const body = fn('async function prepareAutoPlanner(): Promise<string> {');
    expect(body).toContain('saveInHandFor(setUpFromFetchedFor, playerId.value, initialStateStore.rawBackup)');
    expect(body).toMatch(/if \(inHand\) await initPlanFuture\(playerId\.value, inHand, 'fresh', \{ stillCurrent \}\);\s*else await initPlanFuture\(playerId\.value, undefined, undefined, \{ stillCurrent \}\);/);
    // Under a running search, or while loading, nothing is set up from it either.
    expect(body.indexOf('searchActive.value')).toBeLessThan(body.indexOf('saveInHandFor('));
  });

  it('the page mount still fetches: only submitPlayerId marks', () => {
    expect(app.match(/saveFetchedFor = id;/g)).toHaveLength(1);
  });
});
