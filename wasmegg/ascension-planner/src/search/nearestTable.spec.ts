/**
 * THE NEAREST TABLE (R10, Jordan 25 Nov 2026): with no own or exact gear table, the instant answer reads the listed
 * table whose gear is closest to the player's, the one the form G moves least (|ln geo|, geo = sqrt(lambda sigma) as
 * shipped), among those covering their TE; above its last TE the nearest covering the next TE, and so on to the maxed
 * one. The fixtures are the measured shifts (aaap-tools/notes/nearest-table-formg-2026-11-25.md, passes 1-3); the
 * winner each picks was the table nearest exact there, or within about a point of it.
 */
import { describe, expect, it } from 'vitest';
import {
  NEAREST_TIE,
  formGHeaderOf,
  nearestCandidates,
  nearestChain,
  nearestScore,
  pickNearest,
  type NearestTable,
} from './nearestTable';
import type { TableEntry } from './tableBracket';
import { formGBelowReach, type TableHeader } from './precomputedTable';

const t = (file: string, from: number, to: number, geo: number, exact = false): NearestTable => ({
  file,
  from,
  to,
  shift: { geo, g: 0, cap: 1, k: geo },
  exact,
});
const maxed = (geo: number | null): NearestTable => ({
  file: 'table-v2.bin',
  from: 55,
  to: 489,
  shift: geo === null ? null : { geo, g: 6.2, cap: 1, k: geo },
  exact: false,
  maxed: true,
});
const files = (c: NearestTable[]) => c.map(x => x.file);

describe('nearestScore: how far the form G moves a table, |ln geo|', () => {
  it('0 at the table’s own gear, the same either side', () => {
    expect(nearestScore(t('a', 75, 339, 1))).toBe(0);
    expect(nearestScore(t('a', 75, 339, 0.9))).toBeCloseTo(nearestScore(t('a', 75, 339, 1 / 0.9)), 12);
  });
  it('a table the form G can’t move (no shift) scores 0: it is read as it is', () => {
    expect(nearestScore(maxed(null))).toBe(0);
  });
});

describe('pickNearest: the measured saves (passes 1-3)', () => {
  // board-t3r-t4r-t2e's own gear: its own delivery table D (key T3R-T4R-T2E, built with the compass its gear leaves off)
  // moves by sqrt(lambda sigma) 0.904, +9%; the no-compass 4f2e425d table N by 0.968, +3%; maxed +10%.
  const D = (geo: number, exact = false) => t('gear-45d7229a.v2.bin', 75, 149, geo, exact);
  const N = (geo: number) => t('gear-4f2e425d.v2.bin', 75, 339, geo);
  it('own gear: N, not its own set’s table D (which the form G moves further)', () => {
    expect(pickNearest([D(0.904, true), N(0.968), maxed(0.666)], 110)?.file).toBe('gear-4f2e425d.v2.bin');
  });
  it('T3 stones only (x-w1): N', () => {
    expect(pickNearest([D(0.836), N(0.9), maxed(0.619)], 110)?.file).toBe('gear-4f2e425d.v2.bin');
  });
  it('more T4 stones (x-s2): N', () => {
    expect(pickNearest([D(0.926), N(0.996), maxed(0.685)], 110)?.file).toBe('gear-4f2e425d.v2.bin');
  });
  it('a set with its own table, as good as it (09f8b316): that table', () => {
    expect(pickNearest([t('gear-4f2e425d.v2.bin', 75, 339, 1, true), maxed(0.691)], 250)?.file).toBe(
      'gear-4f2e425d.v2.bin'
    );
  });
  it('all legendary (n-alllegend): the maxed one', () => {
    expect(pickNearest([t('gear-17afaedb.v2.bin', 75, 339, 1.049), N(1.433), maxed(0.99)], 110)?.maxed).toBe(true);
  });
  it('T4E-T4E-T2E, no table of its own (n-mid): the nearest, 3E-E-E', () => {
    const c = [t('gear-f267581d.v2.bin', 75, 339, 1.026), t('gear-79a6d720.v2.bin', 75, 339, 1.066), maxed(0.851)];
    expect(pickNearest(c, 110)?.file).toBe('gear-f267581d.v2.bin');
  });
});

