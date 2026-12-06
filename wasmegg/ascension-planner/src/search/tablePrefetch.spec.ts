import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SIM_VERSION } from './simVersion';
import { gearCoverage, prefetchAllowed, prefetchFiles, prefetchPlan } from './tablePrefetch';
import type { TableEntry } from './tableBracket';

const entries: TableEntry[] = [
  { file: 'table-v2.bin', bonus: 128.71, k: 1, from: 120, simVersion: SIM_VERSION },
  { file: 'acct-own.bin', bonus: 126.4, k: 0.94, from: 138, simVersion: SIM_VERSION },
  { file: 'gear-mine.bin', bonus: 121.6, k: 0.94, from: 120, simVersion: SIM_VERSION },
  { file: 'gear-weak.bin', bonus: 115.28, k: 0.71, from: 120, simVersion: SIM_VERSION },
  { file: 'gear-strong.bin', bonus: 127.93, k: 1, from: 120, simVersion: SIM_VERSION },
];

describe('prefetchPlan', () => {
  it('the own table alone when the site has it', () => {
    expect(prefetchPlan({ entries, own: 'acct-own.bin', gear: 'gear-mine.bin', player: null, te: 150 })).toEqual([
      'acct-own.bin',
    ]);
  });
  it('else the gear table and the maxed one', () => {
    expect(prefetchPlan({ entries, own: 'acct-x.bin', gear: 'gear-mine.bin', player: null, te: 150 })).toEqual([
      'gear-mine.bin',
      'table-v2.bin',
    ]);
    // An own table that starts above the player's TE is no use to them.
    expect(prefetchPlan({ entries, own: 'acct-own.bin', gear: 'gear-mine.bin', player: null, te: 130 })).toEqual([
      'gear-mine.bin',
      'table-v2.bin',
    ]);
  });
  it('a table of another simulator is skipped, as the instant answer skips it (code review 22 Nov 2026, T1.6)', () => {
    const stale: TableEntry[] = entries.map(e =>
      e.file === 'acct-own.bin' || e.file === 'gear-weak.bin' ? { ...e, simVersion: '2026-11-09-sim4' } : e
    );
    expect(prefetchPlan({ entries: stale, own: 'acct-own.bin', gear: 'gear-mine.bin', player: null, te: 150 })).toEqual([
      'gear-mine.bin',
      'table-v2.bin',
    ]);
    expect(
      prefetchPlan({ entries: stale, own: null, gear: null, player: { bonus: 125, k: 0.9 }, te: 150 })
    ).not.toContain('gear-weak.bin');
  });
  it('a gear table under the first name tried that is listed, as a file or an alias', () => {
    const aliased: TableEntry[] = entries.map(e =>
      e.file === 'gear-mine.bin' ? { ...e, aliases: ['gear-canon.bin'] } : e
    );
    expect(
      prefetchPlan({ entries: aliased, own: null, gear: ['gear-canon.bin', 'gear-mine.bin'], player: null, te: 150 })
    ).toEqual(['gear-canon.bin', 'table-v2.bin']);
    // Not aliased yet: the legacy name the page falls back to.
    expect(
      prefetchPlan({ entries, own: null, gear: ['gear-canon.bin', 'gear-mine.bin'], player: null, te: 150 })
    ).toEqual(['gear-mine.bin', 'table-v2.bin']);
  });
  it('else the maxed table, then the nearest tables above and below (none for maxed gear)', () => {
    expect(
      prefetchPlan({ entries, own: null, gear: 'gear-none.bin', player: { bonus: 125, k: 0.9 }, te: 150 })
    ).toEqual(['table-v2.bin', 'acct-own.bin', 'gear-weak.bin']); // another account's table can be the nearer one
    expect(prefetchPlan({ entries, own: null, gear: null, player: { bonus: 128.71, k: 1 }, te: 150 })).toEqual([
      'table-v2.bin',
    ]);
  });
});

describe('prefetchPlan beside the version 1 maxed table', () => {
  it('table-v2.bin, never table.bin (kept on the site for older pages)', () => {
    const both: TableEntry[] = [{ file: 'table.bin', bonus: 128.71, k: 1, from: 120 }, ...entries];
    expect(prefetchPlan({ entries: both, own: null, gear: 'gear-none.bin', player: { bonus: 125, k: 0.9 }, te: 150 })).toEqual([
      'table-v2.bin',
      'acct-own.bin',
      'gear-weak.bin',
    ]);
  });
});

