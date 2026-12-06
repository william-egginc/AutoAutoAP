/**
 * A TIGHT WARNING IS ONLY TRUE UNTIL THE SALE ENDS (QA on r1014-int 03af1b78e, 6 Dec 2026).
 * At Sat 10:10 AM (sale over at 10:00) the page still said "the sale ends at 10:00 AM", tagged names "(Before the sale ends)" and
 * showed the date note. Once now is at or past the sale's end nothing tight is shown: the lines are ordinary buys in game order,
 * in Due now and in the day lines alike.
 */
import { describe, expect, it } from 'vitest';
import { buildUpTracker, settleTight, tightTail } from './buildUpTracker';
import { dueNow } from './buildUpDays';
import { HOURS, mt, ZONE } from './buildUpTracker.fixture';
import { SALE_TIGHT_MARK } from './buildUpWords';
import type { BuildUpAction } from '@/search/buildUpActions';

const buy = (t: number, id: string, label: string, from: number, level: number): BuildUpAction => ({ t, kind: 'research', label, id, fromLevel: from, level, cost: 1e40 });
const END = mt(11, 7, 10, 0);
const T = mt(11, 7, 9, 50);
const plan = (): BuildUpAction[] => [
  { t: mt(11, 6, 10, 0), kind: 'event', label: 'research sale', id: 'research', on: true },
  buy(T, 'timeline_diversion', 'Timeline Diversion', 24, 36),
  buy(T, 'dark_containment', 'Dark Containment', 17, 22),
  { t: END, kind: 'event', label: 'research sale', id: 'research', on: false },
];
const result = () => buildUpTracker({ actions: plan(), zone: ZONE, hours: HOURS, siloSeconds: 97200, startSilos: 9, startEgg: 'curiosity', now: mt(11, 6, 10, 0) });

describe('settleTight', () => {
  it('leaves a result alone while the sale is still on (same object)', () => {
    const r = result();
    expect(r.lines.some(l => l.tight?.length)).toBe(true);
    expect(settleTight(r, END - 1)).toBe(r);
  });
  it('after the sale ends: no tag, no tight flags, no warning line, no date-note trigger', () => {
    const s = settleTight(result(), END + 600);
    expect(s.lines.some(l => l.tight?.length)).toBe(false);
    expect(s.lines.some(l => l.text.includes(SALE_TIGHT_MARK) || l.parts?.some(p => p.includes(SALE_TIGHT_MARK)))).toBe(false);
    expect(s.lines.some(l => /tight/i.test(l.text))).toBe(false);
    expect(s.days.flatMap(d => d.lines).some(l => /tight/i.test(l.text) || l.tight?.length)).toBe(false);
    expect(s.lines.every(l => !tightTail(l))).toBe(true);
  });
  it('puts the names back in game order', () => {
    const s = settleTight(result(), END + 600);
    const line = s.lines.find(l => l.kind === 'research')!;
    const before = result().lines.find(l => l.kind === 'research')!;
    expect([...(line.items ?? [])].map(i => (i as { id: string }).id).sort()).toEqual([...(before.items ?? [])].map(i => (i as { id: string }).id).sort());
    expect(line.parts!.length).toBe(before.parts!.length);
    expect(line.text).toBe(`buy ${line.parts!.join(', ')}`);
  });
  it('Due now applies the same rule: no tight names once settled', () => {
    const r = result();
    const live = dueNow(r.lines, new Set(), END - 1);
    const settled = dueNow(settleTight(r, END + 600).lines, new Set(), END + 600);
    if (live) expect(live.research.some(x => x.tight)).toBe(true);
    if (settled) expect(settled.research.some(x => x.tight)).toBe(false);
  });
});
