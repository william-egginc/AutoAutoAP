// What the site says when the pretend server misbehaves. node test/faults.mjs
import { playwright } from '../paths.mjs';
const { chromium } = playwright();
const post = (n, a) => fetch('http://127.0.0.1:4601/api/' + n, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }).then(r => r.json());
const b = await chromium.launch({ channel: 'chrome' }); await post('speed', { speed: 1 });
for (const f of ['down', 'unknown-player', 'garbage', 'none']) {
  await post('sync', { fault: f }); const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); await p.goto('http://127.0.0.1:4602/ascension-planner/'); await p.waitForTimeout(1800);
  await p.locator('[data-testid=tour-modal] button', { hasText: 'Skip' }).click().catch(() => {}); await p.waitForTimeout(400); const i = p.locator('#playerId'); await i.click(); await p.waitForTimeout(200); await i.pressSequentially('EI1234567890123456'); await p.getByRole('button', { name: 'Load Player Data' }).click(); await p.waitForTimeout(4000);
  const t = (await p.innerText('main, body')).split('\n').filter(l => /couldn|can't|not found|unreach|try again|no save|SimTester|error/i.test(l)).slice(0, 3); console.log(f.padEnd(15), '->', t.join(' | ').slice(0, 260)); await p.context().close();
}
await post('sync', { fault: 'none' }); await b.close();