describe('pickNearest: TE ranges', () => {
  it('only a table covering the TE (from <= TE <= to)', () => {
    const c = [t('low', 75, 149, 1), t('high', 150, 339, 1), maxed(0.7)];
    expect(pickNearest(c, 149)?.file).toBe('low');
    expect(pickNearest(c, 150)?.file).toBe('high');
    expect(pickNearest(c, 74)?.maxed).toBe(true);
    expect(pickNearest(c, 340)?.maxed).toBe(true);
  });
  it('none when nothing covers it', () => {
    expect(pickNearest([t('a', 75, 149, 1)], 200)).toBeNull();
  });
});

describe('pickNearest: the form G reads row TE - g, so a table covers a TE when from <= TE - g (Jordan, 5 Dec 2026)', () => {
  // A player at TE 80 with g 37 gets rows about TE 43: a delivery table starting at 75 is below its reach there.
  const tg = (file: string, from: number, to: number, geo: number, g: number): NearestTable => ({
    file,
    from,
    to,
    shift: { geo, g, cap: 1, k: geo },
    exact: false,
  });
  it('TE 80, g 37: a table starting at 75 is below reach, so the maxed one (from 55 is the last resort) answers', () => {
    const c = [tg('low', 75, 339, 1, 37), maxed(0.7)];
    expect(pickNearest(c, 80)?.maxed).toBe(true);
  });
  it('and the answer is none when only that table is left (the chain then reads the maxed one)', () => {
    expect(pickNearest([tg('low', 75, 339, 1, 37)], 80)).toBeNull();
  });
  it('a table whose from is at or under TE - g still covers it', () => {
    expect(pickNearest([tg('a', 43, 339, 1, 37), maxed(0.7)], 80)?.file).toBe('a');
    expect(pickNearest([tg('a', 44, 339, 1, 37), maxed(0.7)], 80)?.maxed).toBe(true);
  });
  it('each table by its own g: the nearer one by score loses when its g puts the row below its start', () => {
    const c = [tg('near', 75, 339, 0.99, 37), tg('far', 40, 339, 0.9, 5), maxed(0.7)];
    expect(pickNearest(c, 80)?.file).toBe('far');
  });
  it('g 0 or unknown reads the TE itself, as before', () => {
    expect(pickNearest([t('a', 75, 339, 1), maxed(0.7)], 75)?.file).toBe('a');
    expect(pickNearest([{ ...t('a', 75, 339, 1), shift: null }, maxed(0.7)], 75)?.file).toBe('a');
  });
  it('a negative g (FORM G UPWARD) counts as 0: the table still has to start at or under the TE (startsAbove refuses it otherwise)', () => {
    expect(pickNearest([tg('a', 90, 339, 1, -10), maxed(0.7)], 80)?.maxed).toBe(true);
    expect(pickNearest([tg('a', 80, 339, 1, -10), maxed(0.7)], 80)?.file).toBe('a');
  });
  it('the maxed table is never refused by it (the last resort; formGBelowReach says it is optimistic)', () => {
    expect(pickNearest([maxed(0.7)], 56)?.maxed).toBe(true);
  });
  it('the chain at TE 80, g 37: the maxed one alone, not a table below reach', () => {
    expect(files(nearestChain([tg('low', 75, 149, 1, 37)], maxed(0.7), 80))).toEqual(['table-v2.bin']);
  });
  it('the chain moves on past a table’s last TE with the same rule', () => {
    const c = [tg('low', 40, 99, 1, 37), tg('next', 75, 339, 1, 20)];
    expect(files(nearestChain(c, maxed(0.7), 80))).toEqual(['low', 'next', 'table-v2.bin']);
  });
});

