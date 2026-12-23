// THE WHOLE LOOP: game -> pretend server -> local site -> local collector, with time jumps. node test/loop.mjs
import { playwright } from '../paths.mjs';
const { chromium } = playwright();
const B = +(process.env.SIM_BASE ?? 4601), G = `http://127.0.0.1:${B}`, W = `http://127.0.0.1:${B + 1}`, C = `http://127.0.0.1:${B + 2}`;
const ok = (c, t) => { console.log(c ? '  ok   ' : '  FAIL ', t); if (!c) process.exitCode = 1; };
const post = (n, a) => fetch(`${G}/api/` + n, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }).then(r => r.json()), state = () => fetch(`${G}/api/state`).then(r => r.json()), counts = () => fetch(`${C}/__counts`).then(r => r.json());
const b = await chromium.launch({ channel: 'chrome' }), ctx = await b.newContext({ viewport: { width: 1280, height: 1000 } }), s = await ctx.newPage(), errs = [], out = new Set();
s.on('pageerror', e => errs.push(e.message)); ctx.on('request', r => { const h = new URL(r.url()).host; if (h && !h.startsWith('127.0.0.1')) out.add(h); });
const shot = n => s.screenshot({ path: `data/shots/${n}.png` }), text = () => s.innerText('body');
await post('sync', { mode: 'always', fault: 'none' }); await post('load', { file: (await state()).saves.find(x => x.startsWith('main-')) });
await s.goto(`${W}/ascension-planner/`); await s.waitForTimeout(2000);
for (let i = 0; i < 4 && await s.locator('[data-testid=tour-modal]').count(); i++) { const names = await s.locator('[data-testid=tour-modal] button').allInnerTexts(); if (!i) console.log('tour buttons:', names.join(' / ')); const k = names.findIndex(n => /skip|close|not now|no thanks|later|start using/i.test(n)); if (k >= 0) await s.locator('[data-testid=tour-modal] button').nth(k).click(); else await s.keyboard.press('Escape'); await s.waitForTimeout(500); }
const input = s.locator('input[type=text], input:not([type])').first(); await input.click(); await s.waitForTimeout(300); await input.pressSequentially('EI1234567890123456', { delay: 15 }); await s.getByRole('button', { name: 'Load Player Data' }).click(); await s.waitForTimeout(5000);
let t = await text(); ok(/SimTester/.test(t) && /Your save is from/.test(t), 'the site loaded the simulator farm'); await shot('loop-1-loaded');
for (const n of [/^(Skip|Close|Not now|No thanks|Got it|Later)/i]) for (const x of await s.getByRole('button', { name: n }).all()) await x.click({ timeout: 800 }).catch(() => {});
await s.goto(`${W}/ascension-planner/#/auto/my-runs`); await s.waitForTimeout(2500); await shot('loop-2-myruns');
await s.goto(`${W}/ascension-planner/#/auto/fastest`); await s.waitForTimeout(9000); await shot('loop-3-fastest'); t = await text();
console.log(t.slice(t.indexOf('Instant'), t.indexOf('Instant') + 700).replace(/\n+/g, ' | '));
console.log('collector so far:', JSON.stringify(await counts()));
await post('act', { do: 'shift', egg: 'kindness' }); await post('warp', { hours: 20 }); const g = await state();
await s.reload(); await s.waitForTimeout(6000); t = await text(); await shot('loop-4-after-20h');
const d = await s.evaluate(() => new Date().toLocaleString('en-US')); ok(Math.abs(new Date(d) - g.now) < 20000, `site clock after the jump: ${d}`);
console.log(t.slice(0, 400).replace(/\n+/g, ' | ')); console.log('collector now:', JSON.stringify(await counts())); console.log('outside addresses asked for:', [...out].join(', ') || 'none'); console.log('page errors:', errs.length, [...new Set(errs)].slice(0, 5)); await b.close();
