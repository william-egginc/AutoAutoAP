/** What the game page shows for a farm at a moment. Used by the game server, and by the film maker (auto/film.mjs), which has no server. */
import { data } from '../build/kit.js';
import { EGGS } from '../core/farm.js';
import { nextFlip } from '../core/events.js';
export function farmView(G, S, { now, clock, open = true, sync = { mode: 'always', fault: 'none' }, welcome = null, savedAt, log = [], from = '', checkpoints = [], saves = [] }) {
  const r = G.rates(S), boost = G.eventOn(S, 'boost', now) ? 2 : 1, lay = r.layEach * S.pop, pend = G.pending(S);
  const share = S.filling ? S.share : 0, room = share > 0 ? Math.min(S.limits[S.egg] * r.tank - S.fuel[S.egg], r.tank - S.fuel.reduce((a, b) => a + b, 0)) : 0, filling = room > 1e-6;
  const deliver = Math.min(lay * (filling ? 1 - share : 1), r.shipping);
  const next = data.teBreakpoints[G.passed(S.delivered[S.egg])];
  return {
    loaded: true, from, now, clock, open, sync, welcome, savedAt, eggs: EGGS, log: log.slice(0, 40),
    egg: S.egg, at: S.at, pop: S.pop, cash: S.cash, soulEggs: S.soulEggs, shifts: S.shifts, claimed: S.claimed, pending: pend, delivered: S.delivered, silos: S.silos,
    flags: { pro: S.pro, doubler: S.doubler, strict: S.strict, freeBuys: S.freeBuys }, events: Object.fromEntries(Object.keys(S.events).map(k => [k, { set: S.events[k], on: k === 'sale' || k === 'boost' ? G.eventOn(S, k, now) : S.events[k] === 'on' }])),
    nextFlip: { sale: nextFlip('sale', now), boost: nextFlip('boost', now) },
    rates: { ...r, lay, deliver, cashPerSecond: deliver * r.perEggOnline * boost, awayPerSecond: deliver * r.perEggOnline * r.awayFactor * boost, filling, fillLeft: filling && lay ? room / (lay * share) : null, nextTe: next && deliver ? (next - S.delivered[S.egg]) / deliver : null, limitedBy: lay > r.shipping ? 'shipping' : S.pop < r.habTotal ? 'chickens still growing' : 'laying' },
    research: G.common.map(x => ({ id: x.id, name: x.name, tier: x.tier, level: S.research[x.id] ?? 0, max: x.levels, what: x.description, price: (S.research[x.id] ?? 0) < x.levels ? G.price.research(S, x.id, now) : null, open: G.tierOpen(S, x.tier) })),
    tiers: data.tierUnlock.map((need, i) => ({ tier: i + 1, need, have: G.boughtUpTo(S, i) })),
    epic: data.researches.filter(x => x.type === 'epic').map(x => ({ id: x.id, name: x.name, level: S.epic[x.id] ?? 0, max: x.levels })),
    habs: S.habs.map((h, i) => ({ id: h, name: h === null ? null : data.habs[h].name, space: r.habSpace[i] })), habPrices: data.habs.map(h => ({ id: h.id, name: h.name, price: G.price.hab(S, h.id) })),
    vehicles: Array.from({ length: Math.max(r.fleet, S.vehicles.length) }, (_, i) => S.vehicles[i] ?? { id: null, cars: 1 }).map(v => ({ ...v, name: v.id === null ? null : data.vehicles[v.id].name, carPrice: v.id === 11 && v.cars < r.train ? G.price.car(S, v.cars) : null })),
    vehiclePrices: data.vehicles.map(v => ({ id: v.id, name: v.name, price: G.price.vehicle(S, v.id) })), siloPrice: G.price.silo(S) === Infinity ? null : G.price.silo(S), shiftPrice: G.price.shift(S),
    fuel: S.fuel, limits: S.limits, share: S.share, tankFilling: S.filling, tankLevel: S.tankLevel,
    items: S.items.map(i => { const t = G.tierOf(i.artifact.spec), a = t && G.artById[`${t.family}-${t.tier}-${i.artifact.spec.rarity ?? 0}`]; return { itemId: i.itemId, q: i.quantity ?? 1, label: a?.label ?? (t ? `T${t.tier} ${t.name}` : 'Unknown item'), effect: a?.effect ?? '', wearable: !!a, stones: (i.artifact.stones ?? []).map(q => { const x = G.tierOf(q); return x ? `${x.family.replace('-stone', '')} T${x.tier}` : '?'; }), family: t?.family }; }),
    slots: S.slots, lastLoot: S.lastLoot ?? null,
    missions: S.missions.map(m => ({ ...m, name: data.missions.find(x => x.ship === m.ship && x.duration === m.duration)?.shipName ?? 'Ship', landed: m.lands <= now })),
    ships: data.missions.filter(m => m.duration !== 3).map(m => ({ ship: m.ship, duration: m.duration, name: m.shipName, length: m.durationName, gems: m.gems, fuels: m.fuels.map(f => ({ egg: f.egg - 50, amount: f.amount })), stars: G.starsOf(S, m.ship) })),
    checkpoints, saves,
  };
}
