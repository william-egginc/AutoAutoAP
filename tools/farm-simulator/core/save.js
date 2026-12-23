/** A real save in, the simulator's state out; and back, laid over the same save so every field we don't model stays as the game wrote it. */
import { FIRST_EGG_ID } from './farm.js';
const HAB_NONE = 19;
const ID = /EI\d{16}/gi;
/** Names and IDs out, made-up ones in, before anything is stored. Co-op names are other players' typed text. */
export function scrub(b, id, name) {
  const maps = new Map(); let n = 0;
  const fake = s => { const k = s.toLowerCase(); if (!maps.has(k)) maps.set(k, `zz${(++n).toString(36).padStart(6, '0')}`); return maps.get(k); };
  const walk = x => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    for (const [k, v] of Object.entries(x)) {
      if (typeof v === 'string' && v) {
        if (k === 'coopIdentifier') x[k] = fake(v);
        else if (/^(userId|gameServicesId|pushUserId|deviceId|gameServicesIdScoped|eiUserId|deviceName|creatorName|userName|playerId|playerName|email|userEmail)$/i.test(k)) x[k] = '';
        else if (/EI\d{16}/i.test(v)) x[k] = v.replace(ID, id);
      } else if (k === 'reportedUuids') delete x[k]; else walk(v);
    }
  };
  walk(b);
  b.userName = name; b.eiUserId = id; delete b.mailState; delete b.mail;
  return b;
}
export function stateFromSave(b, { colleg, shipPointsOf }) {
  const f = (b.farms ?? []).find(x => x.eggType >= 50 && x.eggType <= 54);
  if (!f) throw Object.assign(new Error('This save has no virtue farm'), { refused: true });
  const v = b.virtue ?? {}, afx = v.afx ?? {}, db = b.artifactsDb?.virtueAfxDb ?? {}, five = a => [0, 1, 2, 3, 4].map(i => a?.[i] ?? 0);
  // The farm's numbers are as of its last step, which can be earlier than the save's own time.
  const saved = b.approxTime || b.settings?.lastBackupTime || f.lastStepTime, at = Math.min(saved, f.lastStepTime || saved) * 1000;
  const fuels = five((afx.tankFuels ?? []).slice(20, 25)), limits = (afx.tankLimits ?? []).slice(20, 25);
  const epic = Object.fromEntries((b.game?.epicResearch ?? []).map(r => [r.id, r.level ?? 0]));
  const missions = (b.artifactsDb?.missionInfos ?? []).filter(m => m.type === 1).map((m, i) => ({
    key: m.identifier || `save-${i}`, ship: m.ship ?? 0, duration: m.durationType ?? 0, stars: m.level ?? 0, target: m.targetArtifact ?? 10000, capacity: m.capacity ?? 0,
    seconds: m.durationSeconds ?? 0, launched: (m.startTimeDerived ?? 0) * 1000, lands: at + (m.secondsRemaining ?? 0) * 1000,
  }));
  return {
    at, egg: f.eggType - FIRST_EGG_ID, pop: f.habPopulation?.length ? f.habPopulation.reduce((a, c) => a + (c || 0), 0) : (f.numChickens ?? 0),
    cash: f.unclaimedCash || Math.max(0, (f.cashEarned ?? 0) - (f.cashSpent ?? 0)), cashEarned: f.cashEarned ?? 0, cashSpent: f.cashSpent ?? 0, farmEggs: f.eggsLaid ?? 0,
    delivered: five(v.eggsDelivered), claimed: five(v.eovEarned), shifts: v.shiftCount ?? 0, soulEggs: b.game?.soulEggsD ?? 0,
    research: Object.fromEntries((f.commonResearch ?? []).map(r => [r.id, r.level ?? 0]).filter(r => r[1] > 0)), epic, colleg,
    habs: [0, 1, 2, 3].map(i => (f.habs?.[i] === undefined || f.habs[i] === HAB_NONE ? null : f.habs[i])),
    vehicles: (f.vehicles ?? []).map((id, i) => ({ id, cars: f.trainLength?.[i] || 1 })), silos: f.silosOwned || 1,
    fuel: fuels, tankLevel: b.artifacts?.tankLevel ?? 0, limits: [0, 1, 2, 3, 4].map(i => limits[i] ?? 0), share: afx.flowPercentageArtifacts ?? 1, filling: !!afx.tankFillingEnabled,
    items: structuredClone(db.inventoryItems ?? []), slots: [0, 1, 2, 3].map(i => { const x = db.activeArtifacts?.slots?.[i]; return x?.occupied ? x.itemId : null; }),
    missions, shipPoints: shipPointsOf(b), pro: b.game?.permitLevel === 1,
    events: { sale: 'auto', boost: 'auto', habSale: 'off', vehicleSale: 'off', capacity: 'off' }, doubler: true, strict: true, freeBuys: false,
  };
}
export function saveFromState(template, s, rates) {
  const b = structuredClone(template), sec = s.at / 1000;
  const f = b.farms.find(x => x.eggType >= 50 && x.eggType <= 54);
  b.approxTime = sec; b.settings = { ...b.settings, lastBackupTime: sec };
  const share = s.pop / Math.max(1, rates.habTotal);
  Object.assign(f, {
    eggType: FIRST_EGG_ID + s.egg, numChickens: s.pop, habPopulation: rates.habSpace.map(c => c * share), habs: s.habs.map(h => h ?? HAB_NONE),
    unclaimedCash: 0, cashEarned: s.cash + s.cashSpent, cashSpent: s.cashSpent, eggsLaid: s.farmEggs, eggsShipped: s.farmEggs, eggsPaidFor: s.farmEggs, silosOwned: s.silos, lastStepTime: sec,
    vehicles: s.vehicles.map(v => v.id).filter(v => v !== null), trainLength: s.vehicles.filter(v => v.id !== null).map(v => v.cars), commonResearch: Object.entries(s.research).map(([id, level]) => ({ id, level })),
  });
  const pad = (a, five) => { const x = Array.from({ length: 25 }, (_, i) => a?.[i] ?? 0); five.forEach((v, i) => (x[20 + i] = v)); return x; };
  b.virtue = { ...b.virtue, shiftCount: s.shifts, eovEarned: [...s.claimed], eggsDelivered: [...s.delivered],
    afx: { ...b.virtue?.afx, tankFuels: pad(b.virtue?.afx?.tankFuels, s.fuel), tankLimits: pad(b.virtue?.afx?.tankLimits, s.limits), flowPercentageArtifacts: s.share, tankFillingEnabled: s.filling } };
  b.game = { ...b.game, soulEggsD: s.soulEggs, permitLevel: s.pro ? 1 : 0, epicResearch: Object.entries(s.epic).map(([id, level]) => ({ id, level })) };
  b.artifacts = { ...b.artifacts, tankLevel: s.tankLevel };
  const db = (b.artifactsDb = { ...b.artifactsDb });
  db.virtueAfxDb = { ...db.virtueAfxDb, inventoryItems: s.items, activeArtifacts: { slots: s.slots.map(id => (id ? { occupied: true, itemId: id } : { occupied: false })) } };
  db.missionInfos = [...(db.missionInfos ?? []).filter(m => m.type !== 1), ...s.missions.map(m => ({
    ship: m.ship, status: 10, durationType: m.duration, level: m.stars, capacity: m.capacity, targetArtifact: m.target, durationSeconds: m.seconds, secondsRemaining: (m.lands - s.at) / 1000,
    startTimeDerived: m.launched / 1000, identifier: m.key, type: 1 }))];
  return b;
}
