/**
 * chooseInstantTable and the nearest table (R10, Jordan 25 Nov 2026: search/nearestTable.ts). With no own or exact gear
 * table and a tables.json whose delivery-set entries carry what the form G reads (`formGHeader`), the answer reads the
 * listed table the form G moves least for this player at their TE, then the nearest past its last TE, to the maxed one,
 * all as one delivery url. Without those fields (an older tables.json) it is the delivery key's table, as before.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TableHeader } from './precomputedTable';
import { parseDeliveryUrl, parseGearShiftUrl } from './precomputedTable';
import { SIM_VERSION } from './simVersion';
import type { LoadoutSlot } from './csv';
import { listedTableNames } from './tableListing';
import type { TableEntry } from './tableBracket';
import type { SearchInputs } from './types';

const LEL: LoadoutSlot[] = [
  { artifact: 'T4L Quantum metronome', stones: ['T4 Tachyon'] },
  { artifact: 'T4E Interstellar compass', stones: [] },
  { artifact: 'T4L Gusset', stones: ['T4 Quantum'] },
  { artifact: 'T4L Lunar totem', stones: [] },
];

let EARN: LoadoutSlot[] = [];
let DELIV: LoadoutSlot[] = LEL;
vi.mock('./tableGear', async orig => ({
  ...(await orig<typeof import('./tableGear')>()),
  gearStamp: () => ({
    earnings: EARN,
    deliveryBare: DELIV,
    deliveryFull: DELIV,
    research: {},
    epicResearch: {},
    colleggtibles: {},
  }),
  legacyGearTableName: async () => 'gear-000000000000000000000000.bin',
  gearTableFiles: async () => ['gear-111111111111111111111111.v2.bin'],
}));
vi.mock('./leg', async orig => ({ ...(await orig<typeof import('./leg')>()), instantDeliveryScale: () => 0.95 }));
// Each header's k3 peak stands for its geo (/ 1000): the form G's move from it for this player.
vi.mock('./instantGear', async orig => ({
  ...(await orig<typeof import('./instantGear')>()),
  instantGearShift: (_i: unknown, h: TableHeader) => {
    const geo = h.k3!.peak! / 1000;
    return { g: (h as unknown as { testG?: number }).testG ?? 0.5, geo, cap: 99, k: geo, kFull: geo, geoEr: 1, lambda: geo, sigma: geo, parts: { artifacts: 0.5, colleggtibles: 0, lab: 0 } };
  },
}));

const { chooseInstantTable } = await import('./instantCompute');
const { deliveryTableFile, earningsTableFile } = await import('./tableGear');

const BASE = '/precompute/';
const MAXED = `${BASE}table-v2.bin`;
const N_FILE = 'gear-4f2e425db912ae1e96c1a851.v2.bin';
const k3 = (peak: number) => ({ research: {}, delivery: [], peak });
const hdr = (from: number, to: number, peak: number) =>
  ({ version: 2, from, to, cteBonus: 128.7, k3: k3(peak), simVersion: SIM_VERSION }) as unknown as TableHeader;
let dFile = '';
let headers: Record<string, TableHeader>;
let entries: Partial<TableEntry>[];
const asked: string[] = [];
const entry = (file: string, from: number, to: number, peak: number | null): Partial<TableEntry> => ({
  file,
  version: 2,
  bonus: 128.7,
  k: 1,
  from,
  to,
  simVersion: SIM_VERSION,
  ...(peak !== null ? { formGHeader: { cteBonus: 128.7, k3: k3(peak) } } : {}),
});

const choose = (te: number) =>
  chooseInstantTable({
    pool: {
      header: async (url: string) => {
        asked.push(url);
        if (url.startsWith('gearshift:')) return headers[MAXED];
        const dl = parseDeliveryUrl(url);
        if (dl) {
          // The loader fetches every file of the joined url (tableUrlLoad.ts), so one that is missing fails the header.
          for (const part of [dl.low, dl.high, ...(dl.more ?? [])]) if (!headers[part.url]) throw new Error(`not found: ${part.url}`);
          return { ...headers[dl.low.url], to: 489, gearTo: headers[dl.low.url].to };
        }
        if (headers[url]) return headers[url];
        throw new Error(`not found: ${url}`);
      },
    },
    maxedUrl: MAXED,
    base: BASE,
    ownTableUrls: async () => [],
    inputs: () => ({ context: {} }) as unknown as SearchInputs,
    earnings: () => [],
    listed: async () => listedTableNames(entries as TableEntry[]),
    te,
  });

beforeEach(async () => {
  EARN = [];
  DELIV = LEL;
  dFile = await deliveryTableFile('T4L-T4E-T4L');
  // The player's own set's table D (75-149, exact key), a 75-339 one N, and the maxed one (geo 0.666).
  headers = { [MAXED]: hdr(55, 489, 666), [`${BASE}${dFile}`]: hdr(75, 149, 1000), [`${BASE}${N_FILE}`]: hdr(75, 339, 968) };
  entries = [
    { file: 'table-v2.bin', version: 2, bonus: 128.7, k: 1, from: 55, to: 489, simVersion: SIM_VERSION },
    entry(dFile, 75, 149, 1000),
    entry(N_FILE, 75, 339, 968),
  ];
  asked.length = 0;
});

describe('chooseInstantTable: the nearest table', () => {
  it('at TE 110: their set’s table (nearest, exact) to 149, then the maxed one: N (0.0325) is not close enough to follow an exact table (the after-exact guard, 6 Dec 2026)', async () => {
    const c = await choose(110);
    const p = parseDeliveryUrl(c.url)!;
    expect(p.low.url).toBe(`${BASE}${dFile}`);
    expect(p.low.geo).toBe(1);
    expect(p.high.url).toBe(MAXED);
    expect(p.split).toBe(150);
    expect(p.more).toBeUndefined();
    expect(c.gearShifted).toBe(true);
    expect(c.deliveryKey).toBe('T4L-T4E-T4L');
    expect(c.header.gearTo).toBe(149);
  });
  it('a nearer table than their own set’s is read first (the own-gear case: D moved by 0.904, N by 0.968)', async () => {
    entries[1] = entry(dFile, 75, 149, 904);
    headers[`${BASE}${dFile}`] = hdr(75, 149, 904);
    const c = await choose(110);
    const p = parseDeliveryUrl(c.url)!;
    expect(p.low.url).toBe(`${BASE}${N_FILE}`);
    expect(p.high.url).toBe(MAXED);
    expect(p.split).toBe(340);
    expect(p.more).toBeUndefined();
    // Not their own set's table: no delivery key for the record, their own set's all the same.
    expect(c.deliveryKey).toBeUndefined();
    expect(c.playerDeliveryKey).toBe('T4L-T4E-T4L');
    expect(c.playerGear?.noTable).toBe(false);
  });
  it('above their set’s table (it ended at 149): N is refused (6 Dec 2026, the after-exact guard from the start): the maxed one with form G', async () => {
    // Was N then the maxed one; Tables' cells: N read 5.4% too early for exactly this player (T4C-X-T2E from 150+).
    const c = await choose(200);
    expect(parseDeliveryUrl(c.url)).toBeNull();
    expect(parseGearShiftUrl(c.url)?.url).toBe(MAXED);
  });
  it('above every delivery table: the form G from the maxed one, as before', async () => {
    const c = await choose(360);
    expect(parseDeliveryUrl(c.url)).toBeNull();
    expect(parseGearShiftUrl(c.url)?.url).toBe(MAXED);
  });
  it('the maxed one nearest: the form G from it, as before', async () => {
    headers[MAXED] = hdr(55, 489, 999);
    entries[1] = entry(dFile, 75, 149, 950);
    const c = await choose(110);
    expect(parseDeliveryUrl(c.url)).toBeNull();
    expect(parseGearShiftUrl(c.url)?.url).toBe(MAXED);
  });
  it('scored from tables.json: nothing is fetched to choose but the joined url; the chosen links\' headers are then read (already loaded with it) to check them against their entries', async () => {
    await choose(110);
    expect(asked.filter(u => u.startsWith('delivery:'))).toHaveLength(1);
    // Only the chain's own link (D; N is not in the chain), checked after the joined url: nothing else of the list is read.
    const links = asked.filter(u => u === `${BASE}${N_FILE}` || u === `${BASE}${dFile}`);
    expect(asked.indexOf(links[0])).toBeGreaterThan(asked.findIndex(u => u.startsWith('delivery:')));
    expect(new Set(links)).toEqual(new Set([`${BASE}${dFile}`]));
  });
  it('a listed table whose file ends lower than its entry says (it would not reach the TE): dropped, the next nearest answers (it used to fall to the maxed one)', async () => {
    headers[`${BASE}${dFile}`] = hdr(75, 100, 1000);
    const p = parseDeliveryUrl((await choose(110)).url)!;
    expect(p.low.url).toBe(`${BASE}${N_FILE}`);
    expect(p.high.url).toBe(MAXED);
  });
  it('a table by another simulator is never a candidate', async () => {
    entries[2] = { ...entry(N_FILE, 75, 339, 968), simVersion: 'older' };
    const p = parseDeliveryUrl((await choose(110)).url)!;
    expect(p.low.url).toBe(`${BASE}${dFile}`);
    expect(p.high.url).toBe(MAXED);
    expect(p.split).toBe(150);
  });
  it('an older tables.json (no formGHeader): their set’s table by its key, as before', async () => {
    entries = entries.map(e => ({ ...e, formGHeader: undefined }));
    const c = await choose(110);
    const p = parseDeliveryUrl(c.url)!;
    expect(p.low.url).toBe(`${BASE}${dFile}`);
    expect(p.high.url).toBe(MAXED);
    expect(p.split).toBe(150);
    expect(p.more).toBeUndefined();
    expect(c.deliveryKey).toBe('T4L-T4E-T4L');
  });
});

describe('chooseInstantTable: a listed chain file that is not there (review 6 Dec 2026, finding 7)', () => {
  it('the last table before the maxed one is missing: the chain goes on without it (their set’s table, then the maxed one)', async () => {
    delete headers[`${BASE}${N_FILE}`];
    const p = parseDeliveryUrl((await choose(110)).url)!;
    expect(p.low.url).toBe(`${BASE}${dFile}`);
    expect(p.high.url).toBe(MAXED);
    expect(p.split).toBe(150);
  });
  it('the only table covering the TE is missing: the form G from the maxed one, not "couldn’t be loaded"', async () => {
    delete headers[`${BASE}${N_FILE}`];
    const c = await choose(200);
    expect(parseDeliveryUrl(c.url)).toBeNull();
    expect(parseGearShiftUrl(c.url)?.url).toBe(MAXED);
  });
  it('the nearest table is missing: the next nearest answers', async () => {
    delete headers[`${BASE}${dFile}`];
    const p = parseDeliveryUrl((await choose(110)).url)!;
    expect(p.low.url).toBe(`${BASE}${N_FILE}`);
    expect(p.high.url).toBe(MAXED);
  });
  it('every listed table missing: the form G from the maxed one', async () => {
    delete headers[`${BASE}${dFile}`];
    delete headers[`${BASE}${N_FILE}`];
    const c = await choose(110);
    expect(parseDeliveryUrl(c.url)).toBeNull();
    expect(parseGearShiftUrl(c.url)?.url).toBe(MAXED);
  });
});

describe('chooseInstantTable: a loaded file that is not the one its entry describes (stale cache, 6 Dec 2026)', () => {
  it('a link whose header starts higher than its entry says (an old file under a new entry) is dropped; the choice goes on without it', async () => {
    headers[`${BASE}${N_FILE}`] = hdr(120, 339, 968); // the entry says 75-339
    const p = parseDeliveryUrl((await choose(110)).url)!;
    expect(p.low.url).toBe(`${BASE}${dFile}`);
    expect(p.high.url).toBe(MAXED); // N is gone from the chain, so the maxed one follows D at 150
    expect(p.split).toBe(150);
  });
  it('a link whose header ends where its entry does not is dropped too', async () => {
    headers[`${BASE}${dFile}`] = hdr(75, 119, 1000); // the entry says 75-149
    const p = parseDeliveryUrl((await choose(110)).url)!;
    expect(p.low.url).toBe(`${BASE}${N_FILE}`);
  });
  it('a different build time (both present) is a mismatch', async () => {
    entries[2] = { ...entries[2], builtAt: '2026-12-05T01:00:00.000Z' };
    headers[`${BASE}${N_FILE}`] = { ...headers[`${BASE}${N_FILE}`], builtAt: '2026-11-10T01:00:00.000Z' } as TableHeader;
    const p = parseDeliveryUrl((await choose(200)).url);
    expect(p).toBeNull(); // N was the only table at 200: the form G from the maxed one
  });
  it('the same build time, or one side without it, is not', async () => {
    // A player with no own table (the guard is off), so N answers at 200.
    entries = entries.filter(e => e.file !== dFile);
    entries[2] = { ...entries[2], builtAt: '2026-12-05T01:00:00.000Z' };
    headers[`${BASE}${N_FILE}`] = { ...headers[`${BASE}${N_FILE}`], builtAt: '2026-12-05T01:00:00.000Z' } as TableHeader;
    expect(parseDeliveryUrl((await choose(200)).url)!.low.url).toBe(`${BASE}${N_FILE}`);
    headers[`${BASE}${N_FILE}`] = hdr(75, 339, 968);
    expect(parseDeliveryUrl((await choose(200)).url)!.low.url).toBe(`${BASE}${N_FILE}`);
  });
  it('the maxed table loaded from another range than its entry: the answer is marked stale (not saved)', async () => {
    entries[0] = { ...entries[0], from: 0 }; // the entry says from 0, the cached file starts at 55
    const c = await choose(110);
    expect(c.stale).toBe(true);
  });
  it('InstantRoute keeps a stale answer on screen but does not save it (the next visit works it out again)', () => {
    const src = fs.readFileSync(path.join(__dirname, '../components/auto/InstantRoute.vue'), 'utf8');
    expect(src).toMatch(/answerStaleTable\.value = !!choice\.stale/);
    expect(src).toMatch(/if \(answerStaleTable\.value\) return;/);
  });
  it('a file that matches its entry: not stale', async () => {
    expect((await choose(110)).stale).toBeFalsy();
  });
});

describe('chooseInstantTable: the guarded walk (6 Dec 2026)', () => {
  // Their own set's table D reaches from TE 120 here (exact), under N (75-339, not exact): at TE 100 N answers, D takes over at 120.
  beforeEach(() => {
    headers[`${BASE}${dFile}`] = hdr(120, 339, 1000);
    // g about 0 against its own gear (the rounded cteBonus reads a hair over 0): it covers from its first TE.
    const own = entry(dFile, 120, 339, 1000);
    entries[1] = { ...own, formGHeader: { ...(own.formGHeader as object), testG: 0.01 } as never };
  });
  it('N from TE 100, cut at 120, their own table D from there, the maxed one from 340, in one url', async () => {
    const p = parseDeliveryUrl((await choose(100)).url)!;
    expect(p.low.url).toBe(`${BASE}${N_FILE}`);
    expect(p.split).toBe(120);
    expect(p.high.url).toBe(`${BASE}${dFile}`);
    expect(p.more).toEqual([expect.objectContaining({ url: MAXED, split: 340 })]);
  });
  it('the extra link is checked against its entry like the others: a stale D (its file starts at 150) is dropped, N answers alone', async () => {
    headers[`${BASE}${dFile}`] = hdr(150, 339, 1000);
    const p = parseDeliveryUrl((await choose(100)).url)!;
    expect(p.low.url).toBe(`${BASE}${N_FILE}`);
    expect(p.split).toBe(340);
    expect(p.high.url).toBe(MAXED);
  });
  it('from TE 130 it is D, as it already was', async () => {
    const p = parseDeliveryUrl((await choose(130)).url)!;
    expect(p.low.url).toBe(`${BASE}${dFile}`);
  });
});

describe('chooseInstantTable: a table built on their earnings set (Iron, 5 Dec 2026)', () => {
  const IRON: LoadoutSlot[] = [
    { artifact: 'T4C Demeters necklace', stones: [] },
    { artifact: 'T4E Lunar totem', stones: [] },
    { artifact: 'T4C Puzzle cube', stones: [] },
    { artifact: 'T3R Tungsten ankh', stones: [] },
  ];
  let eFile = '';
  beforeEach(async () => {
    EARN = IRON;
    eFile = await earningsTableFile('T4C-T4E-T4C-T3R');
    headers[`${BASE}${eFile}`] = hdr(60, 103, 800);
    entries.push(entry(eFile, 60, 103, 800));
  });
  it('is read first even where a delivery table is nearer by score, then the others above its last TE', async () => {
    const p = parseDeliveryUrl((await choose(90)).url)!;
    expect(p.low.url).toBe(`${BASE}${eFile}`);
    // From 104 the nearest by score again: their set's table D (75-149).
    expect(p.high.url).toBe(`${BASE}${dFile}`);
    expect(p.split).toBe(104);
  });
  it('another earnings set: not read', async () => {
    EARN = IRON.map(s => (s.artifact.startsWith('T3R') ? { ...s, artifact: 'T4C Tungsten ankh' } : s));
    const p = parseDeliveryUrl((await choose(90)).url)!;
    expect(p.low.url).not.toBe(`${BASE}${eFile}`);
  });
  it('not listed with its formGHeader (no peak yet): the delivery tables answer as before', async () => {
    entries[entries.length - 1] = { ...entries[entries.length - 1], formGHeader: undefined };
    const p = parseDeliveryUrl((await choose(90)).url)!;
    expect(p.low.url).toBe(`${BASE}${dFile}`);
  });
  it('an entry carrying another earnings key is never read for this player, whatever its delivery score', async () => {
    // Its delivery stamp would be the best match (geo 1, the others move more), so only the key keeps it out.
    entries[entries.length - 1] = { ...entries[entries.length - 1], earnings: 'T4L-T4L-T4L-T4L', formGHeader: { cteBonus: 80.41, k3: k3(1000) } } as Partial<TableEntry>;
    headers[`${BASE}${eFile}`] = hdr(60, 103, 1000);
    EARN = IRON.map(s => (s.artifact.startsWith('T3R') ? { ...s, artifact: 'T4C Tungsten ankh' } : s));
    entries[1] = entry(dFile, 75, 149, 900);
    headers[`${BASE}${dFile}`] = hdr(75, 149, 900);
    const p = parseDeliveryUrl((await choose(90)).url)!;
    expect(p.low.url).toBe(`${BASE}${N_FILE}`);
  });
  it('an entry carrying their earnings key is read first, with no help from the file name', async () => {
    entries[entries.length - 1] = { ...entries[entries.length - 1], file: 'gear-d0ffb081aaaaaaaaaaaaaaaa.bin', aliases: [eFile], earnings: 'T4C-T4E-T4C-T3R' } as Partial<TableEntry>;
    headers[`${BASE}gear-d0ffb081aaaaaaaaaaaaaaaa.bin`] = headers[`${BASE}${eFile}`];
    const p = parseDeliveryUrl((await choose(90)).url)!;
    expect(p.low.url).toBe(`${BASE}gear-d0ffb081aaaaaaaaaaaaaaaa.bin`);
  });
});

describe('chooseInstantTable: Iron’s own inventory (Tables, 5 Dec 2026): the carpet table is served for his delivery key, but g is about 48 against it', () => {
  const IRON: LoadoutSlot[] = [
    { artifact: 'T4C Demeters necklace', stones: [] },
    { artifact: 'T4E Lunar totem', stones: ['T3 Lunar', 'T3 Lunar'] },
    { artifact: 'T4C Puzzle cube', stones: [] },
    { artifact: 'T3R Tungsten ankh', stones: ['T2 Lunar'] },
  ];
  const IRON_DELIVERY: LoadoutSlot[] = [
    { artifact: 'T3E Quantum metronome', stones: [] },
    { artifact: 'T2E Gusset', stones: [] },
  ];
  const CANON = 'gear-d0ffb081aaaaaaaaaaaaaaaa.bin';
  let eAlias = '';
  let carpet = '';
  const withG = (e: Partial<TableEntry>, testG: number): Partial<TableEntry> => ({
    ...e,
    formGHeader: { ...(e.formGHeader as object), testG } as never,
  });
  beforeEach(async () => {
    EARN = IRON;
    DELIV = IRON_DELIVERY;
    expect(await deliveryTableFile('T3E-X-T2E')).toMatch(/\.v2\.bin$/);
    carpet = await deliveryTableFile('T3E-X-T2E');
    eAlias = await earningsTableFile('T4C-T4E-T4C-T3R');
    // The carpet table (their exact delivery key, bonus 128.71, from 75: its row is TE - 48, below reach), the earnings table (aliased, from 60 to 103, g 2).
    headers[`${BASE}${carpet}`] = hdr(75, 339, 1000);
    headers[`${BASE}${CANON}`] = hdr(60, 103, 800);
    entries.push(withG(entry(carpet, 75, 339, 1000), 48));
    entries.push(withG({ ...entry(CANON, 60, 103, 800), aliases: [eAlias], earnings: 'T4C-T4E-T4C-T3R' } as Partial<TableEntry>, 2));
  });
  it('TE 74 and TE 90: the earnings table, not the carpet one', async () => {
    for (const te of [74, 90]) {
      const p = parseDeliveryUrl((await choose(te)).url)!;
      expect(p.low.url, `TE ${te}`).toBe(`${BASE}${CANON}`);
    }
  });
  it('above TE 103: the normal choice (never the earnings table, never the carpet one below its reach)', async () => {
    const c = await choose(110);
    const p = parseDeliveryUrl(c.url);
    const first = p ? p.low.url : (parseGearShiftUrl(c.url)?.url ?? '');
    expect(first).not.toBe(`${BASE}${CANON}`);
    expect(first).not.toBe(`${BASE}${carpet}`);
  });
  it('the carpet table is still read for a player whose gear it fits (g small)', async () => {
    entries[entries.length - 2] = withG(entry(carpet, 75, 339, 1000), 1);
    entries.pop();
    const p = parseDeliveryUrl((await choose(90)).url)!;
    expect(p.low.url).toBe(`${BASE}${carpet}`);
  });
});

