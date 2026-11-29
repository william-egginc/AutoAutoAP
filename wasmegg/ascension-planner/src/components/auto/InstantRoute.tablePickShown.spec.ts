/**
 * The which-table ping counts answers shown (lib/tablePick.ts header), 29 Nov 2026 review:
 *  - a 'no instant answer yet' result (TE under the table's first row) sends nothing: it was counted as a maxed answer;
 *  - a saved answer put back (restoreSnapshot) is counted with the fields it was saved with; an older one without them
 *    sends nothing, and the stale or cloud path (applySnapshot(s, true)) never sends.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { savedTablePick } from '@/lib/tablePick';

const src = fs.readFileSync(path.join(__dirname, 'InstantRoute.vue'), 'utf8');
const fn = (head: string) => {
  const at = src.indexOf(head);
  const next = src.slice(at + head.length).search(/\n(async )?function |\nconst [a-zA-Z]+ = (computed|ref)/);
  return src.slice(at, next < 0 ? undefined : at + head.length + next);
};

describe('the fresh answer’s ping', () => {
  const run = fn('async function run(');
  it('goes out only once the TE is inside the table (after the no-instant-answer-yet return)', () => {
    const below = run.indexOf('if (te < h.from) {');
    const ping = run.indexOf('sendTablePick(');
    expect(below).toBeGreaterThan(0);
    expect(ping).toBeGreaterThan(below);
    expect(run.slice(below, ping)).toContain('return;');
  });
  it('what it said is kept with the answer (answerPick, saved in the snapshot)', () => {
    expect(run.slice(run.indexOf('if (te < h.from) {'))).toMatch(/answerPick = \{/);
    expect(fn('function currentSnapshot(')).toContain('tablePick: answerPick');
  });
});

describe('a saved answer put back', () => {
  it('restoreSnapshot pings with the saved fields, only once the saved answer fits (after its return false)', () => {
    const r = fn('function restoreSnapshot(');
    expect(r).toContain('savedTablePick(s.tablePick)');
    expect(r.indexOf('sendTablePick(')).toBeGreaterThan(r.indexOf('return false;'));
    expect(r.indexOf('sendTablePick(')).toBeLessThan(r.indexOf('return true;'));
  });
  it('never on the stale or cloud path, nor while waiting', () => {
    expect(fn('function showStale(')).not.toContain('sendTablePick(');
    expect(fn('function applySnapshot(')).not.toContain('sendTablePick(');
  });
  it('applySnapshot takes the saved fields only for an answer put back, not a stale one', () => {
    expect(fn('function applySnapshot(')).toMatch(/if \(!stale\) \{[^}]*answerPick = savedTablePick\(s\.tablePick\);/);
  });
});

describe('savedTablePick', () => {
  it('reads back what was kept', () => {
    expect(savedTablePick({ kind: 'delivery', answered: 'T4L-T4E-T4L', delivery: 'T4L-T4E-T4L', noTable: false })).toEqual({
      kind: 'delivery',
      answered: 'T4L-T4E-T4L',
      delivery: 'T4L-T4E-T4L',
      noTable: false,
    });
    expect(savedTablePick({ kind: 'maxed', answered: '', delivery: '' })).toEqual({ kind: 'maxed', answered: '', delivery: '' });
  });
  it('nothing for an older snapshot or a bad value', () => {
    for (const v of [undefined, null, 'gear', {}, { kind: 'big' }, { kind: 'gear', answered: 3 }, { kind: 'gear', delivery: {} }, { kind: 'gear', noTable: 'yes' }])
      expect(savedTablePick(v), JSON.stringify(v)).toBeNull();
  });
});