describe('prefetchAllowed', () => {
  const desktop = { userAgent: 'Mozilla/5.0 (Macintosh) Chrome/129', hardwareConcurrency: 8, deviceMemory: 8 };
  it('on a desktop with a decent connection', () => {
    expect(prefetchAllowed({ ...desktop, connection: { effectiveType: '4g' } })).toBe(true);
    expect(prefetchAllowed(desktop)).toBe(true);
  });
  it('not with Save-Data, on 2G, or on a small device', () => {
    expect(prefetchAllowed({ ...desktop, connection: { saveData: true, effectiveType: '4g' } })).toBe(false);
    expect(prefetchAllowed({ ...desktop, connection: { effectiveType: '2g' } })).toBe(false);
    expect(prefetchAllowed({ ...desktop, connection: { effectiveType: 'slow-2g' } })).toBe(false);
    expect(prefetchAllowed({ ...desktop, hardwareConcurrency: 2 })).toBe(false);
    expect(prefetchAllowed({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)' })).toBe(false);
  });
});

describe('prefetchFiles', () => {
  it('fetches each .gz in turn at low priority, skips what is missing, and never throws', async () => {
    const calls: string[] = [];
    let open = 0;
    const fetchFn = async (url: string, init: RequestInit & { priority?: string }) => {
      calls.push(`${url} ${init.priority}`);
      expect(open).toBe(0); // one at a time
      open++;
      await new Promise(r => setTimeout(r, 5));
      open--;
      if (url.includes('boom')) throw new Error('network');
      if (url.includes('missing')) return new Response('<html>', { headers: { 'content-type': 'text/html' } });
      return new Response(new Uint8Array(1000) as unknown as BodyInit);
    };
    const got = await prefetchFiles('/p/', ['a.bin', 'missing.bin', 'boom.bin', 'b.bin'], fetchFn);
    expect(got).toEqual(['a.bin', 'b.bin']);
    expect(calls).toEqual(['/p/a.bin.gz low', '/p/missing.bin.gz low', '/p/boom.bin.gz low', '/p/b.bin.gz low']);
  });
});

describe('prefetchPlan: a delivery-set table (QA batch 11, 24 Nov 2026)', () => {
  const withDelivery: TableEntry[] = [
    ...entries,
    { file: 'gear-lel.v2.bin', bonus: 128.71, k: 0.9437, from: 150, aliases: ['gear-dlel.v2.bin'], simVersion: SIM_VERSION },
    { file: 'gear-lle.v2.bin', bonus: 128.71, k: 0.963, from: 150, aliases: ['gear-dlle.v2.bin'], simVersion: SIM_VERSION },
  ];
  const player = { bonus: 125, k: 0.95 };
  it('the delivery table under its alias and the maxed one, no neighbours: what the instant answer reads', () => {
    expect(
      prefetchPlan({ entries: withDelivery, own: null, gear: ['gear-none.bin'], delivery: 'gear-dlel.v2.bin', player, te: 200 })
    ).toEqual(['gear-lel.v2.bin', 'table-v2.bin']);
  });
  it('an own or exact gear table still comes first', () => {
    expect(
      prefetchPlan({ entries: withDelivery, own: null, gear: 'gear-mine.bin', delivery: 'gear-dlel.v2.bin', player, te: 200 })
    ).toEqual(['gear-mine.bin', 'table-v2.bin']);
  });
  it('a delivery table not listed, starting above the TE or of another simulator: the maxed one and the neighbours', () => {
    const neighbours = prefetchPlan({ entries: withDelivery, own: null, gear: null, delivery: 'gear-dzzz.v2.bin', player, te: 200 });
    expect(neighbours[0]).toBe('table-v2.bin');
    expect(neighbours.length).toBeGreaterThan(1);
    expect(
      prefetchPlan({ entries: withDelivery, own: null, gear: null, delivery: 'gear-dlel.v2.bin', player, te: 140 })
    ).not.toContain('gear-lel.v2.bin');
    const stale = withDelivery.map(e => (e.file === 'gear-lel.v2.bin' ? { ...e, simVersion: '2026-11-09-sim4' } : e));
    expect(
      prefetchPlan({ entries: stale, own: null, gear: null, delivery: 'gear-dlel.v2.bin', player, te: 200 })
    ).not.toContain('gear-lel.v2.bin');
  });
});

describe('prefetchPlan: a table that ends below the TE (QA R10, 24 Nov 2026)', () => {
  const topped: TableEntry[] = [
    ...entries,
    { file: 'gear-lel.v2.bin', bonus: 128.71, k: 0.9437, from: 150, to: 339, aliases: ['gear-dlel.v2.bin'], simVersion: SIM_VERSION },
    { file: 'gear-lle.v2.bin', bonus: 128.71, k: 0.963, from: 150, to: 339, aliases: ['gear-dlle.v2.bin'], simVersion: SIM_VERSION },
  ];
  const player = { bonus: 128.71, k: 0.95 };
  it('its delivery table is not fetched above its last TE, nor a neighbour that ends below the TE', () => {
    const plan = prefetchPlan({ entries: topped, own: null, gear: null, delivery: 'gear-dlel.v2.bin', player, te: 340 });
    expect(plan).not.toContain('gear-lel.v2.bin');
    expect(plan).not.toContain('gear-lle.v2.bin');
    expect(plan[0]).toBe('table-v2.bin');
  });
  it('inside its range, as before', () => {
    expect(
      prefetchPlan({ entries: topped, own: null, gear: null, delivery: 'gear-dlel.v2.bin', player, te: 339 })
    ).toEqual(['gear-lel.v2.bin', 'table-v2.bin']);
  });
});

describe('gearCoverage', () => {
  const entries = [
    { file: 'table-v2.bin', bonus: 128.71, k: 1, from: 100, simVersion: SIM_VERSION },
    { file: 'acct-aaa.bin', bonus: 128.71, k: 1, from: 100, simVersion: SIM_VERSION },
    { file: 'gear-old.bin', bonus: 120, k: 0.9, from: 100, aliases: ['gear-new.bin'], simVersion: SIM_VERSION },
  ];
  it('own table first, then a gear table by file or alias, else none', () => {
    expect(gearCoverage(entries, 'acct-aaa.bin', ['gear-x.bin'])).toBe('own');
    expect(gearCoverage(entries, 'acct-bbb.bin', ['gear-new.bin', 'gear-zzz.bin'])).toBe('gear');
    expect(gearCoverage(entries, 'acct-bbb.bin', ['gear-zzz.bin', 'gear-old.bin'])).toBe('gear');
    expect(gearCoverage(entries, null, ['gear-zzz.bin'])).toBe('none');
    expect(gearCoverage(entries, 'acct-bbb.bin', [])).toBe('none');
  });
  it('a delivery-set table under its alias is delivery coverage, after own and gear (QA batch 11, 24 Nov 2026)', () => {
    const withDelivery = [...entries, { file: 'gear-lel.v2.bin', bonus: 128.71, k: 0.94, from: 150, aliases: ['gear-dlel.v2.bin'], simVersion: SIM_VERSION }];
    expect(gearCoverage(withDelivery, 'acct-bbb.bin', ['gear-zzz.bin'], 'gear-dlel.v2.bin')).toBe('delivery');
    expect(gearCoverage(withDelivery, 'acct-bbb.bin', ['gear-zzz.bin'], 'gear-dzzz.v2.bin')).toBe('none');
    expect(gearCoverage(withDelivery, 'acct-bbb.bin', ['gear-new.bin'], 'gear-dlel.v2.bin')).toBe('gear');
    expect(gearCoverage(withDelivery, 'acct-aaa.bin', [], 'gear-dlel.v2.bin')).toBe('own');
    const old = withDelivery.map(e => ({ ...e, simVersion: '2020-01-01-old' }));
    expect(gearCoverage(old, 'acct-bbb.bin', [], 'gear-dlel.v2.bin')).toBe('none');
  });
  it('a file stamped with another simulator, or not stamped, is not coverage: the instant answer would skip it', () => {
    const old = entries.map(e => ({ ...e, simVersion: '2020-01-01-old' }));
    expect(gearCoverage(old, 'acct-aaa.bin', ['gear-x.bin'])).toBe('none');
    expect(gearCoverage(old, 'acct-bbb.bin', ['gear-new.bin'])).toBe('none');
    const unstamped = entries.map(({ simVersion: _s, ...e }) => e);
    void unstamped;
    expect(gearCoverage(unstamped, 'acct-aaa.bin', [])).toBe('none');
    // One current file among old ones still counts.
    const mixed = [old[0], { ...entries[1] }];
    expect(gearCoverage(mixed, 'acct-aaa.bin', [])).toBe('own');
  });
});

describe('gearCoverage: an earnings-set table (Science "Any other gear" card, Jordan 5 Dec 2026, wording A)', () => {
  const E = 'gear-9e5c6ec8ba0af35c26affbb6.v2.bin';
  const base = [
    { file: 'table-v2.bin', bonus: 128.71, k: 1, from: 55, simVersion: SIM_VERSION },
    { file: 'gear-lel.v2.bin', bonus: 128.71, k: 0.94, from: 75, aliases: ['gear-dlel.v2.bin'], simVersion: SIM_VERSION },
  ] as TableEntry[];
  const iron = {
    file: 'gear-d0ffb081aaaaaaaaaaaaaaaa.bin',
    aliases: [E],
    bonus: 80.41,
    k: 0.9,
    from: 60,
    to: 103,
    simVersion: SIM_VERSION,
    earnings: 'T4C-T4E-T4C-T3R',
    formGHeader: { cteBonus: 80.41, k3: { research: {}, delivery: [], peak: 1e12 } },
  } as unknown as TableEntry;
  const all = [...base, iron];
  it('an Iron-like stamp (the earnings table under its alias covers the TE): earnings', () => {
    expect(gearCoverage(all, 'acct-x.bin', ['gear-zzz.bin'], null, E, 74)).toBe('earnings');
    expect(gearCoverage(all, 'acct-x.bin', ['gear-zzz.bin'], null, E, 103)).toBe('earnings');
  });
  it('after own and gear, before delivery', () => {
    expect(gearCoverage([...all, { file: 'acct-aaa.bin', bonus: 100, k: 1, from: 50, simVersion: SIM_VERSION } as TableEntry], 'acct-aaa.bin', [], null, E, 80)).toBe('own');
    expect(gearCoverage([...all, { file: 'gear-g.bin', bonus: 100, k: 1, from: 50, simVersion: SIM_VERSION } as TableEntry], 'acct-x.bin', ['gear-g.bin'], null, E, 80)).toBe('gear');
    expect(gearCoverage(all, 'acct-x.bin', [], 'gear-dlel.v2.bin', E, 80)).toBe('earnings');
  });
  it('a strong-earnings player (another earnings set, so another name): not earnings, delivery or none as before', () => {
    expect(gearCoverage(all, 'acct-x.bin', [], null, 'gear-other.v2.bin', 80)).toBe('none');
    expect(gearCoverage(all, 'acct-x.bin', [], 'gear-dlel.v2.bin', 'gear-other.v2.bin', 80)).toBe('delivery');
    expect(gearCoverage(all, 'acct-x.bin', [], 'gear-dlel.v2.bin', null, 80)).toBe('delivery');
  });
  it('not while the table does not cover their TE, or has no earnings key or no formGHeader (the page would not read it)', () => {
    expect(gearCoverage(all, 'acct-x.bin', [], null, E, 104)).toBe('none');
    expect(gearCoverage(all, 'acct-x.bin', [], null, E, 59)).toBe('none');
    expect(gearCoverage([...base, { ...iron, earnings: undefined } as TableEntry], 'acct-x.bin', [], null, E, 80)).toBe('none');
    const { formGHeader: _f, ...noHeader } = iron as unknown as Record<string, unknown>;
    void _f;
    expect(gearCoverage([...base, noHeader as unknown as TableEntry], 'acct-x.bin', [], null, E, 80)).toBe('none');
  });
  it('another simulator’s earnings table is not coverage', () => {
    expect(gearCoverage([...base, { ...iron, simVersion: '2020-01-01-old' } as TableEntry], 'acct-x.bin', [], null, E, 80)).toBe('none');
  });
  it('with no TE given (unknown), the range is not checked', () => {
    expect(gearCoverage(all, 'acct-x.bin', [], null, E)).toBe('earnings');
  });
  it('useGearCoverage is worked out again when the save moves (a newer save of the same account), not once per player id (review of d59e43f74, 6 Dec 2026)', () => {
    const s = readFileSync(join(__dirname, '../composables/useGearCoverage.ts'), 'utf8');
    // The key is the account, the save's time and the TE the card reads: Iron at 103 then 104, or a gear change, redoes it.
    expect(s).toMatch(/const key = `\$\{id\}\|\$\{Math\.floor\(store\.currentTE\)\}\|\$\{approxTime\}`/);
    expect(s).toMatch(/doneFor === key/);
    expect(s).toMatch(/doneFor = key/);
    expect(s).not.toMatch(/doneFor === id/);
  });
  it('useGearCoverage passes the earnings table file and the TE into gearCoverage', () => {
    const s = readFileSync(join(__dirname, '../composables/useGearCoverage.ts'), 'utf8');
    expect(s).toMatch(/earningsTableFile\(/);
    expect(s).toMatch(/earningsKey\(stamp\??\.earnings\)/);
    expect(s).toMatch(/gearCoverage\(entries, own, gear, delivery, earnings, /);
  });
});

describe('.v2 names (an own or gear table of version 2 beside the version 1 one older pages read)', () => {
  const both: TableEntry[] = [
    { file: 'table-v2.bin', bonus: 128.71, k: 1, from: 120, simVersion: SIM_VERSION },
    { file: 'acct-own.bin', bonus: 126.4, k: 0.94, from: 138, simVersion: SIM_VERSION },
    { file: 'acct-own.v2.bin', bonus: 126.4, k: 0.94, from: 138, simVersion: SIM_VERSION },
    { file: 'gear-mine.bin', bonus: 121.6, k: 0.94, from: 120, aliases: ['gear-canon.bin'], simVersion: SIM_VERSION },
    { file: 'gear-mine.v2.bin', bonus: 121.6, k: 0.94, from: 120, aliases: ['gear-canon.v2.bin'], simVersion: SIM_VERSION },
    { file: 'gear-weak.bin', bonus: 115.28, k: 0.71, from: 120, simVersion: SIM_VERSION },
  ];
  const own = ['acct-own.v2.bin', 'acct-own.bin'];
  const gear = ['gear-canon.v2.bin', 'gear-mine.v2.bin', 'gear-canon.bin', 'gear-mine.bin'];

  it('the own table under its .v2 name when listed, else the plain one', () => {
    expect(prefetchPlan({ entries: both, own, gear, player: null, te: 150 })).toEqual(['acct-own.v2.bin']);
    const plainOnly = both.filter(e => e.file !== 'acct-own.v2.bin');
    expect(prefetchPlan({ entries: plainOnly, own, gear, player: null, te: 150 })).toEqual(['acct-own.bin']);
  });

  it('the gear table under its first .v2 name listed (file or alias), else a plain one', () => {
    expect(prefetchPlan({ entries: both, own: null, gear, player: null, te: 150 })).toEqual(['gear-canon.v2.bin', 'table-v2.bin']);
    const plainOnly = both.filter(e => !e.file.endsWith('.v2.bin') || e.file === 'table-v2.bin');
    expect(prefetchPlan({ entries: plainOnly, own: null, gear, player: null, te: 150 })).toEqual(['gear-canon.bin', 'table-v2.bin']);
  });

  it('the nearest tables: the .v2 file, never its plain twin', () => {
    expect(
      prefetchPlan({ entries: both, own: null, gear: ['gear-none.bin'], player: { bonus: 125, k: 0.9 }, te: 150 })
    ).toEqual(['table-v2.bin', 'acct-own.v2.bin', 'gear-weak.bin']);
  });

  it('gearCoverage: either own name, any gear name', () => {
    expect(gearCoverage(both, own, [])).toBe('own');
    expect(gearCoverage(both.filter(e => e.file !== 'acct-own.v2.bin'), own, [])).toBe('own');
    expect(gearCoverage(both, ['acct-x.v2.bin', 'acct-x.bin'], gear)).toBe('gear');
    expect(gearCoverage(both, ['acct-x.v2.bin', 'acct-x.bin'], ['gear-z.v2.bin', 'gear-z.bin'])).toBe('none');
  });
});

describe('prefetchPlan: a table built on their earnings set (Iron, 5 Dec 2026)', () => {
  const withEarnings: TableEntry[] = [
    ...entries,
    { file: 'gear-iron.v2.bin', bonus: 80.41, k: 0.9, from: 60, to: 303, aliases: ['gear-eiron.v2.bin'], simVersion: SIM_VERSION },
    { file: 'gear-lel.v2.bin', bonus: 128.71, k: 0.9437, from: 60, aliases: ['gear-dlel.v2.bin'], simVersion: SIM_VERSION },
  ];
  const player = { bonus: 80, k: 0.95 };
  it('the earnings table under its alias and the maxed one, before the delivery table: what the instant answer reads first', () => {
    expect(
      prefetchPlan({ entries: withEarnings, own: null, gear: null, delivery: 'gear-dlel.v2.bin', earnings: 'gear-eiron.v2.bin', player, te: 80 })
    ).toEqual(['gear-iron.v2.bin', 'table-v2.bin']);
  });
  it('names the entry’s file, never an alias: the chooser fetches the file name, so an alias would be warmed for nothing (review 6 Dec 2026, finding 6)', () => {
    const plan = prefetchPlan({ entries: withEarnings, own: null, gear: null, delivery: 'gear-dlel.v2.bin', earnings: 'gear-eiron.v2.bin', player, te: 80 });
    expect(plan).toEqual(['gear-iron.v2.bin', 'table-v2.bin']);
    expect(plan).not.toContain('gear-eiron.v2.bin');
    const d = prefetchPlan({ entries: withEarnings, own: null, gear: null, delivery: 'gear-dlel.v2.bin', player, te: 80 });
    expect(d).toEqual(['gear-lel.v2.bin', 'table-v2.bin']);
  });
  it('another player is not given it as the bracket neighbour below (review 6 Dec 2026, finding 5)', () => {
    const ironWeak = { file: 'gear-ironw.v2.bin', bonus: 80.41, k: 0.5, from: 60, to: 103, earnings: 'T4C-T4E-T4C-T3R', simVersion: SIM_VERSION } as TableEntry;
    expect(prefetchPlan({ entries: [...entries, ironWeak], own: null, gear: null, earnings: 'gear-ezzz.v2.bin', player: { bonus: 100, k: 0.6 }, te: 80 })).not.toContain('gear-ironw.v2.bin');
  });
  it('an own or exact gear table still comes first', () => {
    expect(
      prefetchPlan({ entries: withEarnings, own: null, gear: 'gear-mine.bin', earnings: 'gear-eiron.v2.bin', player, te: 130 })
    ).toEqual(['gear-mine.bin', 'table-v2.bin']);
  });
  it('above its last TE, or not listed: the delivery table, as before', () => {
    expect(
      prefetchPlan({ entries: withEarnings, own: null, gear: null, delivery: 'gear-dlel.v2.bin', earnings: 'gear-eiron.v2.bin', player, te: 350 })
    ).toEqual(['gear-lel.v2.bin', 'table-v2.bin']);
    expect(
      prefetchPlan({ entries: withEarnings, own: null, gear: null, delivery: 'gear-dlel.v2.bin', earnings: 'gear-ezzz.v2.bin', player, te: 80 })
    ).toEqual(['gear-lel.v2.bin', 'table-v2.bin']);
  });
});

describe('the composables pass the save\'s delivery-set table (QA batch 11, 24 Nov 2026)', () => {
  const src = (f: string) => readFileSync(join(__dirname, '../composables', f), 'utf8');
  it('useTablePrefetch: the delivery table file from the stamp, into prefetchPlan', () => {
    const s = src('useTablePrefetch.ts');
    expect(s).toMatch(/deliveryTableFile\(/);
    expect(s).toMatch(/deliveryKey\(stamp\??\.deliveryFull\)/);
    expect(s).toMatch(/prefetchPlan\(\{[^}]*\bdelivery\b/);
  });
  it('useGearCoverage: the same, into gearCoverage', () => {
    const s = src('useGearCoverage.ts');
    expect(s).toMatch(/deliveryTableFile\(/);
    expect(s).toMatch(/deliveryKey\(stamp\??\.deliveryFull\)/);
    expect(s).toMatch(/gearCoverage\(entries, own, gear, delivery(?:, earnings, te)?\)/);
  });
  it('useTablePrefetch: the earnings table file from the stamp, into prefetchPlan', () => {
    const s = src('useTablePrefetch.ts');
    expect(s).toMatch(/earningsTableFile\(/);
    expect(s).toMatch(/earningsKey\(stamp\??\.earnings\)/);
    expect(s).toMatch(/prefetchPlan\(\{[^}]*\bearnings\b/);
  });
});
