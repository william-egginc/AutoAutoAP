/**
 * THE "DUE NOW" BATCH (Jordan, 6 Dec 2026; notes/review-research-buying-2026-12-06.md option C): overdue unticked research
 * check-ins fold into one list. The block stops at the first overdue line that is not research (a shift, the prestige,
 * trains...): research after it is never pulled above it (a buy may be planned for a specific egg's visit).
 */
import { describe, expect, it } from 'vitest';
import { dueNow } from './buildUpDays';
import type { TrackerLine } from './buildUpTracker';

const NOW = 10_000;
let n = 0;
const research = (ci: number, at: number, parts: [string, string, number, number, boolean?][]): TrackerLine => ({
  key: `${at}:${n++}`,
  kind: 'research',
  at,
  time: '',
  text: `buy ${parts.map(p => `${p[1]} (${p[2]} → ${p[3]})`).join(', ')}`,
  tail: '',
  bold: false,
  granular: true,
  tickable: true,
  checkIn: ci,
  parts: parts.map(p => `${p[1]} (${p[2]} → ${p[3]})`),
  items: parts.map(p => ({ kind: 'research', id: p[0], level: p[3] })),
  ...(parts.some(p => p[4]) ? { tight: parts.map(p => !!p[4]) } : {}),
});
const shift = (ci: number, at: number): TrackerLine => ({ key: `${at}:s${n++}`, kind: 'shift', at, time: '', text: 'shift to Kindness', tail: '', bold: true, granular: false, tickable: true, checkIn: ci });
const names = (r: { research: { name: string }[] }) => r.research.map(x => x.name);

describe('dueNow', () => {
  it('two overdue research check-ins: one batch, each research merged to one range, in the game order', () => {
    const a = research(0, 100, [['improved_genetics', 'Improved Genetics', 9, 10], ['comfy_nests', 'Comfortable Nests', 10, 11]]);
    const b = research(1, 200, [['comfy_nests', 'Comfortable Nests', 11, 14]]);
    const d = dueNow([a, b], new Set(), NOW)!;
    expect(d.checkIns).toBe(2);
    expect(d.research.map(r => r.words)).toEqual(['Comfortable Nests (10 → 14)', 'Improved Genetics (9 → 10)']);
    expect(d.lines).toEqual([a, b]);
  });
  it('tight names first (tagged by the lines), then the game order', () => {
    const a = research(0, 100, [['comfy_nests', 'Comfortable Nests', 1, 2]]);
    const b = research(1, 200, [['improved_genetics', 'Improved Genetics', 1, 2, true]]);
    const d = dueNow([a, b], new Set(), NOW)!;
    expect(names(d)).toEqual(['Improved Genetics', 'Comfortable Nests']);
    expect(d.research.map(r => !!r.tight)).toEqual([true, false]);
  });
  it('a due shift between two overdue research check-ins ends the block: research after it stays where it is', () => {
    const a = research(0, 100, [['comfy_nests', 'Comfortable Nests', 1, 2]]);
    const b = research(1, 200, [['excitable_chickens', 'Excitable Chickens', 1, 2]]);
    const s = shift(2, 300);
    const c = research(3, 400, [['improved_genetics', 'Improved Genetics', 1, 2]]);
    const d = dueNow([a, b, s, c], new Set(), NOW)!;
    expect(d.lines).toEqual([a, b]);
    expect(names(d)).toEqual(['Comfortable Nests', 'Excitable Chickens']);
    expect(d.lines).not.toContain(c);
  });
  it('a shift first: nothing before it to fold, so no batch (and research after it is not pulled up)', () => {
    const a = research(0, 100, [['comfy_nests', 'Comfortable Nests', 1, 2]]);
    const s = shift(1, 150);
    const b = research(2, 200, [['excitable_chickens', 'Excitable Chickens', 1, 2]]);
    const c = research(3, 300, [['improved_genetics', 'Improved Genetics', 1, 2]]);
    expect(dueNow([a, s, b, c], new Set(), NOW)).toBeNull(); // only one research check-in before the shift
    expect(dueNow([s, a, b], new Set(), NOW)).toBeNull(); // the shift is first
  });
  it('a line the save has partly bought ends the block, like a non-research line (its bought names are not shown here)', () => {
    const a = research(0, 100, [['comfy_nests', 'Comfortable Nests', 1, 2]]);
    const b = research(1, 200, [['excitable_chickens', 'Excitable Chickens', 1, 2]]);
    const partial = research(2, 300, [['improved_genetics', 'Improved Genetics', 1, 2]]);
    const c = research(3, 400, [['lightweight_boxes', 'Lightweight Boxes', 1, 2]]);
    const d = dueNow([a, b, partial, c], new Set(), NOW, l => l === partial)!;
    expect(d.lines).toEqual([a, b]);
    expect(dueNow([partial, a, b], new Set(), NOW, l => l === partial)).toBeNull();
  });
  it('ticked lines and lines not yet due are not in it', () => {
    const a = research(0, 100, [['comfy_nests', 'Comfortable Nests', 1, 2]]);
    const b = research(1, 200, [['excitable_chickens', 'Excitable Chickens', 1, 2]]);
    const c = research(2, 300, [['improved_genetics', 'Improved Genetics', 1, 2]]);
    const later = research(3, NOW + 60, [['lightweight_boxes', 'Lightweight Boxes', 1, 2]]);
    const d = dueNow([a, b, c, later], new Set([a.key]), NOW)!;
    expect(d.lines).toEqual([b, c]);
    expect(dueNow([a, b, c, later], new Set([a.key, b.key]), NOW)).toBeNull(); // one left: just the next line
  });
});
