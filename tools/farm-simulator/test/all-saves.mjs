// Every stored save: load it, read it back the way the site does, and look for names or IDs that got through. Counts only.
import { decodeReply } from '../build/kit.js'; import { readFileSync } from 'node:fs'; import { SAVES } from '../paths.mjs';
const post = (n, a) => fetch('http://127.0.0.1:4601/api/' + n, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }).then(r => r.json()), G = 'http://127.0.0.1:4601';
let good = 0, noFarm = 0, leaks = 0, drift = 0; const bad = [];
await post('speed', { speed: 0 });
for (const f of (await (await fetch(G + '/api/state')).json()).saves) {
  const r = await post('load', { file: f }); if (!r.ok) { /no virtue farm/.test(r.error) ? noFarm++ : bad.push(r.error); continue; }
  const raw = JSON.parse(readFileSync(SAVES + f, 'utf8')), secret = [raw.userName, raw.eiUserId, raw.userId, raw.deviceId, raw.gameServicesId, raw.pushUserId].filter(x => typeof x === 'string' && x.length > 3);
  const text = await (await fetch(G + '/?url=https://www.auxbrain.com/ei/bot_first_contact', { method: 'POST', body: 'data=' })).text(), b = decodeReply(text), s = JSON.stringify(b);
  if (secret.some(x => s.includes(x))) leaks++; const was = raw.virtue.eggsDelivered.map(Number); if (b.virtue.eggsDelivered.some((x, i) => Math.abs(x - was[i]) > was[i] * 1e-9)) drift++; good++;
}
console.log({ loaded: good, noVirtueFarm: noFarm, namesOrIdsLeft: leaks, eggCountsChanged: drift, errors: bad.length }, [...new Set(bad)]);
