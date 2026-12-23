/**
 * THE PRIVATE LINK TO A PHONE. Listens on the home network (port 4610) and lets in only a device that holds the pairing key (TLS with a pre-shared key; no certificate, nothing on the internet).
 * A connection first says which of the simulator's three ports it wants ("4601\n"), then bytes pass both ways. The phone app does the same on its side, so the pages think they run on the phone.
 * The pairing code is shown by the game page on this Mac only (server/sim.mjs reads data/link.json). `node link/serve.mjs --new-key` forgets every paired phone.
 */
import tls from 'node:tls'; import net from 'node:net'; import { networkInterfaces, hostname } from 'node:os'; import { randomBytes } from 'node:crypto'; import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'; import { spawn } from 'node:child_process'; import { SIM_HOME } from '../paths.mjs';
const DATA = process.env.SIM_DATA ?? SIM_HOME + 'data/', FILE = DATA + 'link.json', PORT = +(process.env.LINK_PORT ?? 4610), BASE = +(process.env.SIM_BASE ?? 4601), ID = 'farm'; mkdirSync(DATA, { recursive: true });
let keep = existsSync(FILE) && !process.argv.includes('--new-key') ? JSON.parse(readFileSync(FILE, 'utf8')) : { key: randomBytes(32).toString('base64url') };
// Home network addresses only: never a public one.
const home = () => Object.entries(networkInterfaces()).filter(([n]) => /^en\d/.test(n)).flatMap(([, l]) => l).filter(a => a.family === 'IPv4' && !a.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)).map(a => a.address);
const address = process.env.LINK_HOST ?? home()[0]; if (!address) { console.error('No home network address found: is wifi on?'); process.exit(1); }
writeFileSync(FILE, JSON.stringify({ key: keep.key, address, name: hostname().replace(/\.local$/, '') + '.local', port: PORT })); chmodSync(FILE, 0o600);
// The pairing code, a picture the game page shows.
const L = JSON.parse(readFileSync(FILE, 'utf8')), PIC = DATA + 'link-qr.png'; spawn('swift', [SIM_HOME + 'link/qr.swift', `farmsim://pair?h=${L.address}&n=${L.name}&p=${L.port}&k=${L.key}`, PIC], { stdio: 'ignore' }).on('error', () => console.log('No pairing picture: swift is needed for it')).on('close', () => { if (existsSync(PIC)) chmodSync(PIC, 0o600); });
const key = Buffer.from(keep.key, 'base64url'); let open = 0;
const server = tls.createServer({ minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', ciphers: 'PSK-AES128-GCM-SHA256:PSK-AES256-GCM-SHA384', pskCallback: (_, id) => (id === ID ? key : null), handshakeTimeout: 8000 }, s => {
  if (open >= 200) return s.destroy(); open++; s.on('close', () => open--); s.on('error', () => {}); s.setTimeout(15000, () => s.destroy()); let head = Buffer.alloc(0);
  const first = d => { head = Buffer.concat([head, d]); const n = head.indexOf(10); if (n < 0) { if (head.length > 8) s.destroy(); return; }
    s.off('data', first); s.pause(); const want = +head.subarray(0, n).toString(); if (![4601, 4602, 4603].includes(want)) return s.destroy(); s.setTimeout(0);
    const to = net.connect({ host: '127.0.0.1', port: BASE + (want - 4601) }, () => { const rest = head.subarray(n + 1); if (rest.length) to.write(rest); s.pipe(to); to.pipe(s); s.resume(); }); to.on('error', () => s.destroy()); s.on('close', () => to.destroy()); to.on('close', () => s.destroy()); };
  s.on('data', first);
});
server.on('tlsClientError', e => { if (process.env.LINK_DEBUG) console.log('refused:', e.code, e.message.slice(0, 160)); }); server.on('error', e => { console.error(e.message); process.exit(1); });
server.listen(PORT, address, () => console.log(`Phone link: ${address}:${PORT} (paired devices only)`));