describe('pickNearest: the header’s cteBonus is rounded to 2 decimals, so the same set reads g +0.002 to +0.005 (review 6 Dec 2026, finding 2)', () => {
  const tg = (file: string, from: number, to: number, geo: number, g: number): NearestTable => ({
    file,
    from,
    to,
    shift: { geo, g, cap: 1, k: geo },
    exact: false,
  });
  it('g 0.002 at TE == from still covers (a table reads its own gear at its first TE)', () => {
    expect(pickNearest([tg('a', 75, 339, 1, 0.002), maxed(0.7)], 75)?.file).toBe('a');
    expect(pickNearest([tg('a', 75, 339, 1, 0.005), maxed(0.7)], 75)?.file).toBe('a');
  });
  it('Iron’s table covers TE 60 at g 0.003', () => {
    expect(pickNearest([tg('iron', 60, 103, 0.95, 0.003), maxed(0.7)], 60)?.file).toBe('iron');
  });
  it('a 75-149 table, then a 150-339 table at 150 with g 0.002: the chain joins it', () => {
    const c = [tg('low', 75, 149, 1, 0.002), tg('high', 150, 339, 1, 0.002)];
    expect(files(nearestChain(c, maxed(0.7), 100))).toEqual(['low', 'high', 'table-v2.bin']);
  });
  it('the tolerance is 0.05 (nearMaxedGear’s): g 0.05 covers at TE == from, 0.06 does not', () => {
    expect(pickNearest([tg('a', 75, 339, 1, 0.05), maxed(0.7)], 75)?.file).toBe('a');
    expect(pickNearest([tg('a', 75, 339, 1, 0.06), maxed(0.7)], 75)?.maxed).toBe(true);
  });
  it('a real shortfall is still refused: g 1 at TE == from', () => {
    expect(pickNearest([tg('a', 75, 339, 1, 1), maxed(0.7)], 75)?.maxed).toBe(true);
  });
});

describe('formGBelowReach: false at row >= the table’s first row', () => {
  const h = (from: number, g: number) => ({ from, gearShift: { g } }) as Pick<TableHeader, 'from' | 'gearShift'>;
  it('TE 80, g 37 on a table from 75 is below reach (row 43)', () => {
    expect(formGBelowReach(h(75, 37), 80)).toBe(true);
  });
  it('row exactly at from, and above, is not', () => {
    expect(formGBelowReach(h(75, 5), 80)).toBe(false);
    expect(formGBelowReach(h(75, 4), 80)).toBe(false);
    expect(formGBelowReach(h(43, 37), 80)).toBe(false);
  });
  it('g 0.002 (the rounded cteBonus) at row == from is not below reach, 0.06 is (review 6 Dec 2026, finding 2)', () => {
    expect(formGBelowReach(h(75, 0.002), 75)).toBe(false);
    expect(formGBelowReach(h(75, 0.05), 75)).toBe(false);
    expect(formGBelowReach(h(75, 0.06), 75)).toBe(true);
    expect(formGBelowReach(h(75, 0.06), 76)).toBe(false);
  });
  it('g 0 or negative is never below reach', () => {
    expect(formGBelowReach(h(75, 0), 75)).toBe(false);
    expect(formGBelowReach(h(75, -10), 80)).toBe(false);
  });
});

describe('nearestCandidates: Tables’ earnings entry for Iron (5 Dec 2026), the exact shape', () => {
  // File = the canonical gear name, alias = the served earnings name (tableGear.ts earningsTableFile), from 60 to 103,
  // bonus 80.41, formGHeader; `earnings` the earnings key it is built on. Its delivery stamp is a guess (weak board set).
  const IRON: TableEntry = {
    file: 'gear-d0ffb081aaaaaaaaaaaaaaaa.bin',
    aliases: ['gear-9e5c6ec8ba0af35c26affbb6.v2.bin'],
    bonus: 80.41,
    k: 0.9,
    from: 60,
    to: 103,
    version: 2,
    simVersion: 'sim',
    earnings: 'T4C-T4E-T4C-T3R',
    formGHeader: { cteBonus: 80.41, k3: { research: { a: 1 }, delivery: [], peak: 1e12 }, epicResearch: {}, colleggtibleEffects: {} },
  } as TableEntry;
  const DEL: TableEntry = { ...IRON, file: 'gear-del.v2.bin', aliases: undefined, earnings: undefined, from: 75, to: 339, bonus: 128.7, formGHeader: { ...IRON.formGHeader, cteBonus: 128.7 } } as TableEntry;
  const base = {
    maxedFile: 'table-v2.bin',
    playerFiles: new Set<string>(),
    simOk: () => true,
    // Strong earnings against Iron's guessed weak delivery set: it would score far from this player (geo 0.5).
    shiftOf: (h: TableHeader) => ({ g: 0, geo: h.k3!.peak! === 1e12 && h.cteBonus === 80.41 ? 0.5 : 1, cap: 1, k: 1, kFull: 1, geoEr: 1, lambda: 1, sigma: 1, parts: { artifacts: 0, colleggtibles: 0, lab: 0 } }),
  };
  it('the player with that earnings key (by the file name Iron’s page derives): a candidate marked earnings', () => {
    const c = nearestCandidates([IRON, DEL], { ...base, earningsFiles: new Set(['gear-9e5c6ec8ba0af35c26affbb6.v2.bin']), earningsKey: 'T4C-T4E-T4C-T3R' });
    expect(c.map(x => [x.file, x.from, x.to, !!x.earnings])).toEqual([['gear-d0ffb081aaaaaaaaaaaaaaaa.bin', 60, 103, true], ['gear-del.v2.bin', 75, 339, false]]);
  });
  it('by the key alone (the field), or by the alias alone, too', () => {
    expect(nearestCandidates([IRON], { ...base, earningsKey: 'T4C-T4E-T4C-T3R' }).map(x => !!x.earnings)).toEqual([true]);
    expect(nearestCandidates([IRON], { ...base, earningsFiles: new Set(['gear-9e5c6ec8ba0af35c26affbb6.v2.bin']) }).map(x => !!x.earnings)).toEqual([true]);
  });
  it('another earnings key, or none: never a candidate, so never scored by delivery', () => {
    expect(nearestCandidates([IRON, DEL], { ...base, earningsKey: 'T4L-T4L-T4L-T4L' }).map(x => x.file)).toEqual(['gear-del.v2.bin']);
    expect(nearestCandidates([IRON, DEL], base).map(x => x.file)).toEqual(['gear-del.v2.bin']);
    expect(nearestCandidates([IRON, DEL], { ...base, earningsKey: null, earningsFiles: new Set() }).map(x => x.file)).toEqual(['gear-del.v2.bin']);
  });
  it('then at TE 90 the pick is Iron’s table for him and the delivery table for anyone else', () => {
    const mine = nearestCandidates([IRON, DEL], { ...base, earningsKey: 'T4C-T4E-T4C-T3R' });
    expect(pickNearest([...mine, maxed(0.7)], 90)?.file).toBe('gear-d0ffb081aaaaaaaaaaaaaaaa.bin');
    const other = nearestCandidates([IRON, DEL], { ...base, earningsKey: 'T4L-T4L-T4L-T4L' });
    expect(pickNearest([...other, maxed(0.7)], 90)?.file).toBe('gear-del.v2.bin');
  });
});

