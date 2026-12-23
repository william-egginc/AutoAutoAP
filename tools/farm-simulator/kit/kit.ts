/** Lists and the save format, from the planner's own source. DATA ONLY: no rate, price or time formula is taken from it (core/ has its own),
 *  so the simulator can disagree with the planner. Built by `sh build-kit.sh` to build/kit.js. */
import { ei } from 'lib';
import researches from 'lib/researches.json';
import { habTypes } from 'lib/farm/hab_space';
import { vehicleTypes } from 'lib/farm/shipping_capacity';
import { HYPERLOOP_CAR_VIRTUE_COSTS } from '@/lib/vehicles';
import { TE_BREAKPOINTS } from '@/lib/truthEggs';
import { artifactOptions, stoneOptions } from '@planner/lib/artifacts/data';
import { allPossibleTiers } from 'lib/artifacts/data';
import { colleggtibleDefs, getColleggtibleTiers } from 'lib/collegtibles';
import { allMissionTypes, virtueShipGemCosts, fuelTankSizes, shipLevelLaunchPointThresholds, newShipsConfig, spaceshipName, missionDurationTypeName } from 'lib/missions';
import { resolveColleggtibleContracts } from 'lib/contracts';
import { TIER_UNLOCK_THRESHOLDS } from 'lib/planners/calculations/commonResearch';

export const data = {
  researches,
  habs: habTypes.map(h => ({ id: h.id, name: h.name, space: h.baseHabSpace, cost: h.virtueCost })),
  vehicles: vehicleTypes.map(v => ({ id: v.id, name: v.name, perSecond: v.baseCapacity, cost: v.virtueCost })),
  trainCarCosts: HYPERLOOP_CAR_VIRTUE_COSTS,
  teBreakpoints: TE_BREAKPOINTS,
  artifacts: artifactOptions,
  stones: stoneOptions,
  tiers: allPossibleTiers.map(t => ({ afxId: t.afx_id, level: t.afx_level, family: t.family.id, tier: t.tier_number, name: t.name })),
  colleggtibles: colleggtibleDefs,
  tierUnlock: TIER_UNLOCK_THRESHOLDS,
  tankSizes: fuelTankSizes,
  missions: allMissionTypes.map(m => ({
    ship: m.shipType, duration: m.durationType, id: m.missionTypeId, shipName: spaceshipName(m.shipType), durationName: missionDurationTypeName(m.durationType),
    seconds: m.params.seconds, capacity: m.params.capacity, capacityBump: m.params.levelCapacityBump, ftl: m.isFTL, gems: virtueShipGemCosts[m.shipType],
    fuels: m.virtueFuels.map(f => ({ egg: f.egg as number, amount: f.amount })), thresholds: shipLevelLaunchPointThresholds(m.shipType),
  })),
};
const plain = { longs: Number, enums: Number, defaults: false, bytes: String } as const;
export const backupFromJson = (o: object) => ei.Backup.toObject(ei.Backup.fromObject(o), plain);
export const decodeReply = (b64: string) => {
  const r = ei.EggIncFirstContactResponse.decode(Buffer.from(b64, 'base64'));
  return r.backup ? ei.Backup.toObject(r.backup as ei.Backup, plain) : null;
};
export const encodeReply = (backup: object) =>
  Buffer.from(ei.EggIncFirstContactResponse.encode(ei.EggIncFirstContactResponse.fromObject({ backup })).finish()).toString('base64');
export const requestedId = (b64: string) => ei.EggIncFirstContactRequest.decode(Buffer.from(b64, 'base64')).eiUserId ?? '';
export const colleggtibleTiersOf = (backup: object) => {
  const b = ei.Backup.fromObject(backup);
  try { resolveColleggtibleContracts(b); } catch { /* an old save without the list */ }
  return getColleggtibleTiers(b);
};
export const shipLevelsOf = (backup: object) => {
  const b = ei.Backup.fromObject(backup);
  return newShipsConfig(b.game ?? undefined);
};
