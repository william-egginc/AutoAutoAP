/**
 * THE NEAREST TABLE (R10, Jordan 25 Nov 2026): with no own or exact gear table, the instant answer reads the listed
 * table whose gear is closest to the player's, the one the form G moves least (|ln geo|, geo = sqrt(lambda sigma) as
 * shipped), among those covering their TE; above its last TE the nearest covering the next TE, and so on to the maxed
 * one. The fixtures are the measured shifts (aaap-tools/notes/nearest-table-formg-2026-11-25.md, passes 1-3); the
 * winner each picks was the table nearest exact there, or within about a point of it.
 */
import { describe, expect, it } from 'vitest';
import {
  AFTER_EXACT_MAX_SCORE,
  AFTER_EXACT_RULE,
  MAXED_TIE_BAND,
  NEAREST_TIE,
  metronomeTierOf,
  formGHeaderOf,
  nearestCandidates,
  nearestChain,
  nearestScore,
  pickNearest,
  type NearestTable,
} from './nearestTable';
import type { TableEntry } from './tableBracket';
import { formGBelowReach, type TableHeader } from './precomputedTable';
import { stonesOf } from './instantGear';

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
    // n scores 0.002 (within the after-exact limit, the tie): it follows the earnings table; a worse one would not (below).
    const c = [t('n', 60, 339, 0.998), earn('iron', 60, 103, 0.7), maxed(0.7)];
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
    // n scores 0.002, inside the after-exact limit (AFTER_EXACT_MAX_SCORE): at 0.968 (0.0325) it would give way to the maxed one
    // after the exact table d (the guard, 6 Dec 2026).
    const c = [t('d', 75, 149, 1, true), t('n', 75, 339, 0.998)];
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

describe('nearestChain: the guarded walk (6 Dec 2026): inside a link, only an EXACT table that is clearly nearer takes over', () => {
  // The audit's finding 3 (T4L-T4E-T4L at TE 100 read 17afaedb to 339, never its own c62371b5 from 120) with Tables' guard: a
  // non-exact table that merely scores nearer never takes over (4f2e425d for T4C-X-T2E was 5-6% too early at |ln geo| 0.019).
  const ex = (file: string, from: number, to: number, geo: number): NearestTable => ({ ...t(file, from, to, geo), exact: true });
  const cuts = (c: NearestTable[]) => c.map(x => [x.file, x.cutAt] as const);
  it('LLLL: 17afaedb (score 0.023) from TE 100, its own c62371b5 (exact, score 0) from 120, the maxed one from 340', () => {
    const c = [t('17afaedb', 75, 339, 0.977), ex('c62371b5', 120, 339, 1)];
    expect(cuts(nearestChain(c, maxed(0.7), 100))).toEqual([['17afaedb', 120], ['c62371b5', undefined], ['table-v2.bin', undefined]]);
  });
  it('from 120 on it is simply the own table (no link before it)', () => {
    const c = [t('17afaedb', 75, 339, 0.977), ex('c62371b5', 120, 339, 1)];
    expect(files(nearestChain(c, maxed(0.7), 130))).toEqual(['c62371b5', 'table-v2.bin']);
  });
  it('T4C-X-T2E: a nearer table that is NOT exact never takes over inside a link (no 4f2e425d)', () => {
    const c = [t('cur', 75, 339, 0.98), t('nearer', 120, 339, 1)];
    expect(cuts(nearestChain(c, maxed(0.7), 100))).toEqual([['cur', undefined], ['table-v2.bin', undefined]]);
  });
  it('T4C-X-T2E: its own 75-149 table has no cut: the walk adds nothing to the join at 150 (that join is as before)', () => {
    const c = [ex('4f7f8f89', 75, 149, 1), t('4f2e425d', 75, 339, 0.981)];
    // The walk cuts nothing; the join at 150 is the after-exact guard's (below): the maxed table, not 4f2e425d.
    expect(cuts(nearestChain(c, maxed(0.4), 90)).map(x => x[1])).toEqual([undefined, undefined]);
  });
  it('an exact table only a little nearer (within NEAREST_TIE) adds a download for nothing: no switch', () => {
    const c = [t('cur', 75, 339, 0.999), ex('own', 120, 339, 1)];
    expect(cuts(nearestChain(c, maxed(0.7), 100))).toEqual([['cur', undefined], ['table-v2.bin', undefined]]);
  });
  it('an exact table that is not itself near (score over the tie) is not a target', () => {
    const c = [t('cur', 75, 339, 0.7), ex('own', 120, 339, 0.9)];
    expect(cuts(nearestChain(c, maxed(0.3), 100))).toEqual([['cur', undefined], ['table-v2.bin', undefined]]);
  });
  it('the table takes over from the first TE it reaches: a row TE - g under its first row waits (g 30: from 150)', () => {
    const own: NearestTable = { ...ex('own', 120, 339, 1), shift: { geo: 1, g: 30, cap: 1, k: 1 } };
    const c = [t('cur', 75, 339, 0.977), own];
    expect(cuts(nearestChain(c, maxed(0.7), 100))[0]).toEqual(['cur', 150]);
  });
  it('the maxed table is never a switch target, and nothing changes without an exact table', () => {
    const c = [t('cur', 75, 339, 0.977)];
    expect(cuts(nearestChain(c, maxed(0.99), 100))).toEqual([['table-v2.bin', undefined]]);
    expect(cuts(nearestChain(c, maxed(0.7), 100))).toEqual([['cur', undefined], ['table-v2.bin', undefined]]);
  });
});

