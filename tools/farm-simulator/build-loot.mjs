// Carpet's drop counts (lib/mission-optimizer/data/loot.json, 84 MB) boiled down to build/loot.json: "ship-length-stars" -> target -> [[item, level, common, rare, epic, legendary], ...]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'; import { PLANNER as root } from './paths.mjs';
const out = {};
for (const m of JSON.parse(readFileSync(root + '/lib/mission-optimizer/data/loot.json', 'utf8')).missions)
  for (const l of m.levels) for (const t of l.targets) if (t.totalDrops > 0) ((out[`${m.afxShip}-${m.afxDurationType}-${l.level}`] ??= {})[t.targetAfxId] = t.items.map(i => [i.afxId, i.afxLevel, ...i.counts]));
mkdirSync(new URL('./build/', import.meta.url), { recursive: true }); writeFileSync(new URL('./build/loot.json', import.meta.url), JSON.stringify(out)); console.log(Object.keys(out).length, 'ship, length and star combinations');
