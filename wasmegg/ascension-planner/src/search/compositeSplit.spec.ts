/**
 * A delivery chain's split is the link's last TE (6 Dec 2026, the guarded walk): the composite of a delivery url reads the low
 * table up to `split - 1` even when its file goes on (a link cut where an exact table takes over); the two-table gear
 * composite still reads the low file to its own end (a full gear table reaches past the split).
 */
import { describe, expect, it } from 'vitest';
import { compositeTable, type Table } from './precomputedTable';

const table = (name: string, from: number, to: number): Table =>
  ({
    header: { from, to, version: 2, k3: {} } as Table['header'],
    lookup: (te: number) => (te >= from && te <= to ? ([{ sales: 1, name }] as never) : null),
  }) as Table;
const at = (t: Table, te: number) => (t.lookup(te, 0) as unknown as { name: string }[] | null)?.[0]?.name ?? null;

describe('compositeTable split', () => {
  const low = table('low', 75, 339);
  const high = table('high', 120, 339);
  it('as before: the low table is read to its own last TE, whatever the split', () => {
    const c = compositeTable(low, high, 120, 1);
    expect(at(c, 130)).toBe('low');
    expect(c.header.gearTo).toBe(339);
  });
  it('strict (a delivery chain): the low table stops at split - 1, the high one takes over at the split', () => {
    const c = compositeTable(low, high, 120, 1, undefined, true);
    expect(at(c, 119)).toBe('low');
    expect(at(c, 120)).toBe('high');
    expect(c.header.gearTo).toBe(119);
  });
  it('strict with a split past the low table\'s end: the low table\'s own end still wins', () => {
    const c = compositeTable(table('low', 75, 149), high, 200, 1, undefined, true);
    expect(at(c, 149)).toBe('low');
    expect(c.header.gearTo).toBe(149);
  });
});