describe('nearestChain: after an EXACT table ends (6 Dec 2026, Tables\' cells): a non-exact table follows only if the rule lets it', () => {
  // T4C-X-T2E: own 4f7f8f89 to 149, then 4f2e425d (score 0.0188, built on a T3E metronome with stones) was read from 150 and was
  // 5.4% too early (-7.0 to -3.7); the maxed table + form G would be +0.9%. Near-maxed players after a76a3ce7 read 17afaedb
  // (score 0.0195) at only -0.4 to -1.6%. Two rules, one setting (AFTER_EXACT_RULE): the score (<= AFTER_EXACT_MAX_SCORE, the tie)
  // or the same metronome tier as the player.
  const ex = (file: string, from: number, to: number, geo: number): NearestTable => ({ ...t(file, from, to, geo), exact: true });
  const withTier = (x: NearestTable, same: boolean): NearestTable => ({ ...x, sameMetronome: same });
  const chainOf = (c: NearestTable[], te: number, rule: 'score' | 'metronome') => files(nearestChain(c, maxed(0.4), te, { afterExact: rule }));
  const T4C = () => [ex('4f7f8f89', 75, 149, 1), withTier(t('4f2e425d', 75, 339, 0.981), false)];
  const LRL = () => [ex('a76a3ce7', 75, 149, 1), ex('e27cf127', 150, 339, 1), withTier(t('17afaedb', 75, 339, 0.98), true)];
  const NEAR = () => [ex('a76a3ce7', 75, 149, 1), withTier(t('17afaedb', 75, 339, 0.98), true)];
  it.each(['score', 'metronome'] as const)('%s rule: T4C-X-T2E at 150 is the maxed table, not 4f2e425d', rule => {
    expect(chainOf(T4C(), 90, rule)).toEqual(['4f7f8f89', 'table-v2.bin']);
  });
  it.each(['score', 'metronome'] as const)('%s rule: L/R/L at 150 is its own e27cf127 (exact: always allowed), unchanged', rule => {
    expect(chainOf(LRL(), 90, rule)).toEqual(['a76a3ce7', 'e27cf127', 'table-v2.bin']);
  });
  it('near-maxed after an exact table, score rule: 17afaedb (0.0196) is refused, the maxed table follows', () => {
    expect(chainOf(NEAR(), 90, 'score')).toEqual(['a76a3ce7', 'table-v2.bin']);
  });
  it('near-maxed after an exact table, metronome rule: 17afaedb (same metronome tier) is kept', () => {
    expect(chainOf(NEAR(), 90, 'metronome')).toEqual(['a76a3ce7', '17afaedb', 'table-v2.bin']);
  });
  it('a non-exact table that scores within the tie is allowed by the score rule', () => {
    const c = [ex('own', 75, 149, 1), withTier(t('close', 75, 339, 0.997), false)];
    expect(chainOf(c, 90, 'score')).toEqual(['own', 'close', 'table-v2.bin']);
  });
  it('the metronome rule with the tier unknown (no header tier) falls back to the score rule', () => {
    const c = [ex('own', 75, 149, 1), t('x', 75, 339, 0.981)];
    expect(chainOf(c, 90, 'metronome')).toEqual(['own', 'table-v2.bin']);
    expect(chainOf([ex('own', 75, 149, 1), t('y', 75, 339, 0.998)], 90, 'metronome')).toEqual(['own', 'y', 'table-v2.bin']);
  });
  it('a chain that does not start with an exact table, and a non-exact table first in a chain, are as before', () => {
    expect(chainOf([withTier(t('first', 75, 149, 0.981), false), withTier(t('second', 150, 339, 0.981), false)], 90, 'score')).toEqual(['first', 'second', 'table-v2.bin']);
  });
  // Tables' check, 6 Dec 2026: T4C-X-T2E starting at TE 150+ read 4f2e425d (0.0188) FIRST, because the guard only began after an exact link.
  // Now it is on from the start when the player's own exact (or earnings) table ended before the starting TE.
  it.each([150, 180, 230])('T4C-X-T2E starting at %i (its own table ends at 149): the maxed table, not 4f2e425d', te => {
    expect(chainOf(T4C(), te, 'score')).toEqual(['table-v2.bin']);
  });
  it.each([150, 180, 230])('L/R/L starting at %i is its own e27cf127, unchanged', te => {
    expect(chainOf(LRL(), te, 'score')).toEqual(['e27cf127', 'table-v2.bin']);
  });
  it('an earnings table that ended before the start also turns the guard on', () => {
    const c = [{ ...t('earn', 75, 149, 1), earnings: true }, t('4f2e425d', 75, 339, 0.981)];
    expect(chainOf(c, 180, 'score')).toEqual(['table-v2.bin']);
  });
  it('a player with no exact table anywhere is unchanged: the nearest non-exact table is read from the start', () => {
    expect(chainOf([t('far', 75, 339, 0.981)], 180, 'score')).toEqual(['far', 'table-v2.bin']);
  });
  it('the setting is one named constant, the score limit another', () => {
    expect(AFTER_EXACT_RULE).toBe('score');
    expect(AFTER_EXACT_MAX_SCORE).toBe(NEAREST_TIE);
  });
  it('the metronome tier of a set: the metronome\'s tier in its artifact id, null without one', () => {
    expect(metronomeTierOf([{ artifactId: 'gusset-2-2' }, { artifactId: 'quantum-metronome-3-2' }, { artifactId: null }])).toBe(3);
    expect(metronomeTierOf([{ artifactId: 'gusset-2-2' }])).toBeNull();
    expect(metronomeTierOf(null)).toBeNull();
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

describe('the maxed table within a band of the best non-exact one (Jordan, 6 Dec 2026: "yes to the tweak")', () => {
  // Tables priced the near-maxed T4L-T4E-T4L save at TE 75-119: 17afaedb (score 0.0231) + form G was -1.14% on average (worst -8.6%),
  // the maxed table + form G (score 0.0345) -0.11%. The score can't tell them apart, so the maxed table wins when its score is within
  // MAXED_TIE_BAND of the best NON-exact covering table; exact and earnings tables keep priority.
  const geoOf = (score: number) => Math.exp(-score);
  const ex = (file: string, from: number, to: number, geo: number): NearestTable => ({ ...t(file, from, to, geo), exact: true });
  const mx = (score: number) => maxed(geoOf(score));
  it('the band is one named constant, 0.012', () => {
    expect(MAXED_TIE_BAND).toBe(0.012);
  });
  it.each([75, 100, 119])('the near-maxed LLLL/LEL save at TE %i: 17afaedb (0.0231) vs maxed (0.0345) reads the maxed table', te => {
    const c = [t('17afaedb', 75, 339, geoOf(0.0231))];
    expect(pickNearest([...c, mx(0.0345)], te)?.file).toBe('table-v2.bin');
    expect(files(nearestChain(c, mx(0.0345), te))).toEqual(['table-v2.bin']);
  });
  it('board #46: c62371b5 (0.0106) vs maxed (0.0239) is unchanged (a gap of 0.0133 is over the band)', () => {
    const c = [t('c62371b5', 75, 339, geoOf(0.0106))];
    expect(pickNearest([...c, mx(0.0239)], 150)?.file).toBe('c62371b5');
    expect(files(nearestChain(c, mx(0.0239), 150))).toEqual(['c62371b5', 'table-v2.bin']);
  });
  it('the edge: a gap just under the band reads the maxed table, just over keeps the table', () => {
    const c = [t('a', 75, 339, geoOf(0.02))];
    expect(pickNearest([...c, mx(0.02 + MAXED_TIE_BAND - 0.0001)], 100)?.file).toBe('table-v2.bin');
    expect(pickNearest([...c, mx(0.02 + MAXED_TIE_BAND + 0.0001)], 100)?.file).toBe('a');
  });
  it('the best NON-exact covering score is the yardstick, not the pick: a far table never lowers the bar', () => {
    const c = [t('near', 75, 339, geoOf(0.005)), t('far', 75, 339, geoOf(0.02))];
    expect(pickNearest([...c, mx(0.03)], 100)?.file).toBe('near');
    expect(pickNearest([...c, mx(0.016)], 100)?.file).toBe('table-v2.bin');
  });
  it('an exact pick (a tie with a non-exact table) is never replaced by the maxed table within the band', () => {
    const c = [ex('own', 75, 339, geoOf(0.02)), t('x', 75, 339, geoOf(0.019))];
    expect(pickNearest([...c, mx(0.03)], 100)?.file).toBe('own');
  });
  it('an earnings pick is never replaced', () => {
    const c = [{ ...t('earn', 75, 339, geoOf(0.02)), earnings: true }];
    expect(pickNearest([...c, mx(0.021)], 100)?.file).toBe('earn');
  });
  it('an exact table beside a non-exact one: the exact one still wins a tie, the band does not touch it', () => {
    const c = [ex('own', 75, 339, geoOf(0.003)), t('x', 75, 339, geoOf(0.005))];
    expect(pickNearest([...c, mx(0.012)], 100)?.file).toBe('own');
  });
  it('L/R/L: its own a76a3ce7 and e27cf127 stay first even with the maxed table close', () => {
    const c = [ex('a76a3ce7', 75, 149, 1), ex('e27cf127', 150, 339, 1), t('17afaedb', 75, 339, 0.98)];
    expect(files(nearestChain(c, mx(0.021), 90))).toEqual(['a76a3ce7', 'e27cf127', 'table-v2.bin']);
    expect(files(nearestChain(c, mx(0.021), 180))).toEqual(['e27cf127', 'table-v2.bin']);
  });
  it('T4C-X-T2E: its own 4f7f8f89 first, then the maxed table, as before', () => {
    const c = [ex('4f7f8f89', 75, 149, 1), t('4f2e425d', 75, 339, 0.981)];
    expect(files(nearestChain(c, mx(0.4), 90))).toEqual(['4f7f8f89', 'table-v2.bin']);
    expect(files(nearestChain(c, mx(0.4), 180))).toEqual(['table-v2.bin']);
    expect(files(nearestChain(c, mx(0.02), 90))).toEqual(['4f7f8f89', 'table-v2.bin']);
  });
  it('a table the maxed one does not cover is not replaced by it', () => {
    const c = [t('low', 30, 339, geoOf(0.02))];
    expect(pickNearest([...c, { ...mx(0.02), from: 55 }], 40)?.file).toBe('low');
  });
  it('the maxed table never beats itself: with no non-exact table covering, it is read as before', () => {
    expect(pickNearest([mx(0.0345)], 100)?.file).toBe('table-v2.bin');
    expect(pickNearest([ex('own', 120, 339, 1), mx(0.0345)], 100)?.file).toBe('table-v2.bin');
  });
});

describe('pickNearest: a tie on score goes to the smaller |g| before the later last TE and the file name (Tables, 10 Dec 2026)', () => {
  // Grid stone mixes on one trio tie on geo; the tie used to fall to the file name. The T1C 3xT3Q save (TE 70) read "T1C none"
  // (g -3.02, median 10.3% off, max 15.9%) instead of its own de7dc24e (g 0.004, 0.0% off). Numbers: Tables' gpick run on the
  // staged grid2 tables.json (nearestCandidates with instantGearShift), no table aliased so none is exact.
  const c = (file: string, from: number, to: number, geo: number, g: number): NearestTable => ({ file, from, to, shift: { geo, g, cap: 1, k: geo }, exact: false });
  const q3 = [
    c('gear-de7dc24e11224589db831b52.v2.bin', 50, 75, 1, 0.004374998518883899),
    c('gear-2841b6f79d1b2031a4ac6c37.v2.bin', 50, 75, 1, -3.015625001481112),
    c('gear-06a17f888dac60212fb34e62.v2.bin', 50, 75, 0.9475204564768374, -3.015625001481112),
    c('gear-4284e521e334f9c0fb2d0988.v2.bin', 50, 75, 0.8581244226476225, 0.004374998518883899),
    c('gear-4f2e425db912ae1e96c1a851.v2.bin', 20, 339, 0.7338191287564219, 48.82437499851888),
    c('gear-b889f4f3743be273885dfbff.v2.bin', 60, 339, 0.6573408518894933, 48.82437499851888),
  ];
  it('the q3 save: its own de7dc24e (g about 0) beats T1C none (g -3.02) at every TE 55 to 74', () => {
    for (const te of [55, 62, 70, 74]) expect(pickNearest(q3, te)?.file).toBe('gear-de7dc24e11224589db831b52.v2.bin');
  });
  it('the order of the list does not decide it', () => {
    expect(pickNearest([...q3].reverse(), 70)?.file).toBe('gear-de7dc24e11224589db831b52.v2.bin');
  });
  it('the light save still reads L1 (06a17f88: score 0, g 0.0028; de7dc24e is inside the tie at 0.0049 with g 3.02)', () => {
    const light = [
      c('gear-06a17f888dac60212fb34e62.v2.bin', 50, 75, 1, 0.0028),
      c('gear-de7dc24e11224589db831b52.v2.bin', 50, 75, Math.exp(0.0049), 3.02),
      c('gear-2841b6f79d1b2031a4ac6c37.v2.bin', 50, 75, Math.exp(0.0295), 3.0),
    ];
    expect(pickNearest(light, 62)?.file).toBe('gear-06a17f888dac60212fb34e62.v2.bin');
    expect(pickNearest([...light].reverse(), 62)?.file).toBe('gear-06a17f888dac60212fb34e62.v2.bin');
  });
  it('a g inside the rounding tolerance counts as 0, so those still go by the later last TE, then the file name', () => {
    const a = c('a', 50, 75, 1, 0.004);
    const b = c('b', 50, 99, 1, 0.04);
    expect(pickNearest([a, b], 60)?.file).toBe('b');
    expect(pickNearest([c('b', 50, 75, 1, 0.04), a], 60)?.file).toBe('a');
  });
  it('exact still comes first, whatever the g', () => {
    const own = { ...c('own', 50, 75, 1, -3), exact: true };
    expect(pickNearest([own, c('other', 50, 75, 1, 0)], 60)?.file).toBe('own');
  });
  it('an unknown g (no shift) is not preferred to a known small one, and two unknowns fall through as before', () => {
    const u = { ...c('a', 50, 75, 1, 0), shift: null };
    expect(pickNearest([u, c('z', 50, 75, 1, 0.01)], 60)?.file).toBe('a');
    expect(pickNearest([{ ...u, file: 'b' }, u], 60)?.file).toBe('a');
  });
});

describe('pickNearest: after equal |g|, the table whose delivery stones match the player\'s (Tables, set 3, 10 Dec 2026)', () => {
  // Tachyon-heavy and mid stone mixes on one trio score the same (geo 1, g 0) both ways, so the file name decided: the T2C mid save read
  // T2C 3xT3T, 3.1% too long (max 3.8%). The stones are in tables.json (formGHeader.k3.delivery); compared as a multiset across the
  // delivery set, not artifact by artifact: the headers keep the compass (stamped at the table's own research), the player's maxed stamp
  // drops it, and the holder (T4L or T4E totem) is not stable.
  const T3T = 'tachyon-stone-3,tachyon-stone-3,tachyon-stone-3';
  const MID = 'quantum-stone-3,tachyon-stone-3,tachyon-stone-3';
  const s = (file: string, table: string, player: string): NearestTable => ({ file, from: 50, to: 75, shift: { geo: 1, g: 0, cap: 1, k: 1, stones: { table, player } }, exact: false });
  const t3t = (player: string) => s('gear-1f5a72c08951f257f53d4060.v2.bin', T3T, player);
  const mid = (player: string) => s('gear-4284e521e334f9c0fb2d0988.v2.bin', MID, player);
  it('the T2C mid save reads T2C mid, though 1f5a72c0 sorts first by file name', () => {
    expect(pickNearest([t3t(MID), mid(MID)], 60)?.file).toBe('gear-4284e521e334f9c0fb2d0988.v2.bin');
    expect(pickNearest([mid(MID), t3t(MID)], 60)?.file).toBe('gear-4284e521e334f9c0fb2d0988.v2.bin');
  });
  it('the T2C 3xT3T save reads T2C 3xT3T', () => {
    expect(pickNearest([t3t(T3T), mid(T3T)], 68)?.file).toBe('gear-1f5a72c08951f257f53d4060.v2.bin');
    expect(pickNearest([mid(T3T), t3t(T3T)], 68)?.file).toBe('gear-1f5a72c08951f257f53d4060.v2.bin');
  });
  it('the T1C pair the same way (8fb62c78 mid, 1b03acb3 3xT3T; the T3T one sorts first by name)', () => {
    const a = (p: string) => s('gear-1b03acb3ae24cb11cd808a5c.v2.bin', T3T, p);
    const b = (p: string) => s('gear-8fb62c780efc8c5f82273bd3.v2.bin', MID, p);
    expect(pickNearest([a(MID), b(MID)], 58)?.file).toBe('gear-8fb62c780efc8c5f82273bd3.v2.bin');
    expect(pickNearest([b(T3T), a(T3T)], 64)?.file).toBe('gear-1b03acb3ae24cb11cd808a5c.v2.bin');
  });
  it('neither matches, or the stones are unknown on either side: the later last TE, then the file name, as before', () => {
    expect(pickNearest([t3t('x'), mid('x')], 60)?.file).toBe('gear-1f5a72c08951f257f53d4060.v2.bin');
    const plain = (file: string) => ({ ...s(file, T3T, MID), shift: { geo: 1, g: 0, cap: 1, k: 1 } });
    expect(pickNearest([plain('b'), plain('a')], 60)?.file).toBe('a');
  });
  it('|g| and the score still come first: a stone match never beats a nearer table', () => {
    const far = { ...mid(MID), shift: { geo: 1, g: -3, cap: 1, k: 1, stones: { table: MID, player: MID } } };
    expect(pickNearest([far, t3t(MID)], 60)?.file).toBe('gear-1f5a72c08951f257f53d4060.v2.bin');
    const off = { ...mid(MID), shift: { geo: 0.9, g: 0, cap: 1, k: 0.9, stones: { table: MID, player: MID } } };
    expect(pickNearest([off, t3t(MID)], 60)?.file).toBe('gear-1f5a72c08951f257f53d4060.v2.bin');
  });
  it('exact still comes first, whatever the stones', () => {
    expect(pickNearest([{ ...t3t(MID), exact: true }, mid(MID)], 60)?.file).toBe('gear-1f5a72c08951f257f53d4060.v2.bin');
  });
  it('stonesOf: the multiset of a set\'s stones, sorted, whichever artifact holds them; empty slots left out', () => {
    expect(stonesOf([{ artifactId: 'lunar-totem-4-3', stones: ['tachyon-stone-3', null, 'quantum-stone-3', 'tachyon-stone-3'] }])).toBe(MID);
    expect(stonesOf([{ artifactId: 'a', stones: ['tachyon-stone-3'] }, { artifactId: 'b', stones: ['quantum-stone-3', 'tachyon-stone-3'] }])).toBe(MID);
    expect(stonesOf([{ artifactId: 'gusset-2-0', stones: [] }])).toBe('');
  });
});
