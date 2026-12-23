// Plays on the game page and reads the local site in headless Chrome. node test/browser.mjs   (needs sim.sh start; uses the farm that is loaded)
import { playwright } from '../paths.mjs';
const { chromium } = playwright();
const b = await chromium.launch({ channel: 'chrome' }), ctx = await b.newContext({ viewport: { width: 1280, height: 950 } }), out = new Set(), errs = [];
const ok = (c, t) => console.log(c ? '  ok   ' : '  FAIL ', t);
const post = (n, a) => fetch('http://127.0.0.1:4601/api/' + n, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }).then(r => r.json());
const state = () => fetch('http://127.0.0.1:4601/api/state').then(r => r.json()), shot = (p, n) => p.screenshot({ path: `data/shots/${n}.png` });
ctx.on('request', r => { const h = new URL(r.url()).host; if (h && !h.startsWith('127.0.0.1')) out.add(h); });
const saves = (await state()).saves, main = saves.find(s => s.startsWith('main-'));
const g = await ctx.newPage(); g.on('pageerror', e => errs.push('game: ' + e.message));
await g.goto('http://127.0.0.1:4601/'); await g.waitForSelector('button');
await post('sync', { mode: 'always', fault: 'none' }); await post('load', { file: main }); await post('speed', { speed: 1 });
await g.waitForSelector('[data-tab=research]'); await g.waitForTimeout(1200); await shot(g, 'game-farm');
for (const t of ['research', 'habs', 'vehicles', 'silos', 'artifacts', 'ships', 'events', 'edit', 'saves', 'log']) { await g.click(`[data-tab=${t}]`); await g.waitForTimeout(150); ok((await g.innerText('#panel')).length > 20, `game tab: ${t}`); if (['research', 'ships', 'artifacts', 'edit'].includes(t)) await shot(g, 'game-' + t); }
await post('act', { do: 'prestige', egg: 'curiosity' }); await post('act', { do: 'edit', cash: 1e12 }); await g.click('[data-tab=research]'); await g.click('[data-tier="1"]'); await g.waitForTimeout(300);
await g.click('[data-hold=comfy_nests]'); await g.waitForTimeout(500); const one = (await state()).research[0].level; ok(one === 1, `a tap buys one level (${one})`);
const box = await g.locator('[data-hold=nutritional_sup]').boundingBox(); await g.mouse.move(box.x + 10, box.y + 10); await g.mouse.down(); await g.waitForTimeout(1100); await g.mouse.up(); await g.waitForTimeout(500); const many = (await state()).research[1].level; ok(many > 5, `holding buys many (${many})`);
await g.click('[data-tab=farm]'); await g.waitForTimeout(300); await shot(g, 'game-after-prestige');
await post('load', { file: main });
const s = await ctx.newPage(); s.on('pageerror', e => errs.push('site: ' + e.message)); s.on('console', m => { if (m.type() === 'error') errs.push('site console: ' + m.text().slice(0, 200)); });
await s.goto('http://127.0.0.1:4602/ascension-planner/'); await s.waitForTimeout(2500);
const drift = await s.evaluate(async () => Math.abs(Date.now() - (await (await fetch('http://127.0.0.1:4601/api/state')).json()).now)); ok(drift < 1500, `the site's clock is the simulator's (${Math.round(drift)} ms apart)`);
await shot(s, 'site-first'); console.log((await s.innerText('body')).slice(0, 500).replace(/\n+/g, ' | '));
console.log('asked for outside addresses:', [...out].join(', ') || 'none'); console.log('errors:', errs.length); for (const e of [...new Set(errs)].slice(0, 12)) console.log('  ', e);
await b.close();