describe('pickNearest: a table built on the player’s own earnings set (Iron, 5 Dec 2026)', () => {
  const earn = (file: string, from: number, to: number, geo: number, g = 0): NearestTable => ({
    file,
    from,
    to,
    shift: { geo, g, cap: 1, k: geo },
    exact: false,
    earnings: true,
  });
  it('wins over a delivery table the form G moves less (its delivery set is a guess, the form G moves delivery)', () => {
    const c = [t('n', 75, 339, 0.99), earn('iron', 60, 103, 0.7), maxed(0.7)];
    expect(pickNearest(c, 90)?.file).toBe('iron');
  });
  it('only while it covers the TE at TE - g: below its reach the others answer', () => {
    const c = [t('n', 40, 339, 0.99), earn('iron', 60, 103, 0.7, 48), maxed(0.7)];
    expect(pickNearest(c, 74)?.file).toBe('n');
  });
  it('past its last TE the others answer again; the chain walks on', () => {
    const c = [t('n', 60, 339, 0.99), earn('iron', 60, 103, 0.7), maxed(0.7)];
    expect(files(nearestChain(c, maxed(0.7), 90))).toEqual(['iron', 'n', 'table-v2.bin']);
  });
  it('two earnings tables: the nearer by score', () => {
    expect(pickNearest([earn('a', 60, 103, 0.7), earn('b', 60, 103, 0.9), maxed(0.7)], 90)?.file).toBe('b');
  });
});

describe(`pickNearest: ties (scores within ${NEAREST_TIE})`, () => {
  it('the player’s own set’s table first', () => {
    expect(pickNearest([t('a', 75, 339, 0.999), t('b', 75, 149, 1.002, true)], 100)?.file).toBe('b');
  });
  it('then the one reaching higher (fewer joins)', () => {
    expect(pickNearest([t('a', 75, 149, 1), t('b', 75, 339, 1.003)], 100)?.file).toBe('b');
  });
  it('then the file name, so every page picks the same', () => {
    expect(pickNearest([t('b', 75, 339, 1), t('a', 75, 339, 1.001)], 100)?.file).toBe('a');
  });
  it('a lower score past the tie wins over an exact key', () => {
    expect(pickNearest([t('a', 75, 339, 1), t('b', 75, 339, 1.02, true)], 100)?.file).toBe('a');
  });
});

describe('nearestChain: the nearest at the TE, then the nearest covering the next TE past its last, to the maxed one', () => {
  it('a 75-149 table, a 75-339 one from 150, the maxed one from 340', () => {
    const c = [t('d', 75, 149, 1, true), t('n', 75, 339, 0.968)];
    expect(files(nearestChain(c, maxed(0.7), 110))).toEqual(['d', 'n', 'table-v2.bin']);
  });
  it('the maxed one alone when it is the nearest at the TE', () => {
    expect(files(nearestChain([t('a', 75, 339, 0.8)], maxed(0.99), 110))).toEqual(['table-v2.bin']);
  });
  it('the maxed one once a later step has it nearest (nothing after it)', () => {
    const c = [t('d', 75, 149, 1), t('far', 75, 339, 0.5)];
    expect(files(nearestChain(c, maxed(0.8), 110))).toEqual(['d', 'table-v2.bin']);
  });
  it('the maxed one above every delivery table', () => {
    expect(files(nearestChain([t('n', 75, 339, 1)], maxed(0.7), 300))).toEqual(['n', 'table-v2.bin']);
    expect(files(nearestChain([t('n', 75, 339, 1)], maxed(0.7), 360))).toEqual(['table-v2.bin']);
  });
});

describe('nearestCandidates: the tables.json entries that can be scored', () => {
  const formGHeader = {
    cteBonus: 128.7,
    k3: { research: { a: 1 }, delivery: [], peak: 2e12 },
    epicResearch: { b: 2 },
    colleggtibleEffects: { c: 1.05 },
  };
  const entry = (file: string, extra: Partial<TableEntry> = {}): TableEntry =>
    ({ file, bonus: 128.7, k: 1, from: 75, to: 339, simVersion: 'sim', formGHeader, ...extra }) as TableEntry;
  const opts = {
    maxedFile: 'table-v2.bin',
    playerFiles: new Set(['gear-alias.v2.bin']),
    simOk: (e: Partial<TableEntry>) => e.simVersion === 'sim',
    shiftOf: (h: TableHeader) => ({ g: 0, geo: h.k3!.peak! / 2e12, cap: 1, k: 1, kFull: 1, geoEr: 1, lambda: 1, sigma: 1, parts: { artifacts: 0, colleggtibles: 0, lab: 0 } }),
  };
  it('only entries with the form G header fields, by this simulator, not the maxed one, with a shift', () => {
    const c = nearestCandidates(
      [
        entry('table-v2.bin'),
        entry('gear-a.v2.bin'),
        entry('gear-old.v2.bin', { simVersion: 'older' }),
        entry('gear-bare.v2.bin', { formGHeader: undefined }),
        entry('gear-noshift.v2.bin', { formGHeader: { ...formGHeader, k3: { ...formGHeader.k3, peak: 0 } } }),
      ],
      { ...opts, shiftOf: h => (h.k3!.peak ? opts.shiftOf(h) : null) }
    );
    expect(files(c)).toEqual(['gear-a.v2.bin']);
  });
  it('earnings when the player’s earnings-set table name is its file or one of its aliases', () => {
    const c = nearestCandidates([entry('gear-x.v2.bin', { aliases: ['gear-earn.v2.bin'] }), entry('gear-y.v2.bin')], {
      ...opts,
      earningsFiles: new Set(['gear-earn.v2.bin']),
    });
    expect(c.map(x => [x.file, !!x.earnings])).toEqual([['gear-x.v2.bin', true], ['gear-y.v2.bin', false]]);
    expect(nearestCandidates([entry('gear-x.v2.bin')], opts)[0].earnings).toBeFalsy();
  });
  it('exact when the player’s delivery table name is its file or one of its aliases', () => {
    const c = nearestCandidates([entry('gear-a.v2.bin', { aliases: ['gear-alias.v2.bin'] }), entry('gear-b.v2.bin')], opts);
    expect(c.map(x => x.exact)).toEqual([true, false]);
  });
  it('an entry without a last TE is left out (it can’t be placed in a chain)', () => {
    expect(nearestCandidates([entry('gear-a.v2.bin', { to: undefined })], opts)).toEqual([]);
  });
  it('formGHeaderOf: the header fields the form G reads, with the entry’s range', () => {
    const h = formGHeaderOf(entry('gear-a.v2.bin'));
    expect(h).toMatchObject({ from: 75, to: 339, simVersion: 'sim', ...formGHeader });
  });
});
