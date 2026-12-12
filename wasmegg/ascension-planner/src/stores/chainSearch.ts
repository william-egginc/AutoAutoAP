/**
 * Drives a chain search from the browser: gathers the Pinia-resolved inputs, owns the worker pool,
 * runs the driver, and keeps the live progress the UI renders.
 *
 * WHY THE STORE OWNS THE POOL. useResearchCalcWorker.ts ties its worker to a component via
 * `onUnmounted`, which is right for a computation that only matters while a tab is open. A chain
 * search runs for HOURS; its lifetime belongs to the run, not to whichever component happens to be
 * mounted. So the pool is created in `start()` and terminated in `stop()`/on completion, and the
 * component below it is free to unmount and remount without disturbing anything.
 *
 * ALL PINIA READS HAPPEN HERE, ON THE MAIN THREAD, ONCE. `getSimulationContext()` and
 * `createBaseEngineState(null)` (engine/adapter.ts) throw immediately outside a Pinia context, which
 * a worker never has — the same split researchCalc.worker.ts documents. Everything the simulation
 * itself calls is already Pinia-free.
 */
import { humilityShipsOn, humilityStayOn } from '@/lib/sendShipsSetting';
import { shipsKeyParts, shipsStayInputs } from '@/lib/humilityShipsWire';
import { useHumilityMissionsStore } from './humilityMissions';
import { farmAgeOf } from '@/lib/farmFacts';
import { plainError } from '@/lib/plainError';
import { TARGET_TE_WORDS } from '@/lib/targetTeWords';
import { markProvisionalDone, stillOpen } from '@/search/doneProvisional';
import { defineStore } from 'pinia';
import { computed, markRaw, ref, shallowRef, toRaw, watch } from 'vue';
import { deadlineTableRows, fastestTableRows, xlsxRowCap } from '@/utils/xlsxRows';
import { CHART_AUTO_LIMIT, addToHeat, createHeat, heatSnapshot, type HeatSnapshot } from '@/lib/chartThin';
import { getSimulationContext, createBaseEngineState } from 'lib/planners/engine/adapter';
import { getLocalTimestampInTimezone } from 'lib/planners/events';
import { hashID } from '@/lib/storage/db';
import { answerIdentity, collapseSavedAnswers } from '@/lib/savedAnswerIdentity';
import { accountHash, accountHashNow } from '@/lib/accountHash';
import {
  isDefaultSetup,
  isSetupTarget,
  mergeSetup,
  readSetup,
  removeSetup,
  setupDefaults,
  setupKey,
  writeSetup,
  type RememberedSetup,
  type SetupGroup,
  type SetupValues,
} from '@/lib/setupMemory';
import { isKnownZone, type SetupNow } from '@/lib/prefsCloud';
import { clampPin, plannedCountChecks, runChainSearch, type CacheEntry } from '@/search/driver';
import { findStartingChain, planCoarseGrid } from '@/search/coarse';
import { teByEggFor } from '@/search/teByEgg';
import { lastTECostFrom } from '@/search/oneMoreTE';
import { createChainSearchPool, WorkerLostError, type ChainSearchPool, type PoolFault } from '@/search/pool';
import { probeLimit } from '@/search/instantIntegrity';
import type { BuildParams } from '@/search/precomputedLeg';
import type { BuildUpTailsResult } from '@/search/instantFirstLegs';
import { contention, sweepSeconds, timeWeightedWorkers, workerSecondsFromRate, workerSecondsPerChain } from '@/search/speed';
import { addChainSample, sweepTimeLeft, type SweepTimeLeft } from '@/search/sweepEstimate';
import { smartTimeLeft } from '@/lib/smartTimeLeft';
import {
  DEFAULT_SHARES,
  loadTypicalShares,
  noteTypicalShare,
  typicalCount,
  typicalTotal,
  type TypicalShares,
} from '@/lib/fastTypical';
import { PAUSE_GAP_MS, RATE_BEAT_MS, spansPause } from '@/lib/ratePause';
import { createStickyDealer } from '@/search/stickyDealer';
import {
  DEFAULT_WORKER_CAP,
  defaultWorkerCount,
  hardwareThreads,
  maxPoolSize,
  clampPoolSize,
  targetWorkerCount,
  workersForBatch,
} from '@/search/batch';
import { describeRunError, sentence } from '@/utils/errors';
import { TYPED_TE_NOT_RANKED, TYPED_TE_NOT_RANKED_SHORT, typedTeNoted } from '@/lib/saveOnlineWords';
import { loadChainBenchmark, saveChainBenchmark } from '@/lib/chainBenchmarkCache';
import { patchAutoPlannerSchedule } from '@/lib/autoPlannerFormCache';
import { cteFromColleggtibles, cteFromLabUpgrade, multiplierToTE } from 'lib/virtue';
// Static, and from its own module. `await import('lib')` here (85defedf) made the whole lib barrel a
// real runtime module in the production build: rolldown put lib/index.ts in a shared chunk that
// re-exports lib/farm/shipping_capacity.ts from the shippingCapacity chunk, while that chunk takes
// `allResearches` from the barrel's chunk. Two chunks importing each other: the page evaluated
// shippingCapacity first, `allResearches` was still undefined, and it hung on "Loading application".
import { resolveColleggtibleContracts } from 'lib/contracts';
import { DEFAULT_EFFORT, EFFORT, estimateChains, estimateOtherCountChains } from '@/search/effort';
import { completedStageWords, stageWords } from '@/lib/stageWords';
import {
  buildCheckpoint,
  clearCheckpoint,
  fingerprintChanges,
  fingerprintSettings,
  lockedChanges,
  settingsChanges,
  fingerprintPlanStart,
  fingerprintRun,
  withPlanStart,
  loadAnyCheckpoint,
  loadCheckpoint,
  listInterrupted,
  restoreInterrupted,
  discardInterrupted,
  restoreEntries,
  saveCheckpoint,
  setCheckpointQueue,
  queueNext,
  readSweepQueue,
  checkpointLimits,
  type SearchCheckpoint,
  type SweepQueueChain,
  type SweepQueueRecord,
} from '@/search/persistence';
import {
  buildChainsCsv,
  buildDeadlineCsv,
  chainsCsvChunks,
  chainsCsvChunksFull,
  deadlineCsvChunks,
  deadlineCsvChunksFull,
  pricedDeltaChunks,
  DEADLINE_LEG_ROUTES,
  type CsvMeta,
  describeLoadoutSlots,
  describeVirtueInventory,
  formatInZone,
  virtueInventory,
  type InventoryCount,
} from '@/search/csv';
import { showDateTime, showDay } from '@/lib/displayTime';
import { type ShortlistRow } from '@/search/shortlist';
import { buildView, type ViewId } from '@/search/views';
import { lightResultKey, type LightResult } from '@/search/lightResult';
import { deadlineSearched, lightSearched, nearbySearched, searchedText, sweepSearched } from '@/search/searched';
import {
  appBuildId,
  bestPerFamily,
  asProvisional,
  BEST_SO_FAR_GAP_MS,
  buildSubmission,
  cleanNote,
  duplicateMessage,
  quarantineAwareUrl,
  quarantineMessage,
  keepVirtueArtifacts,
  levelOf,
  scrubIdentifiers,
  isNamed,
  cleanNickname,
  submissionFilename,
  validateSubmission,
  summariseProof,
  provisionalProgress,
  readProvisionalRow,
  tooManySubmissionsMessage,
  type ProvisionalRow,
  type Recheck,
  type SearchSpace,
  type RunCost,
  type Submission,
  type SweepTag,
} from '@/search/submission';
import {
  startProvenanceOf,
  startWaitOf,
  type PlanStartSource,
  type StartProvenance,
  type StartWait,
} from '@/search/startProvenance';
import { backupSecondsOf } from '@/lib/saveFreshness';
import {
  keepSaveStart,
  saveStartFor,
  startInputsOf,
  storesHoldPlan,
  PLAN_NOT_SAVE,
  type SaveStart,
} from '@/search/saveStart';
import { currentPlans, recheckChains, type RecheckRun } from '@/search/rechecks';
import { accountKeyOf, type BoardRow, type Plan } from '@/lib/leaderboardRank';
import { describeAvailability, isConstrained, nextAvailable, type Availability } from '@/search/availability';
import { availabilityKey, maskOfWindow, validBlocked } from '@/search/availabilitySchedule';
import {
  MAX_LAST_STOP,
  runDeadlineSearch,
  type DeadlineProgress,
  type DeadlineRoute,
  type PricedRoutes,
} from '@/search/deadline';
import * as blackBox from '@/search/blackBox';
import * as runTimeline from '@/search/runTimeline';
import { detectBrowser } from '@/lib/browserHelp';
import {
  aboutIn,
  autoDecision,
  autoStatusLine,
  bestLabel,
  progressKey,
  type AutoInput,
  type AutoRefusal,
} from '@/search/bestSoFarAuto';
import {
  csvNote,
  csvSettled,
  GzipStopped,
  gzipChunksCapped,
  PROGRESS_CSV_TIMEOUT_MS,
  progressDetail,
  PROGRESS_CSV_LIMIT_BYTES,
  CSV_PART_BYTES,
  sizeLabel,
  uploadCsv,
  type ProgressCsv,
} from '@/search/progressSend';
import {
  checkDeltaState,
  deflateSegment,
  DELTA_HEAD_LEG_ROUTES,
  freshDeltaState,
  readDeltaState,
  uploadDelta,
  uploadDeltaHead,
  type DeltaState,
} from '@/search/csvDelta';
import { useShareExtras } from '@/composables/useShareExtras';
import { consentAgreed, consentDeclined, consentState, consentWithdrawals } from '@/composables/useConsent';
import { findBaseline, readBaselines, rowBackupTime, rowBaselineOf, rowGoalWords } from '@/lib/instantBaseline';
import {
  dropPendingSend,
  keepPendingSend,
  diagnosticsToKeep,
  keptDiagnostics,
  listPendingSends,
  newPendingId,
  pendingPayload,
  type PendingConsent,
  type PendingKind,
  type PendingSend,
} from '@/search/pendingSends';
import {
  installStepAway,
  stepAwayBeat,
  stepAwayOptions,
  stepAwayPageClosing,
  stepAwayRunEnded,
  stepAwayRunNeverStarted,
  stepAwayDropRunMark,
  stepAwayRunStarted,
  stepAwayStopPressed,
  stepAwayTakeAutoCarryOn,
} from '@/composables/useStepAway';
import { StorageTimeout, storageLimit, type StorageLimit } from '@/lib/runStorageLimit';
import { RUN_STORAGE_STUCK } from '@/lib/runStorageWords';
import { lastDbAnswerAt } from '@/lib/storage/dbAnswer';
import { readRunMark, runAliveElsewhere, RUN_KEY, type RunKind } from '@/search/stepAway';
// Diagnostics only, kept out of the result code hash (lib/blackBoxDiag.ts).
import * as blackBoxDiag from '@/lib/blackBoxDiag';
import { SIM_VERSION } from '@/search/simVersion';
import { deadlineRunCost } from '@/lib/deadlineRunCost';
import {
  currentWatchLink,
  installWatchLink,
  watchLinkPageClosing,
  watchLinkNoteProgress,
  watchLinkRunEnded,
  watchLinkRunStarted,
  watchLinkTick,
} from '@/composables/useWatchLink';
import { readWatchLinkState, type WatchLinkState } from '@/search/watchLink';
import { runBeaconPageClosing, runBeaconRunEnded, runBeaconRunStarted } from '@/lib/runBeacon';
import { DEFAULT_LIMITS, followLimits, followingFields, type LimitsTouched } from '@/lib/limitsFollow';
import {
  appendDeadlineCheckpoint,
  checkpointCount,
  checkpointFinished,
  checkpointWriter,
  partBytes,
  clearDeadlineCheckpoint,
  loadDeadlineCheckpoint,
  loadDeadlineCheckpointHeader,
  loadDeadlineResult,
  replayingEvaluator,
  repriceReplayedRoutes,
  REPRICE_TOP_ROUTES,
  runBandSets,
  saveDeadlineResult,
  listSavedAnswers,
  saveAnswer,
  deleteSavedAnswer,
  type SavedAnswer,
  type DeadlineCheckpoint,
  type DeadlineAccount,
  type DeadlineRunSpec,
  type DeadlineSubmitIntent,
  type PricedEntry,
  type SavedDeadlineResult,
} from '@/search/deadlineStore';
import { missedMilestones, usableMilestones, type Milestone } from '@/search/milestones';
import { defaultSeedChain, seedChainIssue, seedTidied, usableCheckpoints, fitSeedToLimits } from '@/search/seedChain';
import { buildPool, exhaustiveChainsWithGap, bandedChains, sortByPrefix } from '@/search/exhaustive';
import {
  addLegSample,
  deadlineMemoCapacity,
  deadlinePercent,
  estimateRoutes,
  firstRouteLegs,
  laterRouteLegs,
  legsLeft,
  liveLegRate,
  nextWorkerSecondsPerLeg,
  spaceSets,
  spaceShapeKey,
  usableRatio,
  type SetsLearned,
} from '@/search/deadlineEstimate';
import { applyLegBudget, estimateLegBytes } from '@/search/legBudget';
import type { LegSpill } from '@/search/legSpill';
import { lastSpillAnswerAt, lastSpillOpenFailure, openBigCsvSink, openPageLegSpill } from '@/lib/legSpillOpfs';
import {
  BIG_CSV_MIN_ROUTES,
  bigCsvMessage,
  gzipCsvTo,
  uploadBigCsv,
  type BigCsvOutcome,
  type BigCsvSink,
} from '@/search/bigCsvUpload';
import { browserStorage, readLegDetailBudget, staleDownloadReason, writeLegDetailBudget, type SpillInfo } from '@/lib/legSpillText';
import { summariseEpicResearch, summariseColleggtibles } from '@/search/progression';
import { reviewContext, reviewLegs, reviewSetup, TE_MISMATCH_TOLERANCE, type HealthIssue } from '@/search/health';
import {
  DECADES_LONG_DAYS,
  INTEGRITY_BLOCK_SECONDS,
  INTEGRITY_WARN_SECONDS,
  integrityMessage,
  type CteParts,
  type SubmissionFlag,
} from '@/search/rules';
import { existingOwnerToken, ownerToken } from '@/search/owner';
import { fetchMineRows } from '@/search/myBoardRows';
import { sentRowFor } from '@/search/sentOnBoard';
import { describeSaveAge, siloSeconds } from '@/lib/saveAge';
import { saveClockOf, saveState } from '@/lib/saveFreshness';
import { timeOffWindows, usableTimeOff, type TimeOffDates } from '@/search/timeOff';
import {
  DEFAULT_FIRST_ASCENSION,
  firstAscensionAt,
  fromClassicOverride,
  readFirstAscension,
  type FirstAscension,
} from '@/search/firstAscension';
import { listRuns, saveRun, loadRun, deleteRun, defaultRunLabel, runIdentity, type RunSummary } from '@/search/runLibrary';
import {
  holdRunSave,
  listRunSaves,
  loadRunInputs,
  pruneRunSaves,
  runSaveKey,
  saveRunInputs,
  type RunSaveSummary,
  accountOf,
} from '@/search/runSaves';
import {
  keepSave,
  listKeptSaves,
  loadKeptSave,
  parseSaveFile,
  pruneKeptSaves,
  backupText,
  saveFileName,
  type EntrySave,
  type KeptSaveSummary,
} from '@/search/keptSaves';
import {
  blankDeviceIds,
  blankLinkingIds,
  idFromScreen,
  isPlaceholderId,
  sameAccountId,
  scrubPlayerIds,
} from '@/lib/saveScrub';
import { plannerFieldsOnly } from '@/lib/saveKeep';
import { epicResearchDefs } from 'lib/planners/epicResearch';
import { deliveryScore } from '@/search/virtueScore';
import { getColleggtibleTiers } from 'lib/collegtibles';
import {
  getArtifactLoadoutFromBackup,
  getOptimalEarningsSet,
  calculateClothedTEForSet,
  getOptimalELRSet,
  type EquippedArtifact,
} from '@/lib/artifacts';
import type { EffortTier, LegSummary, PricedChain, SearchInputs } from '@/search/types';
import { useActionsStore } from './actions';
import { useAutoPlannerStore, type VariantKey } from './autoPlanner';
import { useInitialStateStore } from './initialState';
import { useUIStore } from './ui';
import { isSafari, thisDevice } from '@/search/device';
import { readSafariCrashWorkers, safariStartWorkers, writeSafariCrashWorkers } from '@/lib/safariWorkers';
import { normalizeBoardRows } from '@/lib/boardRowGuard';
import { readStoredJson, isPlainRecord } from '@/lib/safeStorage';
import { keptForTop, type PricedRoute } from '@/lib/topRoutes';
import { boardSubmitUrlOf, buildBoardSetting } from '@/lib/boardSubmitUrl';
import { sentKeysToDrop } from '@/lib/trackerPrune';

/** Don't write to IndexedDB more often than this. A checkpoint costs a JSON round-trip over the
 *  whole cache; a batch takes tens of seconds, so this loses at most one batch on a crash. */
const CHECKPOINT_INTERVAL_MS = 20_000;

/** Weight on the newest batch in the s/chain estimate. High enough to follow a stage change
 *  within a couple of batches, low enough that one slow batch does not dominate. */
const RATE_ALPHA = 0.3;
/** Live samples after which the s/chain estimate is settled enough to keep for the next visit. The
 *  first batch alone is the coarse scan's pace (heavy prefix sharing, several times faster than
 *  descent: see `noteRate`), and a run's first batch carries its warm-up too. */
const RATE_SETTLE_SAMPLES = 5;

/** Chains in a Smart search's first batch: the last checkpoint's first sweep (search/driver.ts
 *  `resolveLast`, span 12 = 25 values) plus the seed, which rides in it. Sizes the warm-up. */
const FIRST_SWEEP_CHAINS = 26;

/** How often to recompute the runners-up table. Slower than the batch rate on purpose — see
 *  `refreshShortlist`. */
const SHORTLIST_INTERVAL_MS = 30_000;

/**
 * Chains that keep their per-leg detail by default. See `legDetailBudget`.
 *
 * Scaled off the machine where the browser will tell us about it. `navigator.deviceMemory` is a
 * coarse, deliberately-fuzzed figure -- 0.25, 0.5, 1, 2, 4, 8 -- and capped at 8 by the spec so it
 * cannot be used to fingerprint a big workstation, which is fine here: the question is only whether
 * this is a 4 GB laptop or something with room to spare. Unavailable in Safari and Firefox, where
 * the middle value is the honest guess.
 */
export const DEFAULT_LEG_DETAIL_BUDGET = (() => {
  const gb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (!gb) return 2000;
  return Math.max(500, Math.min(8000, Math.round(gb * 500)));
})();

/** Shared by `startExhaustive` and `benchmarkMachine` — the exhaustive search's whole configuration,
 *  the browser form of the CLI's `--range`/`--bands` flags. */
export interface ExhaustiveSpec {
  lo: number;
  hi: number;
  step: number;
  minAsc: number;
  maxAsc: number;
  /** Minimum TE between consecutive checkpoints. 0 leaves the enumeration unconstrained. */
  minGap?: number;
  /** Per-checkpoint bands. When present these replace the single pool entirely, and the
   *  ascension count is `bands.length + 1` rather than the min/max range. */
  bands?: number[][];
}

/** Where the background worker count is remembered (per browser, a convenience only). */
const BACKGROUND_WORKERS_KEY = 'aap-background-workers';
/** The worker count the player chose (Setup's pill, the slider, "Use 12"), per browser: it is the
 *  default on every later visit. Nothing stored: half the cores, at most 12 (`defaultWorkerCount`). */
export const WORKERS_KEY = 'aap-workers';

function readStoredCount(key: string): number {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0; // Blocked storage or a private window: the default, "same as in front".
  }
}

/** Whether the run chart is open (per browser). Hidden unless the player opened it. */
const CHART_SHOWN_KEY = 'autoap.chartShown';

function loadChartShown(): boolean {
  try {
    return localStorage.getItem(CHART_SHOWN_KEY) === '1';
  } catch {
    return false;
  }
}

function saveChartShown(on: boolean): void {
  try {
    localStorage.setItem(CHART_SHOWN_KEY, on ? '1' : '0');
  } catch {
    // Not remembered this time.
  }
}

function writeStoredCount(key: string, n: number): void {
  try {
    if (n > 0) localStorage.setItem(key, String(n));
    else localStorage.removeItem(key);
  } catch {
    // Not remembered this time; the setting still applies to this visit.
  }
}

/** A By a date run estimated past this, on the default count, defaults to LONG_RUN_WORKERS. */
export const LONG_RUN_SECONDS = 2 * 3600;
/** The default's own cap (search/batch.ts DEFAULT_WORKER_CAP), so the two never disagree. */
export const LONG_RUN_WORKERS = DEFAULT_WORKER_CAP;

/** Workers the end-of-run rechecks keep (`recheckBeforeTheEnd`). */
const RECHECK_WORKERS = 2;
/** What a worker is taken to hold when it doesn't report its heap (the 9 Oct crash investigation). */
const WORKER_MB_GUESS = 150;
/** Page plus workers past this, MB, is tight: Chromium gives a renderer's isolates one ~4 GB cage. */
const MEMORY_TIGHT_MB = 3 * 1024;

/** This bundle's build time (vite.config.ts), for the diagnostics; '' in tests. */
const BUILT_AT: string = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : '';

/** How long a POST /submit may go unanswered before the send says so instead of waiting for ever. */
const SUBMIT_TIMEOUT_MS = 90_000;

/** The collector's cap on a gzipped table: 8 MB an upload (MAX.CSV_BYTES), in up to 8 parts past
 *  that (MAX.CSV_PARTS; search/progressSend.ts `uploadCsv`). */
const TABLE_LIMIT_BYTES = PROGRESS_CSV_LIMIT_BYTES;

function tableTooLargeMessage(size: string): string {
  return `sent, but the table is too large for the Leaderboard (${size} compressed, limit ${sizeLabel(TABLE_LIMIT_BYTES)}). The summary is in. Keep the table with Download CSV and send the file to whoever runs the Leaderboard; retrying will not help.`;
}

/** What the progress bar shows for the run going now (see `runProgress`). */
export interface RunProgress {
  kind: 'smart' | 'full' | 'by-date' | 'start-times';
  stage: string;
  done: number;
  /** Null when the run has no estimate; never below `done`. */
  total: number | null;
  unit: string;
  /** Seconds, from a measured rate; null when this kind has none (the bar estimates from pace). */
  secondsLeft: number | null;
  /** `secondsLeft` is still the planned figure: too little real work yet to measure the speed. */
  measuring?: boolean;
  /** The bar's fill, 0-100, when the kind works out its own (By a date: never full while time is
   *  left); absent or null: done over total, as before. */
  percent?: number | null;
  /** Date.now() when it started. */
  startedAt: number;
  stopping: boolean;
  /** A Full sweep queue's chain running ("chain 1 of 3"); absent for a single run. */
  chain?: { at: number; of: number } | null;
  /** With `chain`: every chain of the queue (lib/queueCount.ts says both scopes). */
  queueTotal?: number | null;
  /** The best so far: its route, the TE it reaches, and when (unix seconds). */
  best: { chain: number[]; te: number; at: number } | null;
}

/** What Find says while the save is still settling (`saveNotReady`). */
export const SAVE_STILL_LOADING = 'Your save is still loading. Try again in a moment.';
/** What a send says when the payload contradicts its own save (`startContradictsSave`). */
export const START_MISMATCH_NOT_SENT = "This run's start doesn't match its save; it wasn't sent.";
/** How far a submission's start TE may sit from its save's TE: the health check's tolerance. */
const SEND_TE_TOLERANCE = 3;

/** Sum a per-virtue TE map; 0 for none. */
function sumTE(earned: Record<string, number> | null | undefined): number {
  return earned ? (Object.values(earned) as number[]).reduce((a, b) => a + (Number(b) || 0), 0) : 0;
}
/** The highest target TE: the tables, the store's restore, online Setup and the collector all stop at 490. */
export const TARGET_TE_MAX = 490;
/**
 * The targets a player can pick (`commitFinalTE`, the target box on Chain Finder > Target TE): their TE + 1 (a part TE
 * counts as the TE below it, as the instant answer's "already at" check does) up to 490; with no save yet, from 1.
 */
export function targetTeRange(currentTE: number): { min: number; max: number } {
  const te = Number.isFinite(currentTE) && currentTE > 0 ? Math.floor(currentTE) : 0;
  return { min: Math.max(1, te + 1), max: TARGET_TE_MAX };
}
/**
 * How near the target is "near" for Every number of ascensions' note (game expert, 13 Nov 2026): within about 25 TE of
 * the player's TE, rows with 3 or more tiny ascensions can be priced 8-23% too fast (205 from 200 in 3: 19.6 d in the
 * table, 25.5 d simulated). They never win, but they show as rows.
 */
export const NEAR_TARGET_TE = 25;
/** The target is within NEAR_TARGET_TE above the player's TE (target - TE <= 25; a part TE counts as the TE below it). */
export function isNearTarget(target: number, currentTE: number): boolean {
  if (!(Number.isFinite(currentTE) && currentTE > 0)) return false;
  const te = Math.floor(currentTE);
  return target > te && target - te <= NEAR_TARGET_TE;
}
/** The TE of a state the workers price: what a run's `currentTE` must be. */
export function pricedTE(state: { teEarned?: Record<string, number> } | null | undefined): number {
  return sumTE(state?.teEarned);
}

/**
 * Why a submission must not be sent because it contradicts itself, or '' when it is fine: a start TE
 * more than 3 from the save it says it was made from, or a first stop that is not above the start.
 * A row like that was priced from one save and labelled with another (board row 07e3dbf0). Better a
 * lost row than a wrong one.
 */
export function startContradictsSave(p: {
  currentTE?: number;
  backupTE?: number | null;
  chain?: readonly number[];
}): string {
  const te = p.currentTE;
  // No start at all is the collector's to reject (it validates the shape); this judges a stated one.
  if (typeof te !== 'number' || !Number.isFinite(te)) return '';
  if (typeof p.backupTE === 'number' && Number.isFinite(p.backupTE) && Math.abs(te - p.backupTE) > SEND_TE_TOLERANCE) {
    return START_MISMATCH_NOT_SENT;
  }
  const first = p.chain?.[0];
  if (typeof first === 'number' && first <= te) return START_MISMATCH_NOT_SENT;
  return '';
}

export const useChainSearchStore = defineStore('chainSearch', () => {
  const effort = ref<EffortTier>(DEFAULT_EFFORT);
  const finalTE = ref(490);
  /**
   * What A1 does with the ascension in progress, following Classic's rule (search/firstAscension.ts):
   * 'auto' (Fastest, the default) takes the faster of continuing and a fresh start, 'continue' pins
   * continue, 'fresh' prestiges now. `firstAscensionChoice` is Your setup's own choice; Classic's A1
   * dropdown, when something is picked there, outranks it (`firstAscension`). Replaced the boolean
   * `forceContinue` (on by default) on 9 Oct 2026.
   */
  const firstAscensionChoice = ref<FirstAscension>(DEFAULT_FIRST_ASCENSION);
  /** Above zero while code (not the player) sets Your setup: nothing set then is remembered
   *  (`muteSetupMemory`, lib/setupMemory.ts). */
  let setupMute = 0;
  /** Classic's A1 dropdown read as the setting ('continue', or any build for a fresh start), or null
   *  when nothing is picked there. */
  const firstAscensionFromClassic = computed(() => fromClassicOverride(useAutoPlannerStore().planVariantOverrides[0]));
  /** A1's setting: Classic's dropdown when it names one, else Your setup's choice. Writing it is
   *  `setFirstAscension`, which keeps Classic's dropdown in step. */
  const firstAscension = computed<FirstAscension>({
    get: () => firstAscensionFromClassic.value ?? firstAscensionChoice.value,
    set: v => setFirstAscension(v),
  });
  /** Set when Your setup changes Classic's A1 pick, so a plan already built there is rebuilt around
   *  it; AutomaticPlanner does that (now, or when it next opens) and clears it. */
  const classicFirstPickChanged = ref(false);
  /**
   * Set A1's setting, and Classic's A1 dropdown with it: Continue sets `{0: 'continue'}`, Fastest
   * clears pick 0, Prestige now clears a 'continue' pick. Classic's dropdown can only name a specific
   * build, and which build is fastest depends on the chain, so Prestige now never pins one here; a
   * build already picked there stays, since it means Prestige now too. `rebuildClassic`: Your setup's
   * own control, which also has a plan already built in Classic rebuilt to match.
   */
  function setFirstAscension(v: FirstAscension, opts: { rebuildClassic?: boolean } = {}): void {
    firstAscensionChoice.value = v;
    const planner = useAutoPlannerStore();
    const current = planner.planVariantOverrides[0];
    // Classic has no build-up: Continue my build-up clears its pick as Fastest does, so a build picked
    // there (which reads back as Prestige now) cannot outrank it.
    const next =
      v === 'continue' ? 'continue' : v === 'auto' || v === 'buildup' || current === 'continue' ? undefined : current;
    if (next === current) return;
    const rest = { ...planner.planVariantOverrides };
    delete rest[0];
    planner.planVariantOverrides = next ? { ...rest, 0: next } : rest;
    if (opts.rebuildClassic) classicFirstPickChanged.value = true;
  }
  /**
   * What Classic's A1 pick should be after Generate (which clears every pick), so the plan it builds
   * starts as the search priced it. For the chain Apply just put there, priced under the setting in
   * force now, the search's own A1: under Prestige now, the build it took (a build pick means Prestige
   * Now, so the setting stays); under Continue, no pick when it took a build (a fresh start strictly
   * faster than a continue of over a week: Classic's own fastest is that build too, and a build pick
   * would read back as Prestige Now). Otherwise Continue when that is Your setup's choice, else none.
   */
  function classicFirstPick(): Record<number, VariantKey> {
    const applied = appliedFirstLeg;
    const mode = firstAscension.value;
    const forThis =
      !!applied &&
      applied.mode === mode &&
      applied.targets === (useAutoPlannerStore().targetTE || '').trim().split(/\s+/).join(' ');
    if (forThis && mode === 'fresh' && applied!.key !== 'continue') return { 0: applied!.key };
    if (forThis && mode === 'continue' && applied!.key !== 'continue') return {};
    // A route sent with its run's own setting (By a date's Simulate this route): that setting, whatever
    // Your setup says now, so the route starts as the run priced it.
    const own =
      applied?.own && applied.targets === (useAutoPlannerStore().targetTE || '').trim().split(/\s+/).join(' ');
    if (own && applied!.mode === 'fresh' && applied!.key !== 'continue') return { 0: applied!.key };
    if (own && applied!.mode === 'continue') return applied!.key === 'continue' ? { 0: 'continue' } : {};
    if (own) return {};
    return firstAscensionChoice.value === 'continue' ? { 0: 'continue' } : {};
  }
  /** The chain Apply last put in Classic, the variant the search took for its A1, and the setting it
   *  was priced under (`classicFirstPick`). */
  let appliedFirstLeg: { targets: string; key: VariantKey; mode: FirstAscension; own?: boolean } | null = null;
  /** @deprecated The old boolean, kept so older callers still work: true is 'continue', false 'auto'. */
  const forceContinue = computed<boolean>({
    get: () => firstAscension.value === 'continue',
    set: v => setFirstAscension(v ? 'continue' : 'auto'),
  });
  /** Your setup's choice and Classic's A1 pick, to put back exactly (`restoreFirstAscension`): a sweep
   *  sets its own for one run. */
  function firstAscensionState(): { choice: FirstAscension; pick: VariantKey | undefined } {
    return { choice: firstAscensionChoice.value, pick: useAutoPlannerStore().planVariantOverrides[0] };
  }
  function restoreFirstAscension(s: { choice: FirstAscension; pick: VariantKey | undefined }): void {
    // Putting back what a sweep borrowed: not an edit to remember.
    setupMute++;
    try {
      firstAscensionChoice.value = s.choice;
    } finally {
      setupMute--;
    }
    const planner = useAutoPlannerStore();
    if (planner.planVariantOverrides[0] === s.pick) return;
    const rest = { ...planner.planVariantOverrides };
    delete rest[0];
    planner.planVariantOverrides = s.pick ? { ...rest, 0: s.pick } : rest;
  }
  /** Set when Insane mode was opened from a Chain Explorer "Run this sweep" link; see InsanePanel. */
  const sweepTag = ref<SweepTag | null>(null);
  /** The run note box: what the player is trying or testing (optional, submission.ts `cleanNote`). */
  const runNote = ref('');
  /** Time off from the virtue farm, as whole local dates (search/timeOff.ts). Each stretch ends the
   *  ascension in progress, and the player comes back to a complete rebuild. */
  const timeOff = ref<TimeOffDates[]>([]);
  /** No prestige on these days (search/noPrestige.ts), whole local dates like time off: the player stays on the
   *  virtue farm and a prestige that would fall on one waits for the next allowed moment. */
  const noPrestige = ref<TimeOffDates[]>([]);
  /**
   * The tag the CURRENT RESULT was run under, captured when an exhaustive run starts. `sweepTag`
   * itself only says a link was followed; a staged search started afterwards, or a sweep whose
   * bands were edited first, is not that sweep. Both happened in one real session: a 6-ascension
   * staged result arrived on the board filed under the 2-ascension M1 preset.
   */
  let runSweepTag: SweepTag | null = null;
  /** The note the CURRENT RESULT was run under, captured when a run starts, as `runSweepTag` is:
   *  the box may be edited while it runs, and the CSV, the save and the send describe this run. */
  const runNoteUsed = ref<string | undefined>(undefined);
  /** Hold the first N checkpoints fixed. Moving X1 re-simulates every downstream leg, and X1 is
   *  usually the best-validated value, so pinning it is often the right trade. */
  const pin = ref(0);

  /**
   * How many ascensions the plan may use, counted as chain length INCLUDING the final target.
   *
   * Two stages read this and they read it differently, which is why it lives here rather than
   * being hardcoded in each. The coarse scan enumerates subsets at these lengths; the count probe
   * uses them as the range it may drop or insert a checkpoint within. Previously the scan was
   * pinned to 5-8 and the probe silently used "one either side of the seed", so a user who wanted
   * to forbid an 8th rebuild had no way to say so.
   */
  /** Override for the driver's `maxLast`. Null means "use the driver's default". Advanced only. */
  const maxLastOverride = ref<number | null>(null);

  // Before any instant answer; from then on 3 to one more than its count (the route its box leads with
  // under Prefer fewer, else the fastest) until the player sets them (lib/limitsFollow.ts, lib/ascRange.ts,
  // the watch after `suggestedCount`).
  const minPrestiges = ref(DEFAULT_LIMITS.min);
  const maxPrestiges = ref(DEFAULT_LIMITS.max);
  /** Which limits were set on purpose (the inputs, the longer-route hint, a carried-on run's own):
   *  those never follow the instant answer again this visit. Not stored, like the limits. */
  const limitsTouched = ref<LimitsTouched>({ min: false, max: false });
  /** The player set one of the limits by hand (the Limits box's inputs). */
  function markLimitTouched(which: 'min' | 'max'): void {
    if (!limitsTouched.value[which]) limitsTouched.value = { ...limitsTouched.value, [which]: true };
  }
  /** "Use the instant answer's range": both limits follow the instant answer again (while idle). */
  function followInstantLimits(): void {
    limitsTouched.value = { min: false, max: false };
  }
  /** Code that sets both limits on purpose (a carry-on, the longer-route hint): they stay put. */
  function setLimits(min: number, max: number): void {
    minPrestiges.value = min;
    maxPrestiges.value = max;
    limitsTouched.value = { min: true, max: true };
  }

  /**
   * When the player can actually act — the schedule the plan has to fit around.
   *
   * OFF by default, and that is not timidity. Turning it on changes the objective the search
   * minimises (every prestige is pushed into the window and the delay is charged), so a plan built
   * with it is not comparable to one built without it, and every accuracy figure in EFFORT_NOTES
   * was measured without it. See search/availability.ts for what it models.
   *
   * Defaults describe someone awake 07:00-23:00 every day, which is the sleep case — the narrower
   * feature this generalises.
   */
  const scheduleEnabled = ref(false);
  const availableFrom = ref(7);
  const availableTo = ref(23);
  /** 0 = Sunday. All seven means "every day", which the constraint check treats as no day filter. */
  const availableDays = ref<number[]>([0, 1, 2, 3, 4, 5, 6]);
  /**
   * Weekly hours (R10, 21 Nov 2026): the week's BLOCKED hours, indices 0-167, Monday 00:00 first
   * (search/availabilitySchedule.ts). Null: the daily window above, exactly as before. Saved with the hours group.
   */
  const blockedHours = ref<number[] | null>(null);
  /** What the weekly picker edits: the mask, or until the player paints one, the daily window as a mask (the window is
   *  then a preset). Setting it keeps valid indices only. */
  const weekBlocked = computed<number[]>({
    get: () => blockedHours.value ?? maskOfWindow(availableDays.value, availableFrom.value, availableTo.value),
    set: v => {
      blockedHours.value = validBlocked(v);
    },
  });

  /** The schedule as the search takes it, or null. Timezone comes from the Auto Planner's own
   *  scheduling inputs so the hours mean what the rest of the planner shows. */
  const availability = computed<Availability | null>(() => {
    if (!scheduleEnabled.value) return null;
    const a: Availability = {
      days: [...availableDays.value],
      fromHour: availableFrom.value,
      toHour: availableTo.value,
      timezone: useAutoPlannerStore().timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...(blockedHours.value ? { blocked: [...blockedHours.value] } : {}),
    };
    return isConstrained(a) ? a : null;
  });

  /**
   * Hold each SHIFT for the schedule too, not just each prestige.
   *
   * ON by default, because it is what "plan around my schedule" plainly means: without it the
   * search reports night shifts and plans around none of them. With it they are charged, so the
   * answer is a chain whose twelve-per-ascension switches actually land in your hours — usually a
   * different chain, and always a slower-looking one, because work that was invisible is now
   * counted. See chain.ts for what the delay model approximates.
   */
  const deferShifts = ref(true);

  /**
   * Setup's "silo trick" (10 Nov 2026, Jordan: "Plans should have a setting in setup, off by default"): the player goes
   * offline into Monday's 2x event and collects inside it, which pays the away time at 2x (capped at the silos). On, the plan
   * counts that cash (`SearchInputs.siloTrick`, search/leg.ts legContext); off, plans are exactly as before. Remembered per
   * account with the other Setup settings (lib/setupMemory.ts); not in the /prefs cloud value (the collector's contract).
   */
  const siloTrick = ref(false);
  /** "Next TE, then leave" as a search input (lib/sendShipsSetting.ts `humilityStayOn`: the mode 'te' once Jordan OKs its words). From this browser's
   *  setting, not Setup's remembered set, so it is in the keys below only when on and every key with it off is what it was. */
  const humilityStay = computed(() => humilityStayOn.value);
  /** humility-stay, ships (lib/humilityShipsWire.ts): the wait for the ships, as the two inputs it fills; `{}` unless the wait mode
   *  is on (lib/sendShipsSetting.ts `humilityShipsOn`: 'wait', hidden until Jordan picks; not "Next TE, then leave"), so every key with it off is what it was. The launch plan is the loaded humility missions file's first visit; the ships
   *  already out come from the save. */
  const humilityShips = computed(() => {
    if (!humilityShipsOn.value) return {};
    const ctx = getSimulationContext();
    return shipsStayInputs({
      on: true,
      file: useHumilityMissionsStore().file,
      ftlLevel: (ctx.epicResearchLevels as Record<string, number> | undefined)?.afx_mission_time ?? 0,
      backup: ctx.rawBackup as never,
      planStart: planStart.value,
    });
  });

  const availabilityLabel = computed(() => describeAvailability(availability.value));

  // ------------------------------------------------------------------ YOUR SETUP, REMEMBERED PER ACCOUNT
  //
  // Batch 16, item 8 (lib/setupMemory.ts): hours, hold shifts, time off, first ascension and the target, one blob per
  // account under its hash. Read when the account loads (App's player ID watcher, `loadSetupFor`), and
  // `setupLoaded` holds back anything that starts work from the setup (the instant answer and its Check
  // exactly) until then, so a reload doesn't start a three-minute check on the defaults and restart it
  // when the hours arrive. Written from the player's own edits only: every programmatic restore (a run's
  // settings for a carry-on, a saved answer's, a sweep's first ascension, the read itself) runs muted.

  /** False from an account's load starting until its remembered setup is in (true with no account). */
  const setupLoaded = ref(true);
  /** The blob on disk for this account (null: nothing remembered), for the "Remembered" line. */
  const setupRemembered = ref<RememberedSetup | null>(null);
  /** The key of the account loaded (`aap-setup:<hash>`); null before one loads. */
  let setupKeyNow: string | null = null;
  let setupLoadGen = 0;
  /** Edits waiting for the debounced write, by group, with the key they belong to. */
  let setupPending: { key: string; edits: Partial<SetupValues> } | null = null;
  let setupTimer: ReturnType<typeof setTimeout> | null = null;

  /** Run `fn` without remembering what it sets: a run's or a saved answer's settings are not the player's.
   *  Async functions are counted until they settle. */
  function muteSetupMemory<T>(fn: () => T): T {
    setupMute++;
    let out: T;
    try {
      out = fn();
    } catch (e) {
      setupMute--;
      throw e;
    }
    if (out instanceof Promise) {
      return out.finally(() => setupMute--) as unknown as T;
    }
    setupMute--;
    return out;
  }

  /** True while code, not the player, is setting Your setup. */
  function setupMuted(): boolean {
    return setupMute > 0;
  }

  /** The setup as it stands, as the blob holds it. */
  function setupNow(): SetupValues {
    return {
      hours: {
        on: scheduleEnabled.value,
        from: availableFrom.value,
        to: availableTo.value,
        days: [...availableDays.value],
        ...(blockedHours.value ? { blocked: [...blockedHours.value] } : {}),
      },
      holdShifts: deferShifts.value,
      siloTrick: siloTrick.value,
      timeOff: timeOff.value.map(w => ({ from: w.from, to: w.to })),
      noPrestige: noPrestige.value.map(w => ({ from: w.from, to: w.to })),
      firstAscension: firstAscensionChoice.value,
      target: finalTE.value,
    };
  }
  /** Put a remembered (or default) setup in place, muted. First ascension straight into Your setup's own
   *  choice, not through `setFirstAscension`, which writes Classic's A1 pick (Joo's). */
  function applySetup(v: SetupValues): void {
    muteSetupMemory(() => {
      scheduleEnabled.value = v.hours.on;
      availableFrom.value = v.hours.from;
      availableTo.value = v.hours.to;
      availableDays.value = [...v.hours.days];
      blockedHours.value = v.hours.blocked ? validBlocked(v.hours.blocked) : null;
      deferShifts.value = v.holdShifts;
      siloTrick.value = !!v.siloTrick;
      timeOff.value = v.timeOff.map(w => ({ ...w }));
      noPrestige.value = (v.noPrestige ?? []).map(w => ({ ...w }));
      firstAscensionChoice.value = v.firstAscension;
      finalTE.value = isSetupTarget(v.target) ? v.target : TARGET_TE_MAX;
    });
  }
  /** Today, `YYYY-MM-DD`, in the planner's zone: time off that ended before it is dropped on read. */
  function setupToday(): string {
    return formatInZone(Date.now() / 1000, planTimezone()).slice(0, 10);
  }

  /** Write what is waiting now (an account switch, a reset, or the debounce running out). */
  function flushSetupWrite(): void {
    if (setupTimer) clearTimeout(setupTimer);
    setupTimer = null;
    const p = setupPending;
    setupPending = null;
    if (!p) return;
    const base = readSetup(p.key, setupToday()) ?? setupDefaults();
    const merged = mergeSetup(base, p.edits, Date.now());
    writeSetup(p.key, merged);
    if (p.key === setupKeyNow) setupRemembered.value = merged;
  }

  /** A setting changed: remembered when the player changed it (not muted, an account loaded and read). */
  function noteSetupEdit(group: SetupGroup): void {
    if (setupMute > 0) return;
    rememberSetupGroups([group]);
  }
  /** These groups remembered as they stand now (debounced write), once an account is loaded and read. */
  function rememberSetupGroups(groups: readonly SetupGroup[]): void {
    if (!groups.length || !setupKeyNow || !setupLoaded.value) return;
    const now = setupNow();
    if (setupPending && setupPending.key !== setupKeyNow) flushSetupWrite();
    const edits: Partial<SetupValues> = { ...setupPending?.edits };
    for (const g of groups) (edits as Record<SetupGroup, unknown>)[g] = now[g];
    setupPending = { key: setupKeyNow, edits };
    if (setupTimer) clearTimeout(setupTimer);
    setupTimer = setTimeout(flushSetupWrite, 400);
  }

  /**
   * YOUR SETUP READ BACK FROM ONLINE (stores/prefs.ts; crash2, 26 Oct 2026: a fresh browser gets the whole Setup
   * after the page has drawn, while the instant answer is up). Put in place in one go: checked first (an unknown time
   * zone or an hour out of range is left as it is), the time zone before the hours, time off and no-prestige days that
   * are read in it, every field muted (no half-applied Setup reaches a `sync` watcher as the player's edit), then
   * remembered in this browser once, as the player's own edit would be. Returns whether anything changed.
   */
  function applyOnlineSetup(p: Partial<SetupNow>): boolean {
    const groups = new Set<SetupGroup>();
    let changed = false;
    const planner = useAutoPlannerStore();
    const hour = (h: number | undefined) => (h !== undefined && Number.isInteger(h) && h >= 0 && h <= 23 ? h : undefined);
    const from = hour(p.fromHour);
    const to = hour(p.toHour);
    const days = Array.isArray(p.days) ? [...new Set(p.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b) : undefined;
    const range = (w: { from: string; to: string }) => !!w && typeof w.from === 'string' && typeof w.to === 'string';
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    muteSetupMemory(() => {
      if (p.timezone && isKnownZone(p.timezone) && planner.timezone !== p.timezone) {
        planner.timezone = p.timezone;
        changed = true;
      }
      if (p.scheduleEnabled !== undefined && scheduleEnabled.value !== p.scheduleEnabled) {
        scheduleEnabled.value = p.scheduleEnabled;
        groups.add('hours');
      }
      if (from !== undefined && availableFrom.value !== from) {
        availableFrom.value = from;
        groups.add('hours');
      }
      if (to !== undefined && availableTo.value !== to) {
        availableTo.value = to;
        groups.add('hours');
      }
      if (days && !same(days, availableDays.value)) {
        availableDays.value = days;
        groups.add('hours');
      }
      // Weekly hours: absent is "not said" (an older client, or a collector that does not keep it yet), null clears.
      if (p.blocked !== undefined) {
        const b = Array.isArray(p.blocked) ? validBlocked(p.blocked) : null;
        if (!same(b, blockedHours.value)) {
          blockedHours.value = b;
          groups.add('hours');
        }
      }
      if (p.timeOff && !same(p.timeOff, timeOff.value)) {
        timeOff.value = p.timeOff.filter(range).map(w => ({ from: w.from, to: w.to }));
        groups.add('timeOff');
      }
      if (p.noPrestige && !same(p.noPrestige, noPrestige.value)) {
        noPrestige.value = p.noPrestige.filter(range).map(w => ({ from: w.from, to: w.to }));
        groups.add('noPrestige');
      }
      if (p.finalTE !== undefined && Number.isInteger(p.finalTE) && p.finalTE >= 1 && p.finalTE <= 490 && finalTE.value !== p.finalTE) {
        finalTE.value = p.finalTE;
        groups.add('target');
      }
    });
    rememberSetupGroups([...groups]);
    return changed || groups.size > 0;
  }
  // `sync`: the mute is read at the moment of the change, not after the restore that made it has ended.
  watch([scheduleEnabled, availableFrom, availableTo, availableDays, blockedHours], () => noteSetupEdit('hours'), {
    flush: 'sync',
    deep: true,
  });
  watch(deferShifts, () => noteSetupEdit('holdShifts'), { flush: 'sync' });
  watch(siloTrick, () => noteSetupEdit('siloTrick'), { flush: 'sync' });
  watch(timeOff, () => noteSetupEdit('timeOff'), { flush: 'sync', deep: true });
  watch(noPrestige, () => noteSetupEdit('noPrestige'), { flush: 'sync', deep: true });
  watch(firstAscensionChoice, () => noteSetupEdit('firstAscension'), { flush: 'sync' });
  // The target (spec-targetmemory): the boxes commit through `commitFinalTE`, so a refused value never gets here; My
  // runs' Open (App.vue) is the player's pick too. A run's or saved answer's own target is set muted.
  watch(finalTE, () => noteSetupEdit('target'), { flush: 'sync' });

  /**
   * An account loaded (App.vue's player ID watcher): its remembered setup, or the defaults, so nothing of
   * the previous account's hours or time off carries over. Edits waiting for the last account are written
   * to it first. `setupLoaded` is false until done; any failure still ends with it true.
   */
  async function loadSetupFor(playerId: string): Promise<void> {
    const gen = ++setupLoadGen;
    flushSetupWrite();
    setupLoaded.value = false;
    try {
      if (!playerId) {
        setupKeyNow = null;
        setupRemembered.value = null;
        return;
      }
      const key = setupKey(await hashID(playerId));
      if (gen !== setupLoadGen) return;
      const blob = readSetup(key, setupToday());
      // A first load with nothing remembered keeps what is there (the defaults, or a run carried on
      // before this finished); a switch from another account goes back to the defaults.
      if (blob || setupKeyNow !== null) applySetup(blob ?? setupDefaults());
      setupKeyNow = key;
      setupRemembered.value = blob;
    } catch {
      // No hashing here (an old browser, a test): nothing remembered, nothing held back.
    } finally {
      if (gen === setupLoadGen) setupLoaded.value = true;
    }
  }

  /** "Remembered for this account": a blob that isn't just the defaults. */
  const setupIsRemembered = computed(() => !!setupRemembered.value && !isDefaultSetup(setupRemembered.value));

  /** "Reset to defaults": the defaults back (first ascension through `setFirstAscension`, so Single run's
   *  A1 pick follows, as Your setup's own control does) and the remembered setup removed. */
  function resetSetupToDefaults(): void {
    if (setupTimer) clearTimeout(setupTimer);
    setupTimer = null;
    setupPending = null;
    const d = setupDefaults();
    applySetup(d);
    muteSetupMemory(() => setFirstAscension(d.firstAscension, { rebuildClassic: true }));
    if (setupKeyNow) removeSetup(setupKeyNow);
    setupRemembered.value = null;
  }

  /** True when the boxes are ticked but describe no restriction at all — every day, all hours.
   *  The panel says so rather than letting the user think a constraint is in force. */
  const scheduleIsEmpty = computed(() => scheduleEnabled.value && availability.value === null);

  /**
   * Dated TE milestones — "be at 248 by the first of June".
   *
   * A HARD filter: a chain that misses one is not a candidate (see search/milestones.ts). That is
   * what makes it steer the search rather than merely annotate the answer, and it is also why the
   * panel has to handle "nothing satisfied them" as a first-class outcome instead of rendering an
   * infinite duration.
   */
  const milestones = ref<Milestone[]>([]);

  /** The ones that could ever be met — a positive TE at or below the final target. The panel warns
   *  about the rest rather than letting the search reject every chain over a typo. */
  const activeMilestones = computed(() => usableMilestones(milestones.value, finalTE.value));

  const droppedMilestones = computed(() =>
    milestones.value.filter(m => !activeMilestones.value.some(a => a.te === m.te && a.by === m.by))
  );

  const isRunning = ref(false);
  const stopRequested = ref(false);
  const error = ref<string | null>(null);
  /** True when `error` is a pre-flight refusal: the run never started, so nothing was lost and the
   *  crash advice (lower the effort tier, read the worker console) does not apply. */
  const errorBeforeStart = ref(false);
  /** Things worth knowing about the run just started that do not stop it -- e.g. "no virtue
   *  ascension in progress, so leg 1 is a fresh one". Set at start, from the pre-flight review. */
  const runNotes = ref<string[]>([]);

  const stage = ref('');
  const detail = ref('');
  const chainsDone = ref(0);
  const chainsEstimated = ref(0);
  const bestChain = ref<number[]>([]);
  const bestDays = ref(0);
  const bestLegs = ref<LegSummary[]>([]);

  /** Which milestones the CURRENT best chain misses. Normally empty, because a chain that missed one
   *  would have been rejected — it is non-empty only for a best chain that predates the milestone
   *  (a restored checkpoint, or a run stopped before anything feasible was priced). */
  const bestMissed = computed(() => missedMilestones(bestLegs.value, activeMilestones.value));
  /** When true, start() runs the coarse subset scan and ladder check FIRST and uses their
   *  answer as the seed, instead of trusting the chain typed into Target TE. That is the
   *  only way to get a starting chain from nothing - stages 2-3 in the CLI. */
  const findSeedFirst = ref(false);
  /** The coarse scan's own log lines, shown verbatim like the CLI prints them. */
  const coarseLog = ref<string[]>([]);
  /** Every stage/detail line the run has emitted, newest last. The panel shows only the
   *  latest by default; this is what a verbose view reads, and it is the only record of
   *  which combinations were actually tried. Capped so a 3-hour run cannot grow unbounded. */
  const runLog = ref<string[]>([]);
  const lastCompletedStage = ref('none');
  const stoppedEarly = ref(false);
  /** A run that reached the end of its tier, as opposed to stopped, failed or still going. */
  const finishedCleanly = computed(
    () => !isRunning.value && !error.value && !stoppedEarly.value && stage.value.startsWith('done')
  );
  /**
   * Whether a run should take the screen Wake Lock (see `holdScreenLock` below). The operator's
   * call, not a silent default -- some people run this on a laptop they need to actually use, or on
   * a machine where the OS sleep timer is already handled some other way. On by default because
   * the failure mode it prevents (the machine sleeping and freezing every worker for hours,
   * unnoticed) is worse than the failure mode it risks (a screen kept on that didn't need to be).
   */
  const keepAwake = ref(true);

  /**
   * Workers this run may use. The knob, as opposed to `workersInPool`, which is the readback.
   *
   * Separate because the two answer different questions and a run can make them disagree: the pool
   * spawns lazily and a small batch is not worth every worker, so "how many did you end up with" is
   * not "how many may you have". Held to the machine's core count when a pool is built.
   */
  const chosenWorkers = readStoredCount(WORKERS_KEY);
  // Safari starts lower (lib/safariWorkers.ts, 15 Nov 2026): at most threads - 3, or the last crash's carry-on
  // count. The stored choice is left as it is; other browsers start at it.
  const workerBudget = ref(
    safariStartWorkers({
      chosen: chosenWorkers ? clampPoolSize(chosenWorkers) : defaultWorkerCount(),
      threads: hardwareThreads(),
      safari: isSafari(),
      lastCrashCarryOn: readSafariCrashWorkers(),
    })
  );
  const safariStartedAt = workerBudget.value;
  const safariStartCleared = ref(false);
  /** Safari started below the player's count (Setup says so), or null. */
  const safariStart = computed<{ workers: number; chosen: number } | null>(() => {
    const chosen = chosenWorkers ? clampPoolSize(chosenWorkers) : defaultWorkerCount();
    return safariStartedAt < chosen && !safariStartCleared.value ? { workers: safariStartedAt, chosen } : null;
  });
  /** The player set the worker count (this visit or an earlier one, remembered under WORKERS_KEY):
   *  nothing here sets the count for them after that. */
  const workersByHand = ref(chosenWorkers > 0);
  function setWorkersByHand(n: number): void {
    workersByHand.value = true;
    // A count set by hand is the player's: the Safari crash count no longer applies, and the note goes.
    writeSafariCrashWorkers(null);
    safariStartCleared.value = true;
    longRunWorkers.value = null;
    workerBudget.value = n;
    writeStoredCount(WORKERS_KEY, n);
  }
  /**
   * The count a long By a date run was given instead of every core (`fitWorkersToRun`), or null. Each
   * worker holds a copy of the simulator and its memo in the browser's shared memory, and the 19.5 h
   * run of 9 Oct on 19 workers died of it at the end.
   */
  const longRunWorkers = ref<number | null>(null);
  /** The last estimate `fitWorkersToRun` was given: how long the run would take on the default count. */
  const longRunSeconds = ref(0);
  /**
   * What to tell the player about a long run's worker count, or null. 'default': the cap is in force
   * (the pool really uses it). 'hand': the player set more than the cap by hand, so say it is safer
   * at LONG_RUN_WORKERS, with a one-click `useLongRunWorkers`. Derived from the live budget, so it can
   * never claim a count the run is not using.
   */
  const longRunNote = computed<{ kind: 'default'; workers: number } | { kind: 'hand'; have: number } | null>(() => {
    const cap = Math.min(maxPoolSize(), LONG_RUN_WORKERS);
    if (longRunWorkers.value !== null && workerBudget.value === longRunWorkers.value) {
      return { kind: 'default', workers: longRunWorkers.value };
    }
    if (
      workersByHand.value &&
      longRunSeconds.value > LONG_RUN_SECONDS &&
      cap < maxPoolSize() &&
      workerBudget.value > cap
    ) {
      return { kind: 'hand', have: workerBudget.value };
    }
    return null;
  });
  /** The "Use 12" button: the player's own choice from here on. */
  function useLongRunWorkers(): void {
    setWorkersByHand(Math.min(maxPoolSize(), LONG_RUN_WORKERS));
  }
  /**
   * By a date's default worker count for a run of this size: half the cores, or for a run that
   * would take over LONG_RUN_SECONDS at that, at most LONG_RUN_WORKERS. Never once the player has set
   * the count by hand, and never during a run (the slider and the step-away rules own it then).
   * `secondsAtDefault`: the run's estimate on the default count.
   */
  function fitWorkersToRun(secondsAtDefault: number): void {
    if (!isRunning.value && !deadlineRunning.value) longRunSeconds.value = secondsAtDefault;
    if (workersByHand.value || isRunning.value || deadlineRunning.value) return;
    // The default count (half the cores since 11 Oct), held to LONG_RUN_WORKERS for a long run.
    const all = defaultWorkerCount();
    const cap = Math.min(all, LONG_RUN_WORKERS);
    if (secondsAtDefault > LONG_RUN_SECONDS && cap < all) {
      if (longRunWorkers.value === null && workerBudget.value !== all) return; // someone else's count
      workerBudget.value = cap;
      longRunWorkers.value = cap;
    } else if (longRunWorkers.value !== null) {
      if (workerBudget.value === longRunWorkers.value) workerBudget.value = all;
      longRunWorkers.value = null;
    }
  }
  /**
   * Workers to use while this tab is in the BACKGROUND, 0 meaning "the same as in front".
   *
   * Nothing here ever pauses a run. What pauses one is the browser freezing a hidden tab, which a
   * page cannot prevent. This is the other half: someone who switches away to work or play can have
   * the search keep going at a lower draw instead of choosing between full speed and stopping it,
   * and get full speed back the moment they return. Remembered per browser.
   */
  const backgroundWorkers = ref(readStoredCount(BACKGROUND_WORKERS_KEY));
  watch(backgroundWorkers, n => writeStoredCount(BACKGROUND_WORKERS_KEY, n));
  /** Whether this tab is hidden right now; tracked only while a run is going. */
  const tabHidden = ref(false);
  /** What the running pool should be sized to: the background count while hidden, if one is set. */
  const targetWorkers = computed(() => targetWorkerCount(workerBudget.value, backgroundWorkers.value, tabHidden.value));
  /** Logical cores, for the panel to show alongside the knob. */
  const machineThreads = hardwareThreads();
  /** Runs carried on this visit, for "Also send diagnostics". */
  let carryOnCount = 0;
  const workersInPool = ref(maxPoolSize());
  /** Measured on THIS machine, from this run's own batches. Not an assumption carried over from the
   *  CLI's 20-core box. */
  const secondsPerChain = ref(0);
  /** How many workers were running when `secondsPerChain` was measured (search/speed.ts). */
  const rateWorkers = ref(0);
  /** Where `secondsPerChain` came from: a live run's own first chunk, or a "Benchmark my computer" probe
   *  run before anything started. Both write the identical quantity; this is only so the UI can say
   *  which one it is showing. */
  const rateSource = ref<'benchmark' | 'live' | null>(null);
  /** A "Benchmark my computer" probe in flight. Mutually exclusive with `isRunning`: only one pool runs at
   *  a time. */
  const benchmarking = ref(false);
  const benchmarkError = ref<string | null>(null);
  /** `Date.now()` of the last benchmark probe (button-triggered or restored from a previous
   *  session), for the panel's "benchmarked Xs ago" caption. 0 means never. */
  const benchmarkedAt = ref(0);
  const benchmarkChainCount = ref(0);
  const startedAt = ref(0);
  /** A checkpoint from a previous session that matches the current inputs, if any. */
  const resumable = ref<SearchCheckpoint | null>(null);
  /**
   * An unfinished checkpoint that CANNOT resume, and why ("TE was 147, now 170").
   *
   * It used to simply not appear, so an overnight run lost to a crash looked like it had never been
   * saved at all. Usually the reason is a backup that loaded stale on one visit and fresh on the
   * next, and saying so is the only way the player finds out.
   */
  const blockedCheckpoint = ref<{ record: SearchCheckpoint; changes: string[] } | null>(null);
  /** Unfinished runs a later run moved out of the checkpoint slot (persistence.ts), newest first. */
  const interrupted = shallowRef<SearchCheckpoint[]>([]);
  /** The saves stored for unfinished runs (search/runSaves.ts), so a panel can label a run and know
   *  it can carry on without loading multi-MB bodies. */
  const runSaves = ref<RunSaveSummary[]>([]);
  function runSaveFor(key: string | undefined): RunSaveSummary | null {
    return key ? (runSaves.value.find(s => s.key === key) ?? null) : null;
  }
  /** True while a run is being got ready to carry on (a stored save loading): every Start and
   *  Resume waits, or a second click would launch a second run against half-reset stores. */
  const preparing = ref(false);
  /** Anything that must not overlap a run: a run of either kind, getting one ready, or the
   *  latest-save re-check. */
  const busy = computed(
    () =>
      isRunning.value || preparing.value || recheckingLatest.value || deadlineRunning.value || startSweepRunning.value
  );
  /**
   * "When should I start?": one route priced from every hour of the next week (or every few), so a
   * player can see whether waiting a few hours to begin catches the sales and finishes sooner. The
   * answer belongs to that route: another route's legs line up with the weekly sales differently.
   */
  const startSweepRunning = ref(false);
  const startSweep = ref<{
    chain: number[];
    step: number;
    done: number;
    total: number;
    results: { start: number; finish: number | null }[];
    stoppedEarly: boolean;
    at: number;
  } | null>(null);
  let startSweepPool: ChainSearchPool | null = null;

  /**
   * A Full sweep's multi-chain click (InsanePanel): which chain is running (-1 for none), of how
   * many, whether Stop asked the rest not to start, and what the finished ones found. In the store
   * rather than the panel, because the panel now closes whenever the player looks at another tab
   * (the unified layout) and the queue keeps going; back on the Full sweep, the panel shows it.
   */
  const sweepQueue = ref<{
    at: number;
    total: number;
    cancelled: boolean;
    results: { label: string; chain: number[]; days: number; stopped: boolean; finish: number }[];
    /** Each chain's count and length, for the time left of the whole queue (`sweepLeft`). */
    counts?: number[];
    ascensions?: number[];
    /** Every chain of the click, and whether it was Find and submit (and under what name): written
     *  into the running chain's checkpoint, so a carry-on after a crash or a reload runs the rest of
     *  the queue too (`queueRecord`, `persistQueue`). */
    chains?: SweepQueueChain[];
    submit?: boolean;
    name?: string;
  }>({ at: -1, total: 0, cancelled: false, results: [] });

  /** The queue as the checkpoint keeps it, or null when no queue is running. */
  function queueRecord(handled: boolean): SweepQueueRecord | null {
    const q = sweepQueue.value;
    if (q.at < 0 || !q.chains?.length || q.chains.length !== q.total) return null;
    return readSweepQueue({
      chains: q.chains,
      at: q.at,
      handled,
      results: q.results,
      submit: !!q.submit,
      ...(q.submit && q.name !== undefined ? { name: q.name } : {}),
    });
  }

  /**
   * Between chains of a queue: write its state onto the checkpoint in the slot. `true`: the chain
   * just run is recorded (sent and saved), so a carry-on starts the next one. `null`: the queue is
   * over (finished, stopped or failed), so a carry-on runs only the chain in the slot, as for any run.
   */
  async function persistQueue(playerId: string, handled: boolean | null): Promise<void> {
    try {
      const hash = await hashID(playerId);
      const written = await setCheckpointQueue(hash, handled === null ? null : queueRecord(handled));
      // The offer reads `resumable`: keep it in step, or it offers a queue that is over.
      const held = resumable.value;
      if (held && written && hash === partitionHash && held.updatedAt === written.updatedAt) {
        resumable.value = written;
      }
    } catch (e) {
      console.warn('chain search: could not write the queue onto the checkpoint', e);
    }
  }

  /**
   * HOOK for the instant answer. When something outside a search (the precomputed answer, on the
   * branch that has one) thinks a different number of ascensions is better than the one a search
   * covers, it sets these and both search panels say so next to what they cover ("The instant answer
   * suggests 7 ascensions; this sweep only searches 5."). Left unset on this branch.
   */
  const suggestedCount = ref<number | null>(null);
  const suggestedRoute = ref<number[] | null>(null);
  /**
   * The count each screen's default ascension range follows (lib/ascRange.ts): the route the instant
   * answer's box leads with under "Prefer fewer ascensions", else its best (InstantRoute.vue sets it; null
   * without an answer). Fastest's Limits box reads `fastest` (else `suggestedCount`), By a date's Nearby
   * routes `date`.
   */
  const rangeCount = ref<{ fastest: number | null; date: number | null }>({ fastest: null, date: null });
  /** What the Limits box follows. */
  const limitsCount = computed(() => rangeCount.value.fastest ?? suggestedCount.value);

  /** Which limits read as the instant answer has them now (the grey hint beside the inputs). */
  const limitsFollowing = computed(() =>
    followingFields(
      { min: minPrestiges.value, max: maxPrestiges.value },
      limitsCount.value,
      limitsTouched.value
    )
  );
  /** The instant answer's route for each number of ascensions, fastest first (precompute: set by
   *  InstantRoute.vue on Fastest route; by the exact check's order once it is in). Smart search starts
   *  from the fastest of them inside the Limits box, and the Full sweep's Suggest boxes centres on
   *  them. */
  const instantRoutes = ref<number[][] | null>(null);

  /** Set by the panel that started the run when it will send the result itself at the end (Find and
   *  submit), so the progress bar on other tabs can say so. */
  const submitsWhenDone = ref(false);
  /** How the last automatic send went (Find and submit), for a panel opened after it: the run and
   *  its send outlive the panel that started them (AutoSendReport.vue). Cleared by the next Find. */
  const lastAutoSend = ref<{ kind: 'smart' | 'full' | 'by-date'; ok: boolean; text: string } | null>(null);

  // ------------------------------------------------------------------------- Send best so far
  //
  // A long run (By a date, a Full sweep: 10-20 h) used to send only when it ended. "Send best so far"
  // sends its best mid-run as a PROVISIONAL row and lets it carry on; the run's final send carries
  // `replaces` and takes that row's place (collector/README.md, "Provisional rows"). So does a second
  // best so far from the same run. Fastest and By a date each keep their own.

  /** The provisional row each screen's run has on the board, and the name it went under. Kept in the
   *  run's checkpoint, so a crash and a carry-on still replace it. */
  const provisionalRows = ref<{ fastest: ProvisionalRow | null; deadline: ProvisionalRow | null }>({
    fastest: null,
    deadline: null,
  });
  /** A carried-on run's provisional row, read from its checkpoint, until the run takes it at its start
   *  (`takeCarriedProvisional`). A fresh run takes nothing, so it never replaces another run's row. */
  let carriedProvisional: ProvisionalRow | null = null;
  /** A carried-on run's phone link (composables/useWatchLink.ts), read from its checkpoint like
   *  `carriedProvisional`, and taken at the same moment: a fresh run gets a fresh link. */
  let carriedWatch: WatchLinkState | null = null;
  /** The link the run about to start takes over (set where it takes its provisional row). */
  let runWatch: WatchLinkState | null = null;
  function takeCarriedWatch(): void {
    runWatch = carriedWatch;
    carriedWatch = null;
  }
  function takeCarriedProvisional(): ProvisionalRow | null {
    const held = carriedProvisional;
    carriedProvisional = null;
    return held;
  }
  function setProvisional(kind: 'fastest' | 'deadline', row: ProvisionalRow | null): void {
    provisionalRows.value = { ...provisionalRows.value, [kind]: row };
  }
  /**
   * The run that may Send best so far: set by the screen that started it for the length of the run
   * (`beginBestSoFar`), so a run started anywhere else (a sweep from Science) offers nothing. `consent`
   * is the name to send under once the player has agreed -- at Find and submit, or in the screen's box
   * during the run -- and null until then. `asked`: the progress bar's button was pressed without
   * consent, so the screen opens its consent box. `sendOnAgree`: that box was opened by a Send best
   * so far press (not by the automatic option), so ticking it sends at once: the press was the ask,
   * and a second press nobody knew was needed is how a best so far went unsent (review, 9 Oct).
   */
  const bestSoFar = ref<{
    kind: 'fastest' | 'deadline';
    consent: { nickname: string } | null;
    asked: boolean;
    sendOnAgree: boolean;
  } | null>(null);
  const bestSoFarSending = ref(false);
  /**
   * How the last Send best so far went, for the bar and the screen. Cleared when a run begins.
   * `pending`: not an outcome but what to do next ("tick the box in Before you send"), shown in neither
   * green nor red.
   */
  const bestSoFarStatus = ref<{ ok: boolean; text: string; pending?: boolean } | null>(null);
  let bestSoFarInFlight: Promise<unknown> | null = null;
  /** A clock for "You can send again in N min", ticking only while a run can send. */
  const bestSoFarNow = ref(Date.now());
  let bestSoFarTicker: ReturnType<typeof setInterval> | null = null;
  /** Whole minutes until this run may send its best so far again (one every 30 min); 0 when it may. */
  const bestSoFarWait = computed(() => {
    const run = bestSoFar.value;
    const at = run ? provisionalRows.value[run.kind]?.at : undefined;
    if (!at) return 0;
    const left = at + BEST_SO_FAR_GAP_MS - bestSoFarNow.value;
    return left > 0 ? Math.ceil(left / 60_000) : 0;
  });
  function beginBestSoFar(kind: 'fastest' | 'deadline', consent: { nickname: string } | null): void {
    bestSoFar.value = { kind, consent, asked: false, sendOnAgree: false };
    bestSoFarAccount = consentState.account;
    autoSendKept = stepAwayOptions.value.autoSendBest;
    // A run starting: a withdraw before it is in the agreement itself (the box is unticked, so Find and
    // submit is not offered); this run's own withdraw is what `shareWithdrawn` tracks from here.
    shareWithdrawn.value = false;
    bestSoFarStatus.value = null;
    bestSoFarNow.value = Date.now();
    bestSoFarStartedAt = bestSoFarNow.value;
    bestSoFarAuto.value = {
      lastKey: null,
      lastBest: null,
      lastDetail: null,
      lastFailAt: null,
      retryAt: null,
      lastSkipAt: null,
      failed: false,
      refused: null,
    };
    autoAsked = false;
    if (!bestSoFarTicker)
      bestSoFarTicker = setInterval(() => {
        bestSoFarNow.value = Date.now();
        // A hidden tab runs this about once a minute, which is plenty for sends 30 minutes apart.
        autoTick();
      }, 15_000);
  }
  function endBestSoFar(): void {
    bestSoFar.value = null;
    if (bestSoFarTicker) clearInterval(bestSoFarTicker);
    bestSoFarTicker = null;
  }
  /** The player agreed, in the screen's box, during the run (or changed the name it goes under). */
  function agreeBestSoFar(nickname: string): void {
    shareWithdrawn.value = false;
    if (bestSoFar.value)
      bestSoFar.value = { ...bestSoFar.value, consent: { nickname }, asked: false, sendOnAgree: false };
    if (bestSoFarStatus.value?.pending) bestSoFarStatus.value = null;
  }

  // ------------------------------------------------------------------------- Withdrawing the agreement
  //
  // Jordan, 15 Oct: withdrawing must stop future sends AT ONCE. The leaderboard agreement (or a science
  // sweep's "I understand") withdrawn in its box (ConsentBox.vue, composables/useConsent.ts) lands here
  // synchronously, and every gate reads live state: `submitsWhenDone` (the final send of Find and submit
  // and of a sweep), `bestSoFar.consent` (Send best so far and the automatic progress sends), and
  // `shareWithdrawn` (the final send a best so far on the board would otherwise be owed, and the
  // automatic option asking again or re-agreeing from that row). Kept results lose their recorded yes:
  // Send it now asks again. A send already on the wire is not called back.

  /** Withdrawn during this run (or since the last run began); a new yes (`agreeBestSoFar`) clears it. */
  const shareWithdrawn = ref(false);
  function withdrawShareConsent(): void {
    shareWithdrawn.value = true;
    submitsWhenDone.value = false;
    autoAsked = false;
    const run = bestSoFar.value;
    if (run) {
      bestSoFar.value = { ...run, consent: null, asked: false, sendOnAgree: false };
      bestSoFarStatus.value = {
        ok: false,
        pending: true,
        text: 'Withdrawn: nothing more is sent from this run, not even its result when it finishes.',
      };
    }
    if (pendingSends.value.some(p => p.consent)) {
      const was = pendingSends.value;
      pendingSends.value = was.map(p => (p.consent ? { ...p, consent: null } : p));
      void (async () => {
        try {
          const hash = await accountPartition();
          if (!hash) return;
          for (const p of pendingSends.value) if (was.find(x => x.id === p.id)?.consent) await keepPendingSend(hash, p);
        } catch {
          // the list in memory has it; a reload shows the recorded yes again, and the gate below still holds
        }
      })();
    }
  }
  watch(
    () => consentWithdrawals('leaderboard') + consentWithdrawals('scienceSweep'),
    () => withdrawShareConsent(),
    { flush: 'sync' }
  );
  /**
   * The result this run owes because a best so far of it is on the board (its result replaces that row),
   * or null. Not once the player withdrew: during this run, or (for a run carried on from before) an
   * explicit no on record for the account.
   */
  function owedRow(kind: 'fastest' | 'deadline'): ProvisionalRow | null {
    if (shareWithdrawn.value || consentDeclined('leaderboard')) return null;
    return provisionalRows.value[kind];
  }
  /** A carried-on run's recorded yes (its checkpoint's Find and submit) still holds: not withdrawn since. */
  function carriedYesHolds(): boolean {
    return !shareWithdrawn.value && !consentDeclined('leaderboard');
  }
  /**
   * Send best so far pressed before consent (`send`), or the automatic option wanting its yes: the
   * screen shows its consent box. A press also says so on the bar and under the button, so the
   * press never looks like it did nothing.
   */
  function askBestSoFar(send = false): void {
    const run = bestSoFar.value;
    if (!run) return;
    bestSoFar.value = { ...run, asked: true, sendOnAgree: run.sendOnAgree || send };
    if (send)
      bestSoFarStatus.value = {
        ok: false,
        pending: true,
        text: 'Not sent yet: tick the box under Run to agree, and it sends straight away.',
      };
  }
  /** Resolves once any best-so-far send in flight has its answer, so a final send that follows
   *  knows which row to replace. */
  async function bestSoFarSettled(): Promise<void> {
    if (bestSoFarInFlight) await bestSoFarInFlight.catch(() => {});
  }

  // Automatic best so far ("Stepping away?", search/bestSoFarAuto.ts): the rules are the pure
  // `autoDecision`; this holds the little state it needs and does the sending, on the ticker above.
  const bestSoFarAuto = ref<{
    /** The progress (`progressKey`) the row on the board carries, from any send this run made, and how
     *  the status line names its best (`bestLabel`: the finish date for Fastest, the TE for By a date)
     *  and the rest (`progressDetail`: "3,735 chains, CSV 2.1 MB"). */
    lastKey: string | null;
    lastBest: string | null;
    lastDetail: string | null;
    lastFailAt: number | null;
    retryAt: number | null;
    /** A due time passed with nothing new priced: not sent, said, next check one interval on. */
    lastSkipAt: number | null;
    failed: boolean;
    /** The collector's daily cap turned a send away: said on the line until the next send. */
    refused: AutoRefusal | null;
  }>({
    lastKey: null,
    lastBest: null,
    lastDetail: null,
    lastFailAt: null,
    retryAt: null,
    lastSkipAt: null,
    failed: false,
    refused: null,
  });
  let bestSoFarStartedAt = Date.now();
  /**
   * The account on screen when the run started, and its "send my progress" tick as last seen while it was on screen
   * (code review 22 Nov 2026, rel-composables-gaps-2): the tick follows the account on screen, so another account loaded
   * mid-run would turn its own choice on (or off) for this run. The run keeps its own account's.
   */
  let bestSoFarAccount = '';
  let autoSendKept = false;
  function autoSendBestOn(): boolean {
    if (bestSoFarAccount && consentState.account !== bestSoFarAccount) return autoSendKept;
    autoSendKept = stepAwayOptions.value.autoSendBest;
    return autoSendKept;
  }
  /** The box was opened by the automatic option (so unticking it can close the box again). */
  let autoAsked = false;

  /** The scheduling inputs now; null when no run here may send. */
  function autoInput():
    | (AutoInput & {
        lastBest: string | null;
        failed: boolean;
        lastDetail: string | null;
        refused: AutoRefusal | null;
      })
    | null {
    const run = bestSoFar.value;
    if (!run) return null;
    const p = runProgress.value;
    const here = !!p && (p.kind === 'by-date') === (run.kind === 'deadline');
    const a = bestSoFarAuto.value;
    return {
      now: bestSoFarNow.value,
      active: autoSendBestOn() && !!run.consent && here,
      everyMs: stepAwayOptions.value.autoSendEveryMin * 60_000,
      startedAt: bestSoFarStartedAt,
      lastSentAt: provisionalRows.value[run.kind]?.at ?? null,
      lastSentKey: a.lastKey,
      lastFailAt: a.lastFailAt,
      retryAt: a.retryAt,
      lastSkipAt: a.lastSkipAt,
      key: here ? progressKey(p) : null,
      sending: bestSoFarSending.value,
      lastBest: a.lastBest,
      failed: a.failed,
      lastDetail: a.lastDetail,
      refused: a.refused,
    };
  }
  /** The quiet line under the tick: "Last progress sent 4:20 pm (best 248; 3,735 routes, CSV 2.1 MB).
   *  Next in about 60 min." */
  const bestSoFarAutoLine = computed(() => {
    const run = bestSoFar.value;
    if (!run || !autoSendBestOn()) return '';
    if (!run.consent) return 'Waiting for your OK in the box under Run.';
    const i = autoInput();
    return i ? autoStatusLine(i) : '';
  });
  async function autoSend(): Promise<void> {
    const r = await sendBestSoFar();
    const a = bestSoFarAuto.value;
    if (r.ok) bestSoFarAuto.value = { ...a, lastFailAt: null, retryAt: null, failed: false, refused: null };
    // Refused for the leaderboard but stored: not tried again this run (the next would be refused the
    // same way), and the line says why with the code.
    else if (r.quarantined)
      bestSoFarAuto.value = { ...a, retryAt: Infinity, refused: { at: Date.now(), why: r.text.replace(/\.$/, '') } };
    else if (r.tooSoon)
      bestSoFarAuto.value = {
        ...a,
        retryAt: Date.now() + (r.retryAfter ?? 60) * 1000,
        ...(r.dailyCap ? { refused: { at: Date.now(), why: r.text.replace(/\.$/, '') } } : {}),
      };
    // Any other failure: the next try is one interval on.
    else bestSoFarAuto.value = { ...a, lastFailAt: Date.now(), failed: true };
  }
  /** One look at the schedule: gets the player's yes if it is missing, and sends when it is time. */
  function autoTick(): void {
    const run = bestSoFar.value;
    if (!run || !autoSendBestOn()) return;
    bestSoFarNow.value = Date.now();
    // Withdrawn: no send, no asking again, no yes taken back from the board's row. Only a new tick.
    if (!run.consent && shareWithdrawn.value) return;
    if (!run.consent) {
      // A carried-on run that already sent a row under a name has the player's yes for that name (not
      // once an explicit no is on record for the account: `owedRow`).
      const row = owedRow(run.kind);
      if (row) agreeBestSoFar(row.nickname);
      else if (!run.asked) {
        askBestSoFar();
        autoAsked = true;
      }
    }
    const i = autoInput();
    const decision = i && autoDecision(i);
    if (decision?.do === 'send') void autoSend();
    // Due, and nothing new priced: say so on the status line, and look again one interval on.
    else if (decision?.do === 'skip') bestSoFarAuto.value = { ...bestSoFarAuto.value, lastSkipAt: i!.now };
  }
  watch(
    () => autoSendBestOn(),
    on => {
      const run = bestSoFar.value;
      if (!run) return;
      if (on) autoTick();
      else if (autoAsked && !run.consent) bestSoFar.value = { ...run, asked: false };
      if (!on) autoAsked = false;
    }
  );
  // Any other load replacing the carried-on run's save (the header's refresh, Plan Next, a plan
  // from the library...) ends "on the run's own save": drop the notice and the run's pinned start.
  watch(
    () => useInitialStateStore().rawBackup,
    now => {
      // Null is the moment between a reset and the next save landing, not a replacement: acting on
      // it cleared the pin and then had no save time to move the start to.
      if (!now || !ownSaveBackup || !useUIStore().runSaveLoaded || toRaw(now) === ownSaveBackup) return;
      ownSaveBackup = null;
      useUIStore().runSaveLoaded = null;
      resetPlanStartTo((toRaw(now) as { approxTime?: number } | null)?.approxTime);
    }
  );
  /** The planner's save as loaded for a carried-on run, to notice when anything replaces it. */
  let ownSaveBackup: unknown = null;
  /** The stored save the current run is priced under ('' when it could not be stored). */
  let runInputsKey = '';
  /**
   * Set when the results on screen were priced on a run's OWN (older) save rather than the latest
   * one. They are right for that save, but the player has moved on since, so the panel offers to
   * re-price the fastest few on the latest save before anyone follows one.
   */
  const resultsFromOlderSave = ref<{ te: number; backupAt: number; planStart: number } | null>(null);
  const recheckingLatest = ref(false);
  const latestRecheck = ref<{
    rows: { chain: number[]; oldFinish: number; newFinish: number | null; newDays: number | null }[];
    te: number;
    at: number;
  } | null>(null);

  /**
   * The saved run currently loaded into the panel, when one is.
   *
   * Held so Resume knows which run's cache is in memory, and so the panel can explain WHY a run
   * cannot be resumed rather than just disabling a button.
   */
  const openedRun = ref<RunSummary | null>(null);
  /** Chains replayed from a checkpoint at the start of this run. They cost nothing to re-obtain,
   *  so they are counted separately from `chainsDone`, which is real simulation. */
  const chainsReplayed = ref(0);

  /**
   * Progress WITHIN the current batch, from the workers' own per-chain heartbeats.
   *
   * `chainsDone` only advances when a whole batch returns, and stage 6's widest sweep is a single
   * ~2200-chain request — so the display could sit motionless for half an hour while everything was
   * healthy. That is precisely what made a real hang invisible: an observed run held the same
   * numbers and the same stale ETA for eight and a half hours and looked no different from a long
   * batch. This moves while the batch runs.
   */
  const batchDone = ref(0);
  const batchTotal = ref(0);

  /**
   * Seconds the browser suspended this tab mid-run — time in which NOTHING progressed.
   *
   * Worth its own readout because it is invisible otherwise and it is the single biggest reason an
   * unattended run comes back with nothing done. Edge's sleeping tabs (and a machine going to
   * sleep) freeze the workers and the page's timers together; the run is not broken, it is simply
   * not running. The panel turns this into the instruction that actually fixes it.
   */
  const suspendedSeconds = ref(0);
  /** The single worst freeze, kept alongside the total: one long stall reads differently from many short ones. */
  const longestStallSeconds = ref(0);
  /** The space an exhaustive run covered, for the submission. Null for every staged run. */
  const searchSpace = ref<SearchSpace | null>(null);
  /** What kind of search the result on screen came from, set when THAT run started (or its saved run opened): the row's `level`
   *  reads this, never the live `searchSpace`, which belongs to whichever Exhaustive setup was last stated (a Fast row went out
   *  as 'exhaustive', 15 Oct). Null before any run: then the space decides, as before. */
  const runKindUsed = ref<'smart' | 'full' | null>(null);

  /**
   * Wall clock around the search, for the submission's run cost.
   *
   * Kept separate from `secondsPerChain`, which is a smoothed live estimate and deliberately
   * forgets the past. These two are the raw bookends, minus whatever `suspendedSeconds` says the
   * browser froze, so a run left in a background tab overnight does not report twelve hours of
   * "compute" it never did.
   */
  const runStartedAt = ref(0);
  const runEndedAt = ref(0);
  /** When the chain result on screen was found (ms): a run's end, or an opened saved run's save. */
  const chainResultAt = ref(0);
  /** The save the shown result priced, its own time in seconds (0: not known); for the card's "ran on ... on your save of ..." line. */
  const chainRunSaveAt = ref(0);
  /**
   * Whose that result (or the run going now) is: the partition hash of the player ID it ran for
   * (lib/accountHash.ts), '' when unknown. My Runs › Your latest run shows it only on that account (16 Oct
   * 2026: another account's run showed there). Never the ID itself.
   */
  const chainResultOwner = ref('');
  let chainOwnerSeq = 0;
  /** Tag the Fastest result about to be built with the account it is for. */
  function tagChainResult(playerId: string): void {
    const seq = ++chainOwnerSeq;
    chainResultOwner.value = accountHashNow(playerId);
    if (!chainResultOwner.value)
      void accountHash(playerId).then(h => {
        if (seq === chainOwnerSeq) chainResultOwner.value = h;
      });
  }

  /** Minutes actually spent searching, or null when this result did not come from a live run. */
  const runMinutes = computed(() => {
    if (!runStartedAt.value || !runEndedAt.value) return null;
    const elapsed = (runEndedAt.value - runStartedAt.value) / 1000 - suspendedSeconds.value;
    return elapsed > 0 ? elapsed / 60 : null;
  });

  /**
   * What the run cost this machine, for the collector. Null unless a live run finished here:
   * a result replayed from a checkpoint took no time to produce, and reporting that as a fast
   * machine would poison exactly the estimate this exists to improve.
   */
  const runCost = computed(() => {
    const minutes = runMinutes.value;
    if (minutes === null || chainsDone.value <= 0) return null;
    // A carried-on Full sweep's replayed chains took no time here: per chain is over the fresh ones,
    // and a carry-on that priced none has no cost of its own to report.
    const fresh = chainsDone.value - (searchSpace.value ? chainsReplayed.value : 0);
    if (fresh <= 0) return null;
    return {
      workers: averageWorkers.value,
      cores: typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : null,
      minutes,
      suspendedMinutes: suspendedSeconds.value / 60,
      longestStallMinutes: longestStallSeconds.value / 60,
      secondsPerChain: (minutes * 60) / fresh,
    };
  });

  /**
   * Worker-milliseconds spent so far this run, up to `workersChangedAt`. The worker count can change
   * mid-run (the slider stays live), so what a run cost is the TIME-WEIGHTED average, not whatever
   * the slider happened to say at the end: 4 hours on 4 workers and 10 minutes on 16 is a 4.4-worker
   * run, and reporting it as 16 would make this machine look four times slower than it is.
   */
  const workerMs = ref(0);
  const workersChangedAt = ref(0);

  /** Start the worker clock for a run, at the pool's size. */
  function startWorkerClock(): void {
    workerMs.value = 0;
    workersChangedAt.value = Date.now();
  }

  /** Bank the time spent at the old count before switching to a new one. */
  function bankWorkerTime(at = Date.now()): void {
    if (!workersChangedAt.value) return;
    workerMs.value += Math.max(0, at - workersChangedAt.value) * workersInPool.value;
    workersChangedAt.value = at;
  }

  /**
   * The By a date run's own worker clock and count. It used to share the three above with the
   * fastest run, so a By a date run after an unsent fastest result overwrote that result's worker
   * count, which goes to the board in `runCost`.
   */
  const deadlineWorkersInPool = ref(maxPoolSize());
  const deadlineWorkerMs = ref(0);
  const deadlineWorkersChangedAt = ref(0);
  function startDeadlineWorkerClock(): void {
    deadlineWorkerMs.value = 0;
    deadlineWorkersChangedAt.value = Date.now();
  }
  function bankDeadlineWorkerTime(at = Date.now()): void {
    if (!deadlineWorkersChangedAt.value) return;
    deadlineWorkerMs.value += Math.max(0, at - deadlineWorkersChangedAt.value) * deadlineWorkersInPool.value;
    deadlineWorkersChangedAt.value = at;
  }

  /** The run's time-weighted worker count, to one decimal. */
  const averageWorkers = computed(() =>
    timeWeightedWorkers(
      workerMs.value,
      workersChangedAt.value,
      workersInPool.value,
      runStartedAt.value,
      runEndedAt.value || Date.now()
    )
  );

  let pool: ChainSearchPool | null = null;

  /**
   * THE SLIDER STAYS LIVE DURING A RUN (2026-09-24). Moving it resizes the running pool: more workers
   * join from the next batch, and workers above a lower count are let go as soon as they are idle,
   * which gives their cores and memory back without throwing away a chain in progress. The rate
   * measurement is re-based at the change, because a smoothed seconds-per-chain from 4 workers says
   * nothing about 16.
   */
  //
  // Debounced: a slider being dragged from 4 to 16 is one change, not twelve log lines and twelve
  // rate resets.
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  function applyWorkerBudget(): void {
    resizeTimer = null;
    if (!pool || !isRunning.value) return;
    const before = workersInPool.value;
    const after = pool.resize(targetWorkers.value);
    if (after === before) return;
    bankWorkerTime();
    workersInPool.value = after;
    const why = tabHidden.value && backgroundWorkers.value > 0 ? ' (tab in the background)' : '';
    runLog.value.push(`--- workers: ${before} -> ${after}${why}`);
    secondsPerChain.value = 0;
    noteRate(chainsDone.value, true);
  }
  watch(targetWorkers, () => {
    // The deadline search has a pool of its own; the slider and the background-tab throttle reach it
    // too (they used to reach only the fastest-run pool). The guesses per round stay as the run
    // started (deadline.ts `parallel`), so a carry-on still replays; only the workers change.
    if (deadlinePool && deadlineRunning.value) {
      if (deadlineResizeTimer) clearTimeout(deadlineResizeTimer);
      deadlineResizeTimer = setTimeout(() => {
        deadlineResizeTimer = null;
        if (!deadlinePool) return;
        // The worker clock, as for the other runs: what a run cost is its time-weighted worker count.
        const after = deadlinePool.resize(targetWorkers.value);
        if (after !== deadlineWorkersInPool.value) {
          bankDeadlineWorkerTime();
          const before = deadlineWorkersInPool.value;
          runTimeline.updateTimeline(t => runTimeline.noteWorkerChange(t, Date.now(), before, after));
          deadlineWorkersInPool.value = after;
        }
      }, 400);
    }
    if (!pool || !isRunning.value) return;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(applyWorkerBudget, 400);
  });
  let deadlinePool: ChainSearchPool | null = null;
  let deadlineResizeTimer: ReturnType<typeof setTimeout> | null = null;

  let lastCheckpointAt = 0;
  let lastRateAt = 0;
  let lastRateChains = 0;
  /** The rate's heartbeat (lib/ratePause.ts): `Date.now()` of its last beat, and whether a pause was
   *  seen since the last sample (a gap in the beats, or the tab hidden). */
  let rateBeatAt = 0;
  let ratePaused = false;
  let rateBeat: ReturnType<typeof setInterval> | null = null;
  /** The time left's samples (`noteSweepSample`) start again too, at once rather than when the batch ends. */
  let samplesPaused = false;
  function markRatePaused(): void {
    ratePaused = true;
    samplesPaused = true;
  }
  function startRateBeat(): void {
    rateBeatAt = Date.now();
    ratePaused = false;
    if (rateBeat) return;
    rateBeat = setInterval(() => {
      if (!isRunning.value) {
        if (rateBeat) clearInterval(rateBeat);
        rateBeat = null;
        return;
      }
      const t = Date.now();
      if (t - rateBeatAt > PAUSE_GAP_MS) markRatePaused();
      rateBeatAt = t;
    }, RATE_BEAT_MS);
  }
  let partitionHash = '';
  /**
   * The account the Fastest run going now (or last) started on, for every write of that run: its checkpoints, its
   * result and its kept send (code review 22 Nov 2026, rel-chainsearch-2-1). `partitionHash` is the account on screen,
   * and a panel remounting after another ID loads moves it mid-run. By a date keeps its own in `runDeadline`.
   */
  let fastestRunHash = '';

  /** Seconds a fresh ascension sat on its first Integrity shift, measured as the last run started
   *  (search/rules.ts). Null until measured, and after a saved run is opened. */
  const integrityWait = ref<number | null>(null);
  /** LOW-TE OPENING (auto/lowTeOpening.ts): the fresh build's low-TE opening, from the
   *  same check (search/leg.ts `integrityCheck`); null when it takes the standard opening. */
  const integrityLowTe = ref<import('@/search/leg').LowTeOpeningInfo | null>(null);

  /**
   * The integrity check, on the run's own pool before a single chain is priced. False means the run
   * is refused and `error` says why and for how long; a wait past an hour but under a week runs,
   * with the same wording as a note, and flags the result for the flagged board.
   */
  async function checkIntegrity(p: ChainSearchPool): Promise<boolean> {
    stage.value = 'checking this account can build';
    const verdict = await gateIntegrity(p);
    if (verdict === 'block') {
      stage.value = 'idle';
      return false;
    }
    if (verdict === 'warn') runNotes.value = [...runNotes.value, integrityMessage(integrityWait.value!, cteParts())];
    return true;
  }

  /**
   * The measurement and refusal every run shares (Fastest/Insane through `checkIntegrity`, By a date
   * in `runDeadline`): sets `integrityWait` from the run's own pool, and on a block says why in
   * `error`. 'warn' runs on (the notice beside Start says it stalls).
   */
  async function gateIntegrity(p: ChainSearchPool): Promise<'ok' | 'warn' | 'block'> {
    const wait = await p.integrityWait();
    integrityWait.value = wait;
    // LOW-TE OPENING (auto/lowTeOpening.ts)
    integrityLowTe.value = p.integrityLowTe?.() ?? null;
    if (wait === null || wait <= INTEGRITY_WARN_SECONDS) return 'ok';
    if (wait > INTEGRITY_BLOCK_SECONDS) {
      error.value = integrityMessage(wait, cteParts());
      errorBeforeStart.value = true;
      return 'block';
    }
    return 'warn';
  }

  /**
   * The same integrity check, run AHEAD of any Start: on one background worker, as soon as a save
   * is loaded, so a stalled account says so the moment the panel opens instead of after the player
   * presses Start and waits for a pool to spin up. Keyed on what changes the answer (account, TE,
   * route start), so it runs once per loaded account, not on every render. Start still re-checks.
   */
  const integrityChecking = ref(false);
  let integrityKey = '';
  async function probeIntegrity(playerId: string): Promise<void> {
    if (isRunning.value || !playerId || !useInitialStateStore().rawBackup) return;
    const key = `${playerId}|${currentTE.value}|${planStart.value}`;
    if (key === integrityKey) return;
    integrityKey = key;
    integrityWait.value = null;
    integrityLowTe.value = null;
    integrityChecking.value = true;
    let probe: ChainSearchPool | null = null;
    let over = false;
    const work = (async () => {
      probe = await createChainSearchPool(collectInputs(), { size: 1 });
      // Given up on before the pool was made: it goes at once.
      if (over) probe.terminate();
      return probe.integrityWait();
    })();
    try {
      // Bounded (search/instantIntegrity.ts INTEGRITY_PROBE_MS): the instant answer is held back while this runs.
      const wait = await probeLimit(work);
      if (integrityKey === key) {
        integrityWait.value = wait;
        // LOW-TE OPENING (auto/lowTeOpening.ts)
        integrityLowTe.value = (probe as ChainSearchPool | null)?.integrityLowTe?.() ?? null;
      }
    } catch {
      // Not worth a message: Start runs the same check again and reports properly.
      work.catch(() => {});
    } finally {
      over = true;
      (probe as ChainSearchPool | null)?.terminate();
      if (integrityKey === key) integrityChecking.value = false;
    }
  }

  /**
   * "Continue my build-up" as the instant answer's tails (search/leg.ts `buildUpTailParams`): a few
   * seconds of simulation, so on one background worker, as the integrity check runs. Kept for the
   * same account, TE, route start and setting, and the same Setup the simulation reads (legContext: the hours when
   * shifts are held, and the silo trick; code review round 2, 22 Nov 2026, R7.1: they were left out, so a Setup edit
   * reused tails priced under the old one), so the instant answer asks once. Empty when the setting
   * never builds up (Finish without buying, Prestige now) or without a farm in the save.
   *
   * BUILD-UP MISSING (6 Nov 2026, Jordan's phone): a failure was [] here, silent and kept, and the instant answer then
   * said "prestige now" mid build-up. Now a failure says so (`failed`, search/instantFirstLegs.ts BuildUpTailsResult),
   * is logged, and is never kept: the next call asks the worker again.
   */
  let buildUpTailsMemo: { key: string; tails: Promise<BuildUpTailsResult> } | null = null;
  function buildUpTails(): Promise<BuildUpTailsResult> {
    const inputs = collectInputs();
    const mode = inputs.firstAscension ?? 'auto';
    if ((mode !== 'auto' && mode !== 'buildup') || !inputs.currentFarmState || !inputs.context.rawBackup)
      return Promise.resolve({ tails: [] });
    const raw = inputs.context.rawBackup as { approxTime?: number };
    // What legContext reads (search/leg.ts): the hours only when shifts are held for them (availabilityKey is '' for
    // none, as legContext's isConstrained), and the silo trick. Days off and no-prestige days are not read there.
    const held = inputs.deferShifts ? availabilityKey(inputs.availability) : '';
    const key = [
      raw.approxTime ?? '',
      inputs.currentTE,
      inputs.planStart,
      mode,
      held,
      inputs.siloTrick ? 'silo' : '',
      inputs.humilityStay ? 'humility' : '',
      inputs.humilityStayForSeconds ?? '',
      inputs.humilityShipsBackAt ?? '',
    ].join('|');
    if (buildUpTailsMemo?.key === key) return buildUpTailsMemo.tails;
    const tails = (async (): Promise<BuildUpTailsResult> => {
      let pool: ChainSearchPool | null = null;
      try {
        pool = await createChainSearchPool(inputs, { size: 1 });
        return { tails: await pool.buildUpTails() };
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        console.warn('chain search: could not work out the build-up for the instant answer', reason);
        return { tails: [], failed: true, reason };
      } finally {
        pool?.terminate();
      }
    })();
    const kept = { key, tails };
    buildUpTailsMemo = kept;
    // A failure is never kept (callers already waiting get it; the next call tries again).
    void tails.then(r => {
      if (r.failed && buildUpTailsMemo === kept) buildUpTailsMemo = null;
    });
    return tails;
  }

  /**
   * A fresh build at `te` from `start` on this account (search/liveCell.ts), for the instant answer
   * above its table's top: a few seconds of simulation, so on one background worker, as the build-up's
   * tails run. Empty on failure.
   */
  async function liveFreshBuilds(te: number, start: number): Promise<BuildParams[]> {
    let pool: ChainSearchPool | null = null;
    try {
      pool = await createChainSearchPool(collectInputs(), { size: 1 });
      return (await pool.liveFresh?.(te, start)) ?? [];
    } catch {
      return [];
    } finally {
      pool?.terminate();
    }
  }

  /**
   * This account's Clothed TE, part by part, for the "can't be planned yet" advice: its best earnings
   * set, colleggtibles, Lab Upgrade and permit, from the save loaded now. Null without a save.
   */
  function cteParts(): CteParts | null {
    const initialStateStore = useInitialStateStore();
    const raw = initialStateStore.rawBackup;
    if (!raw) return null;
    const inv = readInventory();
    // Pending Truth Eggs are claimed at the next ascension -- the fresh one this is about -- so they
    // count. Loading through the planner already rolls them in (and clears them here); any still
    // listed are the ones it didn't, capped at 98 an egg as the roll-up caps them.
    let pending = 0;
    for (const [egg, p] of Object.entries(initialStateStore.initialTePending ?? {}) as [string, number][]) {
      const earned = (initialStateStore.initialTeEarned as Record<string, number>)[egg] ?? 0;
      if (p > 0) pending += Math.max(0, Math.min(98, earned + p) - earned);
    }
    const opts = {
      truthEggs: currentTE.value + pending,
      colleggtibleModifiers: getSimulationContext().colleggtibleModifiers,
      labUpgradeLevel: initialStateStore.epicResearchLevels['cheaper_research'] ?? 0,
      proPermit: raw.game?.permitLevel === 1,
    };
    const bare = calculateClothedTEForSet([], opts);
    const total = inv.earnings ? calculateClothedTEForSet(inv.earnings, opts) : bare;
    return {
      total,
      te: currentTE.value,
      pending,
      gear: total - bare,
      colleggtibles: cteFromColleggtibles(opts.colleggtibleModifiers),
      lab: cteFromLabUpgrade(opts.labUpgradeLevel),
      permit: opts.proPermit ? 0 : multiplierToTE(0.5),
    };
  }

  /** What the panels show about the integrity check before a run: nothing when healthy. */
  const integrityNotice = computed(() => {
    const wait = integrityWait.value;
    if (wait === null || wait <= INTEGRITY_WARN_SECONDS) return null;
    const blocked = wait > INTEGRITY_BLOCK_SECONDS;
    return { blocked, text: integrityMessage(wait, blocked ? cteParts() : null) };
  });
  const integrityBlocked = computed(() => !!integrityNotice.value?.blocked);
  /** A start refused for the integrity block says exactly what the notice beside every Start already
   *  says; the panels show it once (a player saw the same paragraph twice, one above the other). */
  const errorIsIntegrityNotice = computed(
    () => !!error.value && errorBeforeStart.value && error.value === integrityNotice.value?.text
  );

  /** The player said to run on the older save anyway (see ui.ts `staleBackup`). Kept across a
   *  retry that fails the same way; a different failure asks again. */
  const staleBackupAccepted = ref(false);
  watch(
    () => useUIStore().staleBackup,
    () => (staleBackupAccepted.value = false)
  );
  const staleBackupBlocked = computed(() => !!useUIStore().staleBackup && !staleBackupAccepted.value);

  /** Why a result belongs on the flagged board rather than the main one. */
  function submissionFlags(): SubmissionFlag[] {
    const flags: SubmissionFlag[] = [];
    if ((integrityWait.value ?? 0) > INTEGRITY_WARN_SECONDS) flags.push('integrity-stall');
    if (bestDays.value > DECADES_LONG_DAYS) flags.push('decades-long');
    if (resultIssues.value.some(i => i.level === 'error')) flags.push('contradicts-itself');
    return flags;
  }
  let runFingerprint = '';
  /** Set at the top of `startExhaustive`/`start`, so `noteRate` can persist the first live-measured
   *  rate without every caller having to thread a player ID through it. */
  let currentPlayerId = '';

  /**
   * Recent-weighted s/chain, NOT a lifetime average, and measured per PHASE.
   *
   * Per-chain cost varies by stage rather than randomly: the coarse scan is one wide batch
   * with heavy prefix sharing (~1.5 s/chain measured), descent's early axes simulate every
   * trailing leg and its late axes simulate few (16-25 s/chain). A lifetime average lags
   * every transition.
   *
   * `reset` matters more than it looks. The coarse scan counts 0..372 and the driver then
   * starts its own counter at 1, so without a baseline reset the driver's first sample was
   * charged the WHOLE coarse scan - one observed run reported 552.4 s/chain and "~56d 16h
   * left" for work that actually runs at ~16 s/chain.
   */
  function noteRate(done: number, reset = false): void {
    const now = Date.now();
    if (reset) {
      lastRateAt = now;
      lastRateChains = done;
      startRateBeat();
      return;
    }
    const d = done - lastRateChains;
    if (d <= 0) return;
    // A sample across a pause (a phone in the background) is no speed: start the clock again from here,
    // for the kept s/chain and the time left's samples alike (lib/ratePause.ts).
    if (spansPause({ now, lastBeatAt: rateBeatAt, lastSampleAt: lastRateAt, paused: ratePaused })) {
      ratePaused = false;
      lastRateAt = now;
      lastRateChains = done;
      rateBeatAt = now;
      sweepChainSamples.value = [];
      noteSweepSample();
      return;
    }
    const observed = (now - lastRateAt) / 1000 / d;
    const wasUnset = !secondsPerChain.value;
    secondsPerChain.value = secondsPerChain.value
      ? secondsPerChain.value * (1 - RATE_ALPHA) + observed * RATE_ALPHA
      : observed;
    lastRateChains = done;
    lastRateAt = now;
    // The rate is wall-clock per chain WITH this many workers running; the estimate needs both.
    rateWorkers.value = workersInPool.value;
    noteSweepSample();

    // The first real measurement for this run beats whatever a pre-run benchmark guessed — record
    // where it came from, and persist it the same way `benchmarkMachine` does, so a live-measured
    // rate also survives a reload rather than only the button's own probe.
    // The chains it was measured on are the batches' (`d`), not `done`: a carried-on run's `done`
    // starts at its replayed chains, and "Measured on this machine · 4,394 chains" counted those.
    // Kept again once settled (RATE_SETTLE_SAMPLES): it used to be kept from the first sample only,
    // the coarse scan's pace, so the next visit's estimate started from a rate several times too fast.
    // The first sample is still kept, so a run too short to settle leaves what it measured.
    if (wasUnset) {
      liveSamples = 0;
      liveChains = 0;
      rateSource.value = 'live';
    }
    if (rateSource.value === 'live' && liveSamples < RATE_SETTLE_SAMPLES) {
      liveSamples++;
      liveChains += d;
      benchmarkedAt.value = now;
      benchmarkChainCount.value = liveChains;
      if (currentPlayerId && (liveSamples === 1 || liveSamples === RATE_SETTLE_SAMPLES)) {
        saveChainBenchmark(currentPlayerId, {
          secondsPerChain: secondsPerChain.value,
          source: 'live',
          at: now,
          chainCount: liveChains,
          workers: workersInPool.value,
          currentTE: currentTE.value,
          finalTE: finalTE.value,
        });
      }
    }
  }
  /** Live samples and the chains in them since the s/chain estimate was last unset (`noteRate`);
   *  RATE_SETTLE_SAMPLES (nothing being measured) until a run's first sample. */
  let liveSamples = RATE_SETTLE_SAMPLES;
  let liveChains = 0;

  /**
   * True when a run has finished (or stopped) having simulated chains, and none of them finishes.
   *
   * `bestDays` stays at 0 while nothing has been priced, and a run whose every candidate was
   * rejected never prices anything — so without this the panel would sit on "0.000 d" and look
   * like it was still starting up. It is a real outcome and deserves a real message.
   *
   * Not only a milestone outcome, which is what this first covered: an account whose first leg
   * never finishes building rejects every chain in any space. A run that failed has its own
   * message in `error`, so it is excluded here.
   */
  const noFeasibleChain = computed(
    () => !isRunning.value && !error.value && chainsDone.value > 0 && bestDays.value <= 0
  );

  function noteBatch(done: number, total: number): void {
    batchDone.value = done;
    batchTotal.value = total;
    noteSweepSample();
  }

  /** `[unix ms, fresh chains priced]` for a Full sweep's or a Smart search's time left (search/sweepEstimate.ts):
   *  fresh is priced this session, not replayed from a checkpoint, so a carry-on's rate starts from nothing.
   *  A Smart search's count is the driver's, which never includes what it replayed. */
  const sweepChainSamples = ref<[number, number][]>([]);
  function noteSweepSample(): void {
    if (!isRunning.value) return;
    // After a pause, the time left's rate starts again from here: a sample across it read "21 h left" until
    // the batch in flight came back (lib/ratePause.ts).
    const list = sweepChainSamples.value;
    const lastAt = list.length ? list[list.length - 1][0] : 0;
    if (lastAt && spansPause({ now: Date.now(), lastBeatAt: rateBeatAt, lastSampleAt: lastAt, paused: samplesPaused }))
      sweepChainSamples.value = [];
    samplesPaused = false;
    const full = !!searchSpace.value;
    const next = addChainSample(
      sweepChainSamples.value,
      Date.now(),
      full ? chainsDone.value + batchDone.value : chainsDone.value,
      full ? chainsReplayed.value : 0
    );
    if (next !== sweepChainSamples.value) sweepChainSamples.value = next;
  }
  /**
   * ONE time left for a Full sweep, for its panel's Est. wall clock and the progress bar on every
   * tab: the whole queue's (the chain running and the ones queued after it), over the rate of the
   * chains really priced this session. Null when no Full sweep is running.
   */
  const sweepLeft = computed<SweepTimeLeft | null>(() => {
    const space = searchSpace.value;
    if (!isRunning.value || !space) return null;
    const q = sweepQueue.value;
    const queued = q.at >= 0 && q.counts?.length === q.total && q.ascensions?.length === q.total;
    return sweepTimeLeft({
      samples: sweepChainSamples.value,
      done: chainsDone.value + batchDone.value,
      total: chainsEstimated.value,
      ascensions: space.maxAscensions,
      queue: queued ? { at: q.at, counts: q.counts!, ascensions: q.ascensions! } : null,
    });
  });

  /**
   * Bar fill, 0..1.
   *
   * FULL when the run finished, whatever the counter says. `chainsEstimated` is an UPPER BOUND —
   * coordinate descent stops the moment no checkpoint moves — so a run that starts from an already
   * converged chain legitimately ends after a fraction of it. An observed run showed
   * `DONE  99 / ~606 chains` with the bar at 16%, which reads as "it gave up", when in fact it had
   * finished and simply had nothing left to try.
   */
  const progressFraction = computed(() => {
    if (finishedCleanly.value) return 1;
    if (!chainsEstimated.value) return 0;
    return Math.min(1, chainsDone.value / chainsEstimated.value);
  });

  /** A Smart search's time left (lib/smartTimeLeft.ts): the routes left to its upper bound
   *  over the windowed rate of the routes priced this session, not the per-batch `secondsPerChain`, which
   *  swings with each batch's cost. Null when no Smart search is running. */
  const smartLeft = computed<{ seconds: number | null; measuring: boolean } | null>(() => {
    if (!isRunning.value || searchSpace.value) return null;
    const length = bestChain.value.length || seedChain.value.length;
    return smartTimeLeft({
      samples: sweepChainSamples.value,
      done: chainsDone.value,
      // What this level typically prices here, not the upper bound (lib/fastTypical.ts): the bound only with nothing kept.
      total: typicalTotal(chainsEstimated.value, runTypicalShares, chainsDone.value, DEFAULT_SHARES[runKindLevel]),
      // Until 2 minutes are measured (a run's start, or after a pause): this run's own s/chain when it has one,
      // else the typical speed on these workers.
      plannedSecondsPerChain:
        secondsPerChain.value || sweepSeconds(1, workersInPool.value, workerSecondsPerChain(length)),
    });
  });
  /** Live remaining-time estimate for a Smart search, seconds. Zero until real work has been timed. */
  const secondsRemaining = computed(() => (smartLeft.value?.measuring ? 0 : (smartLeft.value?.seconds ?? 0)));

  /**
   * The TE every search starts from: the TE of the state the workers PRICE.
   *
   * Workers price from `createBaseEngineState(null)` (engine/adapter.ts), whose `teEarned` is the
   * initial-state store's `initialTeEarned` -- the loaded save, after any pending TE is rolled up.
   * This used to sum the action snapshot instead, and while the planner was rebuilding after a new
   * save landed (`clearAll(_, true)` keeps the old start action; the recalculation is async) the
   * two disagreed: board row 07e3dbf0 said it started from 135 TE and was priced from 196, and got
   * the tier-13 heuristic for a sub-190 start on top. Same store, same sum as `collectInputs`
   * (`pricedTE`), so the number on the screen is the number the run uses.
   */
  const currentTE = computed(() => sumTE(useInitialStateStore().initialTeEarned));
  /**
   * The target box's commit (TargetTeBox.vue; spec-targette, 13 Nov 2026): the guard is here, not only in the box. A
   * whole number from your TE + 1 up to 490 becomes the target; anything else, or any value while a search runs, changes
   * nothing (the last good target is kept) and comes back as the words to show. '' when taken.
   */
  function commitFinalTE(n: number): string {
    if (isRunning.value) return TARGET_TE_WORDS.running;
    const range = targetTeRange(currentTE.value);
    if (!(Number.isInteger(n) && n >= range.min && n <= range.max)) return TARGET_TE_WORDS.invalid(range, finalTE.value);
    if (finalTE.value !== n) finalTE.value = n;
    return '';
  }

  /**
   * The TE the planner treats as NOW: its initial snapshot (what `setInitialSnapshot` and `importPlan`
   * build from the save), else the start action's end state. Never the last action's: with a plan in
   * the Manual Planner that is the plan's END TE, which is not a fault and must not block a search.
   * Not used for pricing; only compared against the save, to catch a planner that has not caught up
   * with a new save yet (`saveNotReady`): a rebuild in progress, or a reconcile refresh.
   */
  const plannerTE = computed(() => {
    const a = useActionsStore();
    const now = a._initialSnapshot ?? a.actions.find(x => x.type === 'start_ascension')?.endState ?? null;
    return sumTE(now?.teEarned);
  });

  /**
   * The TE the LOADED SAVE reports, as opposed to the TE the search will start from.
   *
   * `currentTE` above sums the action snapshot, which reflects whatever plan or action history is
   * loaded; this sums `initialTeEarned`, which the backup reader writes straight from the save.
   * They are normally the same number twice. When they are not, the search is planning from a
   * different account than the one you are looking at -- see the `te-mismatch` check in
   * search/health.ts, which is the fault that prompted all of this.
   */
  const backupTE = computed(() => sumTE(useInitialStateStore().initialTeEarned));

  /**
   * Why no search may start right now because the save is not settled, or '' when it is.
   *
   * A search reads the save and the planner in one go. While a fresh save is loading (the Auto
   * Planner tab, a Science card link, a new player id, a reconcile refresh) the stores are part
   * old, part new, and a run started then is priced on one save and labelled with another. So every
   * Find waits: while the page is loading, the planner is initialising or recalculating, or the
   * planner's TE still disagrees with the save's by more than the te-mismatch tolerance.
   */
  const saveNotReady = computed(() => {
    const actions = useActionsStore();
    if (useUIStore().loading || actions.isPlanInitializing || actions.isRecalculating || actions.pendingRecalculate) {
      return SAVE_STILL_LOADING;
    }
    // A Manual plan opened from the library or a file holds the stores (search/saveStart.ts): never search from it.
    if (useUIStore().screenPlayerId && storesHoldPlan({ source: useInitialStateStore().setupSource })) return PLAN_NOT_SAVE;
    if (useInitialStateStore().rawBackup && Math.abs(plannerTE.value - backupTE.value) > TE_MISMATCH_TOLERANCE) {
      return `Your planner (${plannerTE.value} TE) doesn't match your loaded save (${backupTE.value} TE) yet. Wait a moment, or reload your save, then try again.`;
    }
    return '';
  });
  /** Refuse a start while `saveNotReady` says so; true when refused. */
  function refuseUnsettledSave(): boolean {
    const why = saveNotReady.value;
    if (!why) return false;
    error.value = why;
    errorBeforeStart.value = true;
    return true;
  }

  /** Route start, taken from the Auto Planner tab's own scheduling inputs so the two agree. A plan's
   *  duration depends on (chain, route start) jointly — comparing chains scored from different
   *  starts is meaningless, which is why the whole run pins one. */
  const planStart = computed(() => {
    if (planStartPin.value) return planStartPin.value;
    return plannerStart.value ?? Math.floor(Date.now() / 1000);
  });

  /**
   * Where the route start comes from, for the start's provenance (search/startProvenance.ts): 'handoff' when it
   * is a search's own start handed back (the pin of a run carried on or an older save, or the boxes as
   * `applyChain` wrote them), 'override' when the player set the start boxes (Joo's start-time override),
   * else 'now'.
   */
  function planStartSource(): PlanStartSource {
    if (planStartPin.value) return 'handoff';
    const s = useAutoPlannerStore();
    if (!s.startDate || !s.startTime) return 'now';
    if (handedOffBoxes && handedOffBoxes.date === s.startDate && handedOffBoxes.time === s.startTime) return 'handoff';
    return s.startTimeOverride ? 'override' : 'now';
  }
  /** The start boxes as `applyChain` last wrote them from a search's own start (`planStartSource`). */
  let handedOffBoxes: { date: string; time: string } | null = null;

  /**
   * Why the instant answer must wait, or '' when the save for the account on screen is set up the Auto
   * Planner's way (search/startProvenance.ts `startWaitOf`): never on a restored Manual draft, an account
   * switch's quick load (claimed TE only), another account's stores or a save loaded underneath without a
   * set-up. Allan's "36 h faster" (22 Oct 2026) was the instant answer run on the draft.
   */
  const startWait = computed<StartWait>(() => {
    const init = useInitialStateStore();
    const ui = useUIStore();
    return startWaitOf({
      screenPlayerId: ui.screenPlayerId,
      storesPlayerId: init.playerId,
      source: init.setupSource,
      lastBackupTime: init.lastBackupTime,
      saveTime: backupSecondsOf(init.rawBackup),
      loading: ui.loading,
    });
  });

  /** Where this start comes from, read now: the stores' set-up, the save's TE and time, the planner's eggs,
   *  the route start's source (`Submission.start`, `InstantRecord.start`). The tab's age is added at send. */
  function startProvenanceNow(): StartProvenance {
    const init = useInitialStateStore();
    return startProvenanceOf({
      source: init.setupSource,
      rawBackup: init.rawBackup,
      eggs: init.initialEggsDelivered,
      plan: planStartSource(),
      typedTE: typedStartTE(init.rawBackup),
    });
  }
  /**
   * R8 (client brief section 6): the typed starting TE's total when the planner prices from it for the account priced,
   * else null. The same test as lib/teOverrideAccount.ts `plannerStartTEOf` and the banner (useTEOverrideBanner.ts):
   * an override, a loaded account, and the override set up for that account (chainSearch.teSrc.spec.ts compares them).
   */
  function typedStartTE(raw: unknown): number | null {
    const planner = useAutoPlannerStore();
    const override = planner.teOverride;
    const account = accountOf(raw);
    if (!(override && account && planner.teOverrideAccount === account)) return null;
    return (['curiosity', 'integrity', 'humility', 'resilience', 'kindness'] as const).reduce((sum, egg) => sum + (override[egg] ?? 0), 0);
  }

  /** The Auto Planner's own start, or null when it has none (the plan is then timed from now). */
  const plannerStart = computed<number | null>(() => {
    const s = useAutoPlannerStore();
    const tz = s.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!s.startDate || !s.startTime) return null;
    return getLocalTimestampInTimezone(s.startDate, s.startTime, tz);
  });

  /**
   * The route start a resumed run was priced against, held to the SECOND.
   *
   * The Auto Planner's start boxes only hold minutes, and a run timed "from now" was fingerprinted
   * with seconds, so writing its start back into those boxes could never reproduce the fingerprint.
   * The pin carries the exact value; the boxes are set as well so every panel shows the same start.
   * Dropped the moment the boxes stop holding exactly what `pinPlanStart` wrote -- the player typed
   * or cleared a start, which is a new problem, not the resumed one. Compared as STRINGS, not by
   * reading the boxes back as a time: near a DST change that read-back is off by an hour, which
   * dropped the pin mid-resume and priced half a run from one start and half from another.
   */
  const planStartPin = ref(0);
  let pinnedBoxes: { date: string; time: string } | null = null;
  watch(
    () => [useAutoPlannerStore().startDate, useAutoPlannerStore().startTime] as const,
    ([date, time]) => {
      if (planStartPin.value && (!pinnedBoxes || date !== pinnedBoxes.date || time !== pinnedBoxes.time)) {
        planStartPin.value = 0;
        pinnedBoxes = null;
      }
    }
  );
  // And when another player's save is loaded: the pin is one run's own start, carried on for the
  // player whose run it was, and must not go on timing the next player's plans (28-29 Sep edge
  // cases). The boxes keep what they show; only the pin, and with it the carry-on rules, go.
  watch(
    () => accountOf(useInitialStateStore().rawBackup),
    (now, before) => {
      if (before && now !== before && planStartPin.value) {
        planStartPin.value = 0;
        pinnedBoxes = null;
      }
    }
  );

  /**
   * The first-ascension setting a run from `start` prices under (search/firstAscension.ts): the
   * setting, except that a route starting more than an hour from now has no ascension of the save's to
   * continue and starts fresh, as Classic offers continue only then. Not for a pinned start: that is
   * a run being carried on, which keeps the setting it was priced under (its stored inputs carry it).
   */
  function firstAscensionFor(start = planStart.value, mode = firstAscension.value): FirstAscension {
    if (planStartPin.value || !continueStartRule.value) return mode;
    return firstAscensionAt(mode, start, Math.floor(Date.now() / 1000));
  }
  /** Whether `firstAscensionFor` applies the one-hour rule. Off only on the command line
   *  (scripts/siteRun.ts), where the same command has to give the same answer whenever it runs. */
  const continueStartRule = ref(true);

  /** Put a run's own route start back, in the store and in the Auto Planner's boxes. */
  function pinPlanStart(ts: number): void {
    if (!ts || ts === planStart.value) return;
    const planner = useAutoPlannerStore();
    const tz = planner.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const [d, t] = formatInZone(ts, tz).split(' ');
    if (!d || !t) return;
    pinnedBoxes = { date: d, time: t };
    planner.startDate = d;
    planner.startTime = t;
    // Not "now" any more: shown in the start boxes (Joo's override, fcc9e764), and Single run's Generate
    // keeps it instead of restarting from the current time.
    planner.startTimeOverride = true;
    planStartPin.value = ts;
  }

  /** The run inputs that decide whether a checkpoint can resume -- the fingerprint without its
   *  route start, which resuming restores. The panels re-check for a resumable run when it moves. */
  const resumeInputsKey = computed(() => withPlanStart(fingerprint(''), 0));

  /** "Route start goes back to 2026-09-28 22:14" when resuming `fp` would move it, else null. */
  function planStartRestoreNote(fp: string | undefined): string | null {
    const ts = fingerprintPlanStart(fp);
    if (!ts || ts === planStart.value) return null;
    return showDateTime(ts, planTimezone());
  }

  /**
   * True when the Auto Planner has no start date/time and the plan is therefore timed from NOW.
   *
   * Quietly consequential, and it bit a real user twice in one evening. Route start is part of the
   * run fingerprint, so an unset one moves every time the page reloads: a 778-chain checkpoint
   * became unreachable after a rebuild (start slid from 10:39 to 17:44), and the same chain then
   * reported 737.269 d instead of 737.564 d — not an improvement, just a stopwatch started seven
   * hours later. Both finish on the same instant, which is why the panel tells you to compare
   * finish dates.
   */
  /**
   * The route start the CURRENT results were computed against, pinned when the run began.
   *
   * Needed because `planStart` falls back to "now" when the Auto Planner has no start set, and the
   * Auto Planner then restores a CACHED start on mount — so the two can silently disagree. Observed:
   * a search ran against Sep 9 19:04 while the plan built from its answer used Sep 3 21:29, six days
   * apart, which makes every date in the built plan answer a different question. `applyChain` pins
   * the planner to this value so the plan is built for the problem the search actually solved.
   */
  const planStartUsed = ref(0);

  /**
   * The route start the results being described were priced from, for the shortlist, the submission,
   * the sent-already key and the CSV: the run's own (`planStartUsed`), or -- for a CSV of a stored
   * checkpoint's entries, with nothing priced in this tab -- the start in that checkpoint's
   * fingerprint. These all fell back to the Route start box before, so an opened run with no start
   * in its fingerprint, or a CSV of the stored checkpoint, was dated from whatever the box said at
   * click time. The box only when no run has any start at all.
   */
  function resultsPlanStart(checkpoint?: SearchCheckpoint | null): number {
    if (checkpoint) return fingerprintPlanStart(checkpoint.fingerprint) || planStartUsed.value || planStart.value;
    return planStartUsed.value || fingerprintPlanStart(openedRun.value?.fingerprint) || planStart.value;
  }

  /**
   * The settings a run STARTED with, for its record (BobSki's ee34f753, found 5 Oct): the search
   * prices with the inputs snapshotted at its start, but the submission, the recheck and the CSV used
   * to read these live, so switching playing hours off before sending labelled a scheduled run "any
   * time" while its legs carried the waits. Null until a run starts here (a run opened from the
   * library falls back to the live values, which opening it has just set from the run).
   */
  interface RunSettings {
    effort: EffortTier;
    /** As priced: Classic's one-hour rule already applied (`firstAscensionFor`). Saved runs and
     *  answers from before 9 Oct carry `forceContinue` instead; `settingsOf` reads either. */
    firstAscension: FirstAscension;
    availability: Availability | null;
    deferShifts: boolean;
    /** Setup's silo trick (absent on settings kept before 10 Nov 2026: off). */
    siloTrick?: boolean;
    timeOff: TimeOffDates[];
    /** No prestige on these days (absent on settings kept before 24 Oct 2026: none). */
    noPrestige?: TimeOffDates[];
  }
  const runSettingsUsed = ref<RunSettings | null>(null);
  function snapshotSettings(): RunSettings {
    return {
      effort: effort.value,
      firstAscension: firstAscensionFor(),
      availability: availability.value ? (JSON.parse(JSON.stringify(availability.value)) as Availability) : null,
      deferShifts: deferShifts.value,
      siloTrick: siloTrick.value,
      timeOff: JSON.parse(JSON.stringify(timeOff.value)) as TimeOffDates[],
      noPrestige: JSON.parse(JSON.stringify(noPrestige.value)) as TimeOffDates[],
    };
  }
  /** The finished or running search's own settings, else the live ones. */
  const usedSettings = (): RunSettings => runSettingsUsed.value ?? snapshotSettings();
  /** Stored settings (a saved run's, a saved answer's) as RunSettings: ones from before 9 Oct carry
   *  `forceContinue`, true for Continue Asc. and false for Fastest. */
  function settingsOf(st: unknown): RunSettings | null {
    if (!st || typeof st !== 'object') return null;
    const rest = { ...(st as RunSettings & { forceContinue?: boolean }) };
    delete rest.forceContinue;
    return { ...rest, firstAscension: readFirstAscension(st as { forceContinue?: boolean }) };
  }

  const planStartIsNow = computed(() => !planStartPin.value && plannerStart.value === null);

  /** The chain the search starts from: whatever the user has typed in the Auto Planner's Target TE
   *  field. `autoplan.py` reaches its own seed with a coarse subset scan (stage 2, measured 15 min
   *  for 372 chains) plus a ladder check; that stage is NOT ported yet, so the seed comes from the
   *  user instead. See the honesty note in ChainSearchPanel.vue. */
  /** Overrides the Auto Planner's Target TE field. The panel's own "starting chain" box writes
   *  here: it used to be a read-only readout, so the only way to change the seed was to find the
   *  Target TE field in a different card - and a seed of "206 490" cannot reach a 7-prestige
   *  answer, because descent only MOVES checkpoints and the probe adds at most one. */
  const seedOverride = ref('');

  /** The instant answer's fastest route inside the Limits box, as typed checkpoints, or ''. */
  const instantSeed = computed(() => {
    const fit = (instantRoutes.value ?? []).find(
      r => r.length >= minPrestiges.value && r.length <= maxPrestiges.value && r[r.length - 1] === finalTE.value
    );
    return fit ? fit.slice(0, -1).join(' ') : '';
  });

  /** The instant answer's route at each count it lists, fastest first, for Fast's check of the other
   *  counts (driver.ts stage 4c). Only routes to this target; the driver keeps those inside the limits. */
  const instantCountSeeds = computed(() =>
    (instantRoutes.value ?? []).filter(r => r.length > 1 && r[r.length - 1] === finalTE.value).map(r => [...r])
  );

  /** A typed starting route's stops split by anything not a digit: spaces, commas (also full-width), arrows, a
   *  trailing comma (Kenzie, 9 Nov 2026: the boxes open the full keyboard on a phone now). */
  const SEED_SPLIT = /[^0-9.]+/;

  const seedChain = computed(() => {
    const raw = (seedOverride.value.trim() || instantSeed.value || useAutoPlannerStore().targetTE || '')
      .trim()
      .split(SEED_SPLIT)
      .map(Number)
      .filter(n => Number.isFinite(n) && n > 0);
    // A checkpoint at or below current TE is not an ascension anyone can perform, and asking the
    // simulator to reach a target already behind it is what produced the bare "Chain search worker
    // error": the seed box happily held "135" on a 159 TE account.
    const chain = usableCheckpoints(raw, currentTE.value, finalTE.value);
    if (chain.length) return [...chain, finalTE.value];

    // Nothing usable typed. Do NOT fall through to a bare `[finalTE]`: that is a one-ascension
    // chain, descent only moves checkpoints, and the count probe adds at most one, so the Limits
    // box asking for 5-8 could never be satisfied from it. Build a chain of the right length.
    return defaultSeedChain({
      currentTE: currentTE.value,
      finalTE: finalTE.value,
      minPrestiges: minPrestiges.value,
      maxPrestiges: maxPrestiges.value,
    });
  });

  /** The lock a run uses: the box's value as a whole number, leaving one stop of the route free, as the box's max
   *  allows (code review 22 Nov 2026, R2.4: a typed value above it reached the driver, which then moved a locked
   *  stop). The panel says this number. */
  const pinUsed = computed(() => clampPin(pin.value, seedChain.value.length));

  /**
   * True when what was typed is nothing but the final target (or beyond it): a single ascension
   * straight to the end, which is not a chain to search. The seed builder above would quietly swap
   * in a chain of its own, so the run searched something nobody asked for; now the panel refuses
   * and points at the classic Auto-AP, which plans exactly that one ascension.
   */
  const singleAscensionAsked = computed(() => {
    const raw = (seedOverride.value.trim() || useAutoPlannerStore().targetTE || '')
      .trim()
      .split(SEED_SPLIT)
      .map(Number)
      .filter(n => Number.isFinite(n) && n > 0);
    // "Find a starting chain for me" ignores what was typed, so there is nothing to refuse then.
    return !findSeedFirst.value && raw.length > 0 && raw.every(n => n >= finalTE.value);
  });

  /** Said when the typed starting chain was not in ascending order or repeated a value: the search
   *  sorts it and drops the repeats, and a seed it quietly rearranged is not the one typed. */
  const seedTidyNote = computed(() => {
    if (findSeedFirst.value) return '';
    const raw = (seedOverride.value.trim() || useAutoPlannerStore().targetTE || '')
      .trim()
      .split(SEED_SPLIT)
      .map(Number)
      .filter(n => Number.isFinite(n) && n > 0);
    if (!seedTidied(raw, currentTE.value, finalTE.value)) return '';
    const chain = usableCheckpoints(raw, currentTE.value, finalTE.value);
    return `Your starting route wasn't in order, or repeated a value, so it was sorted and the repeats dropped. It starts from ${[...chain, finalTE.value].join(' ')}.`;
  });

  /** Why the current seed cannot produce an answer inside the Limits box, or null when it can.
   *  Probe-aware: Exact and Very high's probe, and Fast's check of the other counts, reach one either side. */
  const seedIssue = computed(() =>
    findSeedFirst.value
      ? null
      : seedChainIssue(seedChain.value, minPrestiges.value, maxPrestiges.value, {
          // Fast's check of the other counts reaches one either side of the seed too.
          countProbe: EFFORT[effort.value].countProbe || EFFORT[effort.value].otherCounts,
        })
  );

  /**
   * The saved run library. Separate from `resumable`, which is one crash-recovery slot tied to an
   * exact fingerprint; these are kept deliberately and reload at any time. See search/runLibrary.ts.
   */
  const savedRuns = ref<RunSummary[]>([]);

  async function refreshSavedRuns(playerId: string): Promise<void> {
    const hash = await hashID(playerId);
    savedRuns.value = await listRuns(hash);
    await refreshKeptSaves(hash);
  }

  /**
   * Keep the run on screen in Saved runs. The same run saved again (search/runLibrary.ts `runIdentity`: same kind,
   * target, route, save and inputs) replaces its entry, saved now, under the name it had unless one is typed.
   */
  async function saveCurrentRun(playerId: string, label?: string): Promise<RunSummary | null> {
    if (!bestChain.value.length || bestDays.value <= 0) return null;
    const hash = await hashID(playerId);
    // The save it was priced from, kept while the run is saved (search/keptSaves.ts).
    const save = await entrySaveFor(hash, {
      inputsKey: openedRun.value ? openedRun.value.inputsKey : runInputsKey,
      backupAt:
        accountUsed?.backupTime ??
        (openedRun.value ? null : ((runBackupUsed as { approxTime?: number } | null)?.approxTime ?? null)),
      te: runTEUsed ?? currentTE.value,
      save: openedRun.value?.save,
    });
    const summary = await saveRun(hash, {
      save,
      label: label?.trim() || defaultRunLabel(finalTE.value, bestChain.value, bestDays.value),
      named: !!label?.trim(),
      currentTE: runTEUsed ?? currentTE.value,
      // The run's own target -- its chain ends there -- not the target box as it reads now, which the
      // player may have changed since the run finished.
      finalTE: bestChain.value[bestChain.value.length - 1] ?? finalTE.value,
      effort: effort.value,
      seedChain: seedUsed(),
      bestChain: bestChain.value,
      bestDays: bestDays.value,
      entries: allEntries(),
      bestLegs: bestLegs.value,
      runLog: runLog.value,
      complete: finishedCleanly.value,
      // What it was searching and under what inputs. Without these a saved run can be LOOKED AT and
      // not picked back up -- which is how an interrupted overnight run became an afternoon of
      // re-pricing chains that were already sitting in the file.
      ...(searchSpace.value ? { space: searchSpace.value } : {}),
      ...(runNoteUsed.value ? { runNote: runNoteUsed.value } : {}),
      settings: usedSettings() as RunSummary['settings'],
      // An opened saved run keeps ITS identity; anything else is the run that just ran.
      fingerprint: openedRun.value?.fingerprint ?? (runFingerprint || fingerprint(playerId)),
      ...((openedRun.value ? openedRun.value.inputsKey : runInputsKey)
        ? { inputsKey: openedRun.value ? openedRun.value.inputsKey : runInputsKey }
        : {}),
    });
    await refreshSavedRuns(playerId);
    await pruneKept(hash);
    return summary;
  }
  /** The run on screen is in Saved runs (Save this run says Saved ✓): what `saveCurrentRun` would file it under. The
   *  save is read as there (its stored key, else when the game took it); a save only `entrySaveFor` finds, and no
   *  key, reads as none here, so the button may say Save this run for a run that is saved: pressing it then
   *  refreshes the entry, never a second one. */
  const currentRunSaved = computed(() => {
    if (!bestChain.value.length || bestDays.value <= 0) return false;
    const opened = openedRun.value;
    const inputsKey = (opened ? opened.inputsKey : runInputsKey) || undefined;
    const backupAt = opened
      ? (opened.save?.backupAt ?? null)
      : (accountUsed?.backupTime ?? (runBackupUsed as { approxTime?: number } | null)?.approxTime ?? null);
    const fp = opened?.fingerprint ?? (runFingerprint || (currentPlayerId ? fingerprint(currentPlayerId) : ''));
    const key = runIdentity({
      finalTE: bestChain.value[bestChain.value.length - 1] ?? finalTE.value,
      effort: effort.value,
      bestChain: bestChain.value,
      space: searchSpace.value ?? undefined,
      fingerprint: fp || undefined,
      inputsKey,
      save: typeof backupAt === 'number' ? { key: '', te: 0, backupAt } : null,
    });
    // No fingerprint known here (a result shown before any run recorded one): matched on the rest.
    return key !== null && savedRuns.value.some(r => runIdentity(fp ? r : { ...r, fingerprint: undefined }) === key);
  });

  /**
   * Reload a saved run into the panel as a finished result.
   *
   * Does NOT restart anything: the cache, the best chain and the log are restored and the panel
   * renders them exactly as it would at the end of the run that produced them. The shape chart and
   * the runners-up read the same cache, so both come back too.
   */
  async function openSavedRun(playerId: string, id: string): Promise<boolean> {
    // Recorded here as well as when a run starts. `resumeBlocker` compares the saved run's
    // fingerprint against the CURRENT inputs, and it needs a player id to compute one -- without
    // this it had none until a search had already run, so the guard silently passed and a run whose
    // route start had since moved looked perfectly resumable. Measured: changing the start date
    // after opening a saved run left `canResumeOpenedRun` true.
    currentPlayerId = playerId;
    const summary = savedRuns.value.find(r => r.id === id);
    const body = await loadRun(await hashID(playerId), id);
    if (!summary || !body) return false;
    // Code review 22 Nov 2026, rel-chainsearch-1-2: nor the last run's leg spill. Kept, this run's full CSV and uploaded
    // table asked it for every route without legs in memory (by route key: the other run's rows), and `spillNew` wrote
    // this run's legs into it. Let go here; the next run opens the account's file again (`restoreLegSpill`). A spill
    // the CLI set itself is left as it is.
    if (!legSpillSet.fastest && legSpills.fastest) {
      const old = legSpills.fastest;
      legSpills.fastest = null;
      legSpillFor.fastest = '';
      // A background full-CSV upload of the last run may still be reading it: closed once that is done.
      const reading = bigCsvBusy;
      void (async () => {
        await reading?.catch(() => null);
        await old.close().catch(() => {});
      })();
    }
    spilled = new WeakSet();
    const owner = await accountHash(playerId);
    // Another run on screen: sending it must not replace the last run's best so far.
    setProvisional('fastest', null);

    resetChartData();
    liveCache = body.entries;
    coarseCache = [];
    // Restored so the panel can say what this run covered, and so Resume has a space to hand back
    // to `startExhaustive`. Absent on a staged run and on anything saved before library version 2.
    searchSpace.value = summary.space ? { ...summary.space } : null;
    runKindUsed.value = summary.space ? 'full' : 'smart';
    runSweepTag = null;
    // Its own settings, so sending or downloading it after opening labels it with them (older saved
    // runs carry none and fall back to Your setup as it is now), never the last search's.
    runSettingsUsed.value = settingsOf(summary.settings);
    // Its own save's moment and TE when that save is still kept, so re-sending an opened run is not
    // filed as a what-if against whichever newer save the tab holds now (the rest of the account
    // fields still come from the loaded save; the gear rarely changes between the two).
    {
      const own = runSaveFor(summary.inputsKey);
      runBackupUsed = null;
      runTEUsed = summary.currentTE;
      runSeedUsed = summary.space ? [] : summary.seedChain?.length ? [...summary.seedChain] : null;
      runCounts.value = null;
      // Else the save the run keeps for good (keptSaves.ts), whose moment and TE are the same facts.
      const kept = own?.backupAt ? own : summary.save?.backupAt ? summary.save : null;
      // Never this tab's start provenance: the run began elsewhere, and how it began was not kept with it.
      accountUsed = kept
        ? { ...accountFields(summary.currentTE), backupTime: kept.backupAt, backupTE: kept.te, start: null }
        : null;
    }
    runNoteUsed.value = summary.runNote;
    runNote.value = summary.runNote ?? '';
    integrityWait.value = null;
    integrityLowTe.value = null;
    openedRun.value = summary;
    chainResultAt.value = summary.savedAt || 0;
    chainRunSaveAt.value = runSaveFor(summary.inputsKey)?.backupAt ?? summary.save?.backupAt ?? 0;
    chainOwnerSeq++;
    chainResultOwner.value = owner;
    // Its own start, for "Build this plan": that pins the planner to `planStartUsed`, which still
    // held whichever run last went in this tab. Unknown (no fingerprint): don't pin at all.
    planStartUsed.value = fingerprintPlanStart(summary.fingerprint) ?? 0;
    // Banners about the PREVIOUS results (a carry-on on an older save, its re-check) don't apply.
    resultsFromOlderSave.value = null;
    latestRecheck.value = null;
    // Code review 22 Nov 2026, rel-chainsearch-1-5: nor do the last live run's end-of-run recheck prices. Kept, a
    // send of this run priced its rechecks with that run's days, dated from this run's start.
    recheckPriced = new Map();
    recheckState.value = null;
    bestChain.value = [...summary.bestChain];
    bestDays.value = summary.bestDays;
    bestLegs.value = body.bestLegs;
    runLog.value = [...body.runLog];
    chainsDone.value = body.entries.length;
    chainsEstimated.value = body.entries.length;
    csvRows.value = body.entries.length;
    error.value = null;
    errorBeforeStart.value = false;
    stoppedEarly.value = !summary.complete;
    stage.value = summary.complete ? 'done' : 'stopped';
    // A reloaded run took no time HERE, so its cost is not this machine's and must not be submitted
    // as though it were.
    runStartedAt.value = 0;
    runEndedAt.value = 0;
    refreshShortlist(true);
    return true;
  }

  /**
   * An interrupted exhaustive run this machine can carry straight on with.
   *
   * `resumable` is the raw checkpoint; this is the narrower question the panel asks: is there one,
   * did it not finish, and does it know what it was searching. The last part is what a checkpoint
   * written before `space` existed cannot answer -- it still replays if you happen to set up the
   * identical space by hand, but it cannot offer to do it for you.
   */
  const crashedRun = computed(() => {
    const cp = resumable.value;
    if (!cp?.space) return null;
    if (!cp.complete) return cp;
    // A finished chain of a queue that still has chains to run: carrying on runs the rest.
    const q = readSweepQueue(cp.queue);
    return q && queueNext(q) >= 0 ? cp : null;
  });
  /** The queue a carry-on of `crashedRun` continues, when it was one chain of several. */
  const crashedQueue = computed(() => {
    const q = readSweepQueue(crashedRun.value?.queue);
    if (!q) return null;
    const next = queueNext(q);
    return next >= 0 ? { record: q, next } : null;
  });

  /**
   * Put a run's settings back from its fingerprint: target, keep going, schedule (hours, days,
   * timezone, shift holding), milestones and time off. What carrying on needs so the player does
   * not have to set everything up again from memory.
   */
  function applyRunSettings(fp: string): void {
    // A run's settings, not the player's: never remembered (lib/setupMemory.ts).
    muteSetupMemory(() => applyRunSettingsNow(fp));
  }
  function applyRunSettingsNow(fp: string): void {
    const set = fingerprintSettings(fp);
    if (!set) return;
    finalTE.value = set.final;
    setFirstAscension(set.firstAscension);
    const planner = useAutoPlannerStore();
    if (set.availability) {
      scheduleEnabled.value = true;
      availableFrom.value = set.availability.fromHour;
      availableTo.value = set.availability.toHour;
      // As the run had them, none ticked included: filling in all seven fingerprints as a different
      // schedule (`avail0123456` against `availall`) and the carry-on was refused for it.
      availableDays.value = [...set.availability.days];
      blockedHours.value = set.availability.blocked ? validBlocked(set.availability.blocked) : null;
      if (set.availability.timezone && planner.timezone !== set.availability.timezone) {
        planner.timezone = set.availability.timezone;
      }
      if (set.deferShifts !== null) deferShifts.value = set.deferShifts;
    } else {
      scheduleEnabled.value = false;
    }
    siloTrick.value = !!set.siloTrick;
    milestones.value = set.milestones.map(m => ({ ...m }));
    const tz = planTimezone();
    timeOff.value = set.timeOff.map(w => ({
      from: formatInZone(w.from, tz).slice(0, 10),
      // Windows end at the start of the day after the last one away.
      to: formatInZone(w.to - 1, tz).slice(0, 10),
    }));
    noPrestige.value = (set.noPrestige ?? []).map(w => ({
      from: formatInZone(w.from, tz).slice(0, 10),
      to: formatInZone(w.to - 1, tz).slice(0, 10),
    }));
  }

  /** "Carrying on puts back: the final target; the time off" -- what a resume would change, if anything. */
  function settingsRestoreNote(fp: string | undefined): string {
    if (!fp || !currentPlayerId) return '';
    const changes = fingerprintChanges(fp, fingerprint(currentPlayerId)).filter(c => !c.startsWith('TE was'));
    return changes.length ? changes.join('; ') : '';
  }

  /**
   * Get a run ready to carry on, and return the exact inputs its workers should be given.
   *
   * With its save kept, the workers get that stored payload itself, so the carried-on half is priced
   * on precisely the farm the first half was. The planner is switched to that save as well, so
   * everything that describes the run -- the CSV header, the submission, Apply -- describes the same
   * save; target, shift handling and route start are put back from it too.
   *
   * Without one (a run from before saves were kept, or a body that did not survive), it falls back
   * to the old rule: carry on onto the CURRENT save only if it still matches, under the run's clock.
   *
   * Returns the inputs, 'current' to carry on with the current save, or null (with `error` set) to
   * stop. The settings a save does not carry are checked BEFORE anything is switched, so a refusal
   * never leaves the planner quietly sitting on an older save.
   */
  async function prepareToCarryOn(
    playerId: string,
    record: { fingerprint?: string; inputsKey?: string; runNote?: string; provisional?: unknown; watch?: unknown }
  ): Promise<SearchInputs | 'current' | null> {
    // Everything it puts back is the run's: never remembered as the player's setup (lib/setupMemory.ts).
    // A refusal drops the best-so-far row and phone link it read (code review 22 Nov 2026, rel-chainsearch-1-6): the
    // next fresh run would take them, its final send replacing another run's row. The reads below stay as they are
    // (search/doneProvisional.spec.ts pins them).
    try {
      const r = await muteSetupMemory(() => prepareToCarryOnNow(playerId, record));
      if (!r) {
        carriedProvisional = null;
        carriedWatch = null;
      }
      return r;
    } catch (e) {
      carriedProvisional = null;
      carriedWatch = null;
      throw e;
    }
  }
  async function prepareToCarryOnNow(
    playerId: string,
    record: { fingerprint?: string; inputsKey?: string; runNote?: string; provisional?: unknown; watch?: unknown }
  ): Promise<SearchInputs | 'current' | null> {
    // The run's own note comes back with it (the box is what the carried-on run captures).
    if (record.runNote !== undefined) runNote.value = record.runNote;
    // And its best so far on the board, which its final send must still replace (taken at its start),
    // unless the run's final send already replaced it (search/doneProvisional.ts).
    carriedProvisional = stillOpen(readProvisionalRow(record.provisional));
    // And its phone link, so the phone the player already set up keeps following it.
    carriedWatch = readWatchLinkState(record.watch);
    partitionHash = partitionHash || (await hashID(playerId));
    // Never another account's run, whatever the player id says (see `accountOf`).
    if (await fromOtherAccount(partitionHash, record.inputsKey)) {
      error.value = `This run can't carry on: ${OTHER_ACCOUNT}.`;
      return null;
    }
    const inputs =
      record.inputsKey && runSaveFor(record.inputsKey) ? await loadRunInputs(partitionHash, record.inputsKey) : null;

    if (!inputs?.context?.rawBackup) {
      // No stored save: it can only carry on with the current one, so the TE must still match. The
      // settings it can put back itself.
      const locked = record.fingerprint ? lockedChanges(record.fingerprint, fingerprint(playerId)) : [];
      if (locked.length) {
        error.value = `This run's save isn't stored on ${thisDevice()}, and ${locked.join('; ')}, so it can't carry on.`;
        return null;
      }
      if (record.fingerprint) applyRunSettings(record.fingerprint);
      const ts = fingerprintPlanStart(record.fingerprint);
      if (ts) pinPlanStart(ts);
      return 'current';
    }

    // The settings the save does not carry -- schedule, time off, milestones, target -- put back
    // from the run's own fingerprint, rather than asking the player to re-enter them.
    if (record.fingerprint) applyRunSettings(record.fingerprint);

    const stored = inputs.context.rawBackup as { approxTime?: number };
    const loaded = useInitialStateStore().rawBackup as { approxTime?: number } | null;
    // Already on that very save (a reload with nothing new synced): nothing to switch.
    const sameSave = !!loaded && loaded.approxTime === stored.approxTime && currentTE.value === inputs.currentTE;
    if (!sameSave) {
      try {
        // Loaded on demand: it pulls in the whole save loader, which only a carry-on needs.
        const { initPlanFuture } = await import('@/lib/modes/planFuture');
        await initPlanFuture(playerId, inputs.context.rawBackup);
      } catch (e) {
        error.value = `This run's stored save could not be loaded (${describeRunError(e)}). Reload your save and press Run again.`;
        return null;
      }
    }
    finalTE.value = inputs.final;
    // The run's own setting, from the inputs it was priced with: one started as forceContinue true
    // (before 9 Oct) carries on as Continue Asc., never as today's default.
    setFirstAscension(readFirstAscension(inputs));
    if (typeof inputs.deferShifts === 'boolean') deferShifts.value = inputs.deferShifts;
    // A run priced before the setting existed had none: off.
    siloTrick.value = !!inputs.siloTrick;
    pinPlanStart(inputs.planStart);
    const left = record.fingerprint ? settingsChanges(record.fingerprint, fingerprint(playerId)) : [];
    if (left.length) {
      // Should not happen now that the settings are put back; says which if it ever does.
      error.value = `Couldn't put this run's settings back exactly (${left.join('; ')}). Check them and try again.`;
      return null;
    }

    if (!sameSave) {
      const backupAt = runSaveFor(record.inputsKey)?.backupAt ?? stored.approxTime ?? 0;
      const ui = useUIStore();
      ui.runSaveLoaded = { te: inputs.currentTE, backupAt };
      // Deliberately older, not stale: the notice for this case is `runSaveLoaded`.
      ui.staleBackup = null;
      ownSaveBackup = toRaw(useInitialStateStore().rawBackup);
      resultsFromOlderSave.value = { te: inputs.currentTE, backupAt, planStart: inputs.planStart };
      latestRecheck.value = null;
    }
    return inputs;
  }

  /** Carry on an interrupted run from its checkpoint. The durations replay inside
   *  `startExhaustive`; this only has to hand back the space the checkpoint recorded.
   *  `next`: the next chain of the checkpoint's queue instead, when the checkpoint's own chain was
   *  already finished and recorded -- with the run's save, settings and phone link, but not its best
   *  so far on the board, which that chain's own result already replaced. */
  async function resumeCrashedRun(
    playerId: string,
    next?: ExhaustiveSpec,
    opts: { recheck?: boolean } = {}
  ): Promise<boolean> {
    const cp = crashedRun.value;
    const sp = cp?.space;
    if (!cp || !sp || busy.value) return false;
    carryOnCount++;
    preparing.value = true;
    let own: SearchInputs | 'current' | null;
    try {
      // The last run's background work first, before the carry-on's save and stores replace what it reads.
      await settleBackground();
      own = await prepareToCarryOn(playerId, cp);
    } finally {
      preparing.value = false;
    }
    if (!own) return false;
    if (next) {
      carriedProvisional = null;
      await startExhaustive(
        playerId,
        { ...next, ...(next.bands ? { bands: next.bands.map(b => [...b]) } : {}) },
        { own: own === 'current' ? undefined : own, recheck: !!opts.recheck }
      );
      return true;
    }
    await startExhaustive(
      playerId,
      {
        lo: sp.range?.lo ?? 0,
        hi: sp.range?.hi ?? 0,
        step: sp.range?.step ?? 1,
        minAsc: sp.minAscensions,
        maxAsc: sp.maxAscensions,
        minGap: sp.minGap,
        ...(sp.mode === 'bands' && sp.bands?.length ? { bands: sp.bands.map(b => [...b]) } : {}),
      },
      { own: own === 'current' ? undefined : own, recheck: !!opts.recheck }
    );
    return true;
  }

  /**
   * Why the loaded run can or cannot be continued, in a form the panel can print.
   *
   * Three separate reasons, kept separate on purpose. "Finished" and "saved before this was
   * possible" and "your settings have changed since" are different situations with different
   * answers, and collapsing them into a disabled button teaches the player nothing.
   */
  const resumeBlocker = computed<string | null>(() => {
    const run = openedRun.value;
    if (!run) return 'no run is loaded';
    if (run.complete) return 'this run finished, so there is nothing left to price';
    if (!run.space) {
      return 'this run was saved before the space was recorded, so there is nothing to continue from. Set the same ranges and press Run Custom again, and anything it already priced will be replayed';
    }
    if (!currentPlayerId) return 'no player id, so there is no way to check the run is still valid';
    // With its own save stored, the run carries on with that save, not the current one; only the
    // settings a save does not carry can stop it.
    if (runSaveFor(run.inputsKey)) {
      const locked = run.fingerprint ? lockedChanges(run.fingerprint, fingerprint(currentPlayerId)) : [];
      return locked.filter(c => !c.startsWith('TE was')).join('; ') || null;
    }
    if (run.fingerprint) {
      // Settings are put back on resume; only a different player or TE stops a run with no save.
      const locked = lockedChanges(run.fingerprint, fingerprint(currentPlayerId));
      if (!locked.length) return null;
      // The route start is NOT a reason: resuming puts the run's own start back (`resumeOpenedRun`).
      // It used to be the commonest one -- with no start set, the plan is timed from the moment the
      // page loaded, so every reload "changed" it and no interrupted run could ever be picked up.
      return `${locked.join('; ')}, and its save isn't stored, so its durations describe a different farm. If a number looks wrong, your backup may not have loaded fresh: reload it and check. Otherwise start a new run`;
    }
    return null;
  });

  const canResumeOpenedRun = computed(() => resumeBlocker.value === null);

  /**
   * Continue an unfinished saved run where it stopped.
   *
   * The entries are already in `liveCache` from `openSavedRun`; `startExhaustive` replays anything
   * it finds there whose key is in the space, so this only has to hand back the SAME space the run
   * was enumerating. Handing back the panel's current form instead would be a different search that
   * happened to reuse a cache.
   */
  async function resumeOpenedRun(playerId: string): Promise<boolean> {
    const run = openedRun.value;
    if (!run?.space || !canResumeOpenedRun.value) return false;
    const sp = run.space;
    if (busy.value) return false;
    carryOnCount++;
    preparing.value = true;
    let own: SearchInputs | 'current' | null;
    try {
      own = await prepareToCarryOn(playerId, run);
    } finally {
      preparing.value = false;
    }
    if (!own) return false;
    await startExhaustive(
      playerId,
      {
        lo: sp.range?.lo ?? 0,
        hi: sp.range?.hi ?? 0,
        step: sp.range?.step ?? 1,
        minAsc: sp.minAscensions,
        maxAsc: sp.maxAscensions,
        minGap: sp.minGap,
        ...(sp.mode === 'bands' && sp.bands?.length ? { bands: sp.bands.map(b => [...b]) } : {}),
      },
      { own: own === 'current' ? undefined : own }
    );
    return true;
  }

  async function deleteSavedRun(playerId: string, id: string): Promise<void> {
    const hash = await hashID(playerId);
    await deleteRun(hash, id);
    await refreshSavedRuns(playerId);
    await pruneKept(hash);
  }

  /** Rewrite the seed box so the chain sits inside the Limits box. Drives the panel's one-click fix. */
  function fitSeedToLimitsNow(): void {
    seedOverride.value = fitSeedToLimits(seedChain.value, minPrestiges.value, maxPrestiges.value)
      .slice(0, -1)
      .join(' ');
  }

  /** Chains the coarse scan will price, or 0 when it is not going to run. */
  const coarseChains = computed(() => {
    if (!findSeedFirst.value) return 0;
    try {
      return planCoarseGrid({
        currentTE: currentTE.value,
        final: finalTE.value,
        minPrestiges: minPrestiges.value,
        maxPrestiges: maxPrestiges.value,
      }).chains;
    } catch {
      return 0; // no room for a grid; findStartingChain will report it properly
    }
  });

  /** An UPPER BOUND, not a target. Descent stops when no axis moves, so a run routinely
   *  finishes well short of this - one measured run ended at 483 of an estimated 606. The
   *  coarse scan is added when it is enabled: without it the estimate was derived from the
   *  chain typed into Target TE and read "~101" for a run about to price 372 in stage 2. */
  const estimateForCurrentSettings = computed(() => {
    // With the coarse scan on, the post-scan chain length is what stages 4+ work on, and
    // that is the scan's ladder pick - unknown up front. Its own grid spans 5-8 prestiges,
    // so price stages 4+ against the middle of that rather than the typed chain.
    const n = findSeedFirst.value ? 6 : Math.max(1, seedChain.value.length - 1);
    return coarseChains.value + estimateChains(n, EFFORT[effort.value], otherCountsPlan.value.counts);
  });

  /**
   * What Nearby routes would cost at a level on THIS computer (the level bar's "How long", the user,
   * 12 Oct 2026): its chain bound at that effort, at this machine's measured speed when it has one
   * (a run or a benchmark), else the board's typical speed for routes this long, on the worker count
   * set now. An upper bound, like the chains: the search stops as soon as nothing moves.
   */
  function smartEstimate(tier: EffortTier): {
    chains: number;
    typical: number | null;
    /** Where `typical` came from: this device's finished runs, or the level's built-in share (Fast's). */
    typicalFrom: 'here' | 'default' | null;
    seconds: number;
    measured: boolean;
  } {
    const n = Math.max(1, seedChain.value.length - 1);
    const cfg = EFFORT[tier];
    const counts = cfg.otherCounts ? plannedCountsFor(seedChain.value.length) : [];
    const chains = estimateChains(n, cfg, counts);
    // Priced at what this level really prices on this device (lib/fastTypical.ts); with nothing kept, the level's
    // built-in share (Fast's); the bound only for a level with neither.
    const shares = typicalShares.value[tier];
    const fallback = DEFAULT_SHARES[tier];
    const typicalFrom = shares?.length ? 'here' : fallback ? 'default' : null;
    const typical = typicalFrom ? typicalCount(chains, shares, fallback) : null;
    const measured = secondsPerChain.value > 0 && rateWorkers.value > 0;
    const ws = measured
      ? workerSecondsFromRate(secondsPerChain.value, rateWorkers.value)
      : workerSecondsPerChain(seedChain.value.length);
    return { chains, typical, typicalFrom, seconds: sweepSeconds(typical ?? chains, workerBudget.value, ws), measured };
  }
  /** Each level's routes priced over its bound in this device's last finished runs (lib/fastTypical.ts). */
  const typicalShares = ref<TypicalShares>({});
  /** The running Smart search's kept shares and level, read as it started. */
  let runTypicalShares: number[] | undefined;
  let runKindLevel: EffortTier = 'quick';

  /**
   * Fast's check of the other ascension counts (driver.ts stage 4c) as the run will plan it: which
   * counts, and roughly how many chains that adds (already inside `estimateForCurrentSettings`).
   * Empty on Exact and Very high, which run the count probe instead.
   */
  const otherCountsPlan = computed<{ counts: number[]; chains: number }>(() => {
    const cfg = EFFORT[effort.value];
    if (!cfg.otherCounts) return { counts: [], chains: 0 };
    const counts = plannedCountsFor(findSeedFirst.value ? 7 : seedChain.value.length);
    return { counts, chains: estimateOtherCountChains(counts, cfg) };
  });
  function plannedCountsFor(seedLen: number, extraSeeds: readonly (readonly number[])[] = []): number[] {
    return plannedCountChecks({
      seedLen,
      minLen: minPrestiges.value,
      maxLen: maxPrestiges.value,
      final: finalTE.value,
      currentTE: currentTE.value,
      seeds: [...instantCountSeeds.value, ...extraSeeds],
    });
  }

  /**
   * The ascension counts the last Smart search searched from (driver `countsProbed`, the seed's
   * first) and the limits it ran under: for the CSV and diagnostics, and so "a longer route might
   * win" stays quiet about counts the run already checked (LongerRouteHint.vue). Null for a Full
   * sweep, a saved run, or before any run.
   */
  const runCounts = ref<{ counts: number[]; min: number; max: number } | null>(null);
  /** The limits the staged run going (or last run) started under, for its checkpoint. */
  let runLimits: { min: number; max: number } = { ...DEFAULT_LIMITS };

  function fingerprint(playerId: string): string {
    return fingerprintRun({
      playerId,
      planStart: planStart.value,
      currentTE: currentTE.value,
      final: finalTE.value,
      firstAscension: firstAscensionFor(),
      availability: availability.value,
      milestones: activeMilestones.value,
      deferShifts: deferShifts.value,
      siloTrick: siloTrick.value,
      humilityStay: humilityStay.value,
      ...humilityShips.value,
      timeOff: timeOffWindows(timeOff.value, planTimezone()),
      noPrestige: timeOffWindows(noPrestige.value, planTimezone()),
    });
  }

  /** Drop stored saves nothing unfinished refers to: the checkpoint slot, the moved-aside runs, the
   *  saved runs, and the run in progress; plus the last result of each kind, until it is replaced.
   *  They exist to finish a run (and to be kept for good when its result is saved: keptSaves.ts). */
  async function pruneSaves(slot: SearchCheckpoint | null, hash = partitionHash): Promise<void> {
    // One player's partition throughout, fixed at the call: `partitionHash` is store-wide, and a
    // player switch during these awaits used to build the keep-list from one player's runs and prune
    // the other's saves with it.
    const keep = new Set<string>();
    if (runInputsKey) keep.add(runInputsKey);
    // Finished too: the last result of each kind keeps its save until a newer one replaces it, so
    // "Save this answer" / "Save this run" can still keep the exact save it was priced from
    // (`entrySaveFor`) after a reload, or after the latest save has moved on. One copy each.
    if (slot?.inputsKey) keep.add(slot.inputsKey);
    try {
      const last = await loadDeadlineResult(hash);
      if (last?.inputsKey) keep.add(last.inputsKey);
      for (const r of await listInterrupted(hash)) if (r.inputsKey) keep.add(r.inputsKey);
      // A finished result still waiting to be sent keeps its run's save.
      for (const p of await listPendingSends(hash)) if (p.inputsKey) keep.add(p.inputsKey);
      const dl = await loadDeadlineCheckpointHeader(hash);
      if (dl) keep.add(dl.inputsKey);
      // Read here rather than from `savedRuns`, which a panel may not have loaded yet -- pruning
      // against an empty list would delete the saves of every unfinished saved run.
      for (const r of await listRuns(hash)) if (!r.complete && r.inputsKey) keep.add(r.inputsKey);
      await pruneRunSaves(hash, keep);
      const list = await listRunSaves(hash);
      if (hash === partitionHash) runSaves.value = list;
    } catch (e) {
      console.warn('chain search: could not tidy stored saves', e);
    }
  }

  /**
   * Put a moved-aside run back in the checkpoint slot, ready to carry on. The unfinished run in the
   * slot now is moved aside in its place, so nothing is lost either way.
   */
  /** `id`: persistence.ts `interruptedId` of the listed run, never its position in the list. */
  async function promoteInterrupted(playerId: string, id: string): Promise<boolean> {
    partitionHash = partitionHash || (await hashID(playerId));
    const picked = await restoreInterrupted(partitionHash, id);
    await checkResumable(playerId);
    return !!picked && !!resumable.value;
  }

  async function discardInterruptedRun(playerId: string, id: string): Promise<void> {
    partitionHash = partitionHash || (await hashID(playerId));
    await discardInterrupted(partitionHash, id);
    await checkResumable(playerId);
  }

  /** Look for a resumable checkpoint for the current inputs, and refresh the moved-aside list and
   *  the stored saves. Safe to call whenever the panel opens or the settings change. */
  /**
   * Stored saves' accounts, by key: read from the index when it has one, else once from the stored
   * save itself (older saves were written before the index kept it).
   */
  const accountByKey = new Map<string, string>();
  async function savedAccount(hash: string, key: string | null | undefined): Promise<string> {
    if (!key) return '';
    const listed = runSaves.value.find(r => r.key === key)?.account;
    if (listed) return listed;
    const held = accountByKey.get(key);
    if (held !== undefined) return held;
    let account = '';
    try {
      const inputs = await loadRunInputs(hash, key);
      account = inputs ? accountOf(inputs.context.rawBackup) : '';
    } catch {
      // unreadable: unknown, which does not block
    }
    accountByKey.set(key, account);
    return account;
  }
  /** A run whose stored save is another account's than the one loaded now. Unknown never counts. */
  async function fromOtherAccount(hash: string, key: string | null | undefined): Promise<boolean> {
    const now = accountOf(useInitialStateStore().rawBackup);
    if (!now || !key) return false;
    const then = await savedAccount(hash, key);
    return !!then && then !== now;
  }
  /** Stored-save keys of unfinished runs that belong to another account: never offered here. */
  const otherAccountKeys = shallowRef<Set<string>>(new Set());
  const OTHER_ACCOUNT = 'it was started on a different account (the save loaded now is another account)';

  async function checkResumable(playerId: string): Promise<void> {
    // Recorded here too: the panels' "puts your settings back" note compares against this player.
    if (playerId) currentPlayerId = playerId;
    // Not while a run goes (code review 22 Nov 2026, rel-chainsearch-2-1): a panel remounting after another ID loads
    // would move the account under it. The run's own writes keep theirs anyway; this keeps the offer from being read
    // for one account while the run belongs to another.
    if (busy.value) return;
    void refreshRunElsewhere();
    resumable.value = null;
    blockedCheckpoint.value = null;
    if (!playerId) return;
    try {
      const hash = await hashID(playerId);
      partitionHash = hash;
      // Matched on everything EXCEPT the route start, which resuming restores. An exact match here
      // meant a run timed "from now" was unreachable after any reload -- a crash included.
      const saves = await listRunSaves(hash);
      const aside = await listInterrupted(hash);
      const cp = await loadAnyCheckpoint(hash);
      // Another player's check started meanwhile: its answer is the one that counts.
      if (currentPlayerId !== playerId) return;
      runSaves.value = saves;
      // Whose runs these are, against the save loaded now (see `accountOf`).
      const other = new Set<string>();
      for (const r of [...(cp ? [cp] : []), ...aside])
        if (r.inputsKey && (await fromOtherAccount(hash, r.inputsKey))) other.add(r.inputsKey);
      if (currentPlayerId !== playerId) return;
      otherAccountKeys.value = other;
      interrupted.value = aside;
      if (cp && cp.inputsKey && other.has(cp.inputsKey)) {
        // Someone else's run: not this account's business, so nothing is shown for it at all.
      } else if (cp) {
        // A run with its own save carries on with that save, whatever is loaded now: only the
        // settings a save does not carry can stop it.
        // Settings never block: carrying on puts them back. Only a different player, or a
        // different TE with no stored save to go back to, can stop it.
        const own = !cp.complete && !!runSaveFor(cp.inputsKey);
        const locked = lockedChanges(cp.fingerprint, fingerprint(playerId));
        const changes = own ? locked.filter(c => !c.startsWith('TE was')) : locked;
        if (!changes.length) resumable.value = cp;
        else if (!cp.complete) blockedCheckpoint.value = { record: cp, changes };
      }
      await pruneSaves(cp, hash);
    } catch (e) {
      // A missing/blocked IndexedDB must not stop somebody running a search.
      console.warn('chain search: could not read checkpoint', e);
    }
  }

  /** Build the payload every worker is initialised with. Everything Pinia here, nothing beyond. */
  /**
   * Check the inputs a run is about to be initialised with, not the stores it could read later.
   *
   * Called with the object that actually goes to the workers. See `reviewContext`: when a backup is
   * still loading, this is the only place the incompleteness is visible -- every other diagnostic
   * re-reads the stores afterwards and sees a correct copy.
   */
  function reviewRunInputs(inputs: SearchInputs): HealthIssue[] {
    return reviewContext({
      hasBackup: !!inputs.context.rawBackup,
      hasFarmState: !!inputs.currentFarmState,
      // Read off the save itself, so a missing farm state can be told apart: still loading (the save
      // has a virtue farm, it just is not parsed yet) versus nothing to load (the save is on the home
      // farm or a contract, and waiting will never fix it).
      backupHasVirtueFarm: (inputs.context.rawBackup?.farms ?? []).some(
        (f: { eggType?: number | null }) => typeof f.eggType === 'number' && f.eggType >= 50 && f.eggType <= 54
      ),
      epicResearchCount: Object.keys(inputs.context.epicResearchLevels ?? {}).length,
    });
  }

  /**
   * Everything the run was GIVEN, as JSON, for diagnosing a result that looks wrong.
   *
   * WHY THE CSV IS NOT ENOUGH, and this is the whole reason it exists: the CSV is the run's OUTPUT.
   * It records what came out leg by leg, and its header re-reads the stores at export time -- which
   * is why a header can list a full inventory for a run that was handed nothing. Every diagnostic
   * so far has had that flaw. This dumps the INPUT side instead, captured from the same
   * `collectInputs()` object the worker pool is built from.
   *
   * THE RAW BACKUP IS NOT IN IT. It is megabytes, and it is the player's whole save; what matters
   * for this is the handful of derived numbers the simulator actually reads, all of which are here.
   * The player id is scrubbed for the same reason the submission scrubs it.
   */
  function buildRunDiagnostics(): string {
    const inputs = collectInputs();
    const ctx = inputs.context;
    const backup = ctx.rawBackup as
      | { approxTime?: number; userName?: string; virtue?: { eovEarned?: number[] } }
      | undefined;
    const inv = readInventory();
    return scrubIdentifiers(
      JSON.stringify(
        {
          note: 'Inputs handed to the chain-search workers. Output side is the CSV.',
          takenAt: new Date().toISOString(),
          backup: {
            present: !!backup,
            userName: backup?.userName,
            approxTime: backup?.approxTime,
            approxTimeISO: backup?.approxTime ? new Date(backup.approxTime * 1000).toISOString() : null,
            ageMinutes: backup?.approxTime ? Math.round((Date.now() / 1000 - backup.approxTime) / 60) : null,
            // The field every TE figure ultimately comes from. When a plan looks too long, this is
            // the first number to check against the game itself.
            eovEarned: backup?.virtue?.eovEarned ?? null,
            eovEarnedSum: (backup?.virtue?.eovEarned ?? []).reduce((a, b) => a + (b || 0), 0),
          },
          te: {
            searchStartsFrom: inputs.currentTE,
            initialTeEarned: { ...useInitialStateStore().initialTeEarned },
            target: inputs.final,
          },
          context: {
            epicResearchCount: Object.keys(ctx.epicResearchLevels ?? {}).length,
            epicResearchLevels: ctx.epicResearchLevels,
            colleggtibleModifiers: ctx.colleggtibleModifiers,
            assumeDoubleEarnings: ctx.assumeDoubleEarnings,
            deferForEarningsMode: ctx.deferForEarningsMode,
            ascensionStartTime: ctx.ascensionStartTime,
            planStartOffset: ctx.planStartOffset,
          },
          farmState: { present: !!inputs.currentFarmState },
          soulEggs: useInitialStateStore().soulEggs,
          loadout: {
            artifactCount: inv.artifacts.length,
            stoneCount: inv.stones.reduce((n, x) => n + x.count, 0),
            delivery: describeLoadoutSlots(inv.elr),
            earnings: describeLoadoutSlots(inv.earnings),
          },
          schedule: {
            planStart: inputs.planStart,
            planStartISO: new Date(inputs.planStart * 1000).toISOString(),
            availability: inputs.availability,
            deferShifts: inputs.deferShifts,
            firstAscension: readFirstAscension(inputs),
          },
          health: { setup: setupIssues.value, context: reviewRunInputs(inputs), result: resultIssues.value },
          result: bestChain.value.length
            ? {
                chain: [...bestChain.value],
                days: bestDays.value,
                legs: bestLegs.value.map((l, i) => ({
                  leg: i + 1,
                  endTE: l.endTE,
                  strategy: l.key,
                  tier13: l.tier13Unlocked,
                  days: l.durationSeconds / 86400,
                  peakDeliveryQph: (l.maxELR * 3600) / 1e15,
                })),
              }
            : null,
        },
        null,
        2
      )
    );
  }

  /**
   * The save's own start, kept apart from the shared stores (search/saveStart.ts, spec-manualleak): a Manual plan
   * opened from the library or a file refills those stores with ITS start, and the Auto Planner must still price
   * from the save. Taken every time the inputs are read off stores set up from the save, and the moment they are
   * (a sync watch, so a plan opened straight after a set-up still finds it). Never written to or sent anywhere.
   * A plain `let`, not a ref: `collectInputs` is read inside computeds (the gear stamp), and a write there would
   * re-run them. Whoever reads it reacts to `setupSource` instead, which is what decides whether it is used.
   */
  let keptSaveStart: SaveStart | null = null;
  function liveStart() {
    const baseState = createBaseEngineState(null);
    const start = {
      context: getSimulationContext(),
      baseState,
      currentFarmState: useInitialStateStore().currentFarmState,
      // From the state the workers price, never from a second source (see `currentTE`).
      currentTE: pricedTE(baseState),
    };
    if (startWait.value === '' && useUIStore().screenPlayerId) {
      keptSaveStart = keepSaveStart(start, useInitialStateStore().playerId);
    }
    return start;
  }
  watch(
    startWait,
    w => {
      if (w === '') liveStart();
    },
    { flush: 'sync' }
  );
  /** The kept save start while the stores hold a Manual plan for the account on screen, else null. */
  function saveStartNow(): SaveStart | null {
    const init = useInitialStateStore();
    return saveStartFor(keptSaveStart, {
      screenPlayerId: useUIStore().screenPlayerId,
      source: init.setupSource,
      hasData: init.hasData,
    });
  }

  function collectInputs(): SearchInputs {
    // While the stores hold a Manual plan, the save's own start (search/saveStart.ts), copied afresh per call.
    const kept = saveStartNow();
    const start = kept ? startInputsOf(kept) : liveStart();
    return {
      ...start,
      farmAge: farmAgeOf(start.context.rawBackup),
      planStart: planStart.value,
      final: finalTE.value,
      firstAscension: firstAscensionFor(),
      availability: availability.value,
      milestones: activeMilestones.value,
      deferShifts: deferShifts.value,
      siloTrick: siloTrick.value,
      ...(humilityStay.value ? { humilityStay: true } : {}),
      ...humilityShips.value,
      timeOff: timeOffWindows(timeOff.value, planTimezone()),
      noPrestige: timeOffWindows(noPrestige.value, planTimezone()),
    };
  }

  /** The zone every date in the plan is read in: the planner's own setting, else this machine's. */
  function planTimezone(): string {
    return useAutoPlannerStore().timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  /**
   * The full cache, per-leg detail included, kept for the CSV export.
   *
   * A plain `let`, NOT a ref. This is thousands of entries with a leg array each, and wrapping it
   * in Vue's reactivity would deep-proxy the lot on every batch for data no template reads —
   * `csvRows` is the only thing the UI needs to know, and that is one number.
   */
  let liveCache: CacheEntry[] = [];
  /** The coarse scan's own results. Kept SEPARATELY because they never enter the driver's cache —
   *  stage 2 evaluates through the pool directly — so `liveCache` would otherwise replace them and
   *  the export would be missing the several hundred chains the scan priced. */
  let coarseCache: CacheEntry[] = [];
  const csvRows = ref(0);

  /**
   * The runners-up, recomputed on a timer rather than per batch.
   *
   * `pickShortlist` walks the whole cache, and `onCache` fires after every batch with thousands of
   * entries — recomputing there would put an O(n log n) pass plus a reactive write on the hot path
   * for a table nobody is watching second by second. Refreshed on the same beat as the checkpoint.
   */
  const shortlist = ref<ShortlistRow[]>([]);
  let lastShortlistAt = 0;

  /**
   * More than the single best (item 12, 27 Oct 2026; lib/topRoutes.ts, TopRoutes.vue under the result card): the
   * best few routes priced and the best for each number of ascensions, read off the priced routes this run kept
   * (`allEntries()`, the CSV's rows) plus the best itself. Lazy: built only while a screen reads it (the section is
   * closed by default), and again on the shortlist's beat (`topBeat`) or when the best moves. Never re-searches.
   */
  const topBeat = ref(0);
  const topPricedRoutes = computed<PricedRoute[]>(() => {
    void topBeat.value;
    const start = resultsPlanStart();
    const target = finalTE.value;
    const routes: PricedRoute[] = [];
    for (const e of allEntries()) {
      if (!(e.seconds > 0)) continue;
      const chain = e.key.split(',').map(Number);
      if (chain[chain.length - 1] !== target) continue;
      routes.push({ chain, finish: start + e.seconds, hasLegs: e.legs.length > 0 });
    }
    if (bestChain.value.length && bestDays.value > 0 && bestChain.value[bestChain.value.length - 1] === target) {
      routes.push({ chain: [...bestChain.value], finish: start + bestDays.value * 86400, hasLegs: bestLegs.value.length > 0 });
    }
    return keptForTop(routes, 'fastest');
  });

  /** Which preset view the runners-up table is showing. Persisted for the session only: it is a
   *  way of looking at one run's results, not a setting that should outlive the run. */
  const shortlistView = ref<ViewId>('balanced');

  /**
   * Every chain this run priced, flattened for the shape chart.
   *
   * Refreshed on the shortlist's beat rather than per batch for the same reason it is: `onCache`
   * fires with the whole cache after every batch, and a reactive write of thousands of points on
   * that path would cost more than the chart is worth.
   */
  //
  // A shallowRef holding a markRaw array: on a full sweep this is 100,000+ objects, and a plain ref
  // made every one of them (and its chain array) a reactive proxy the moment the chart read it.
  // Above CHART_AUTO_LIMIT it is left EMPTY until someone presses "Draw the charts" (`drawCharts`),
  // so a big run holds no second copy of its results for a chart nobody asked for.
  const pricedChains = shallowRef<PricedChain[]>(markRaw([]));
  /** How many chains have a duration. The panels test this, not `pricedChains.length`. */
  const pricedCount = ref(0);
  /** Set by "Draw the charts" on a big run; cleared when a new run starts. */
  const chartsWanted = ref(false);

  /**
   * Whether the player has the chart open. Hidden by default and remembered per browser. While it
   * is hidden NOTHING for the chart is built: no heat-map counts, no snapshot, no point list.
   * `pricedCount` (which the panels test) and the shortlist do not depend on any of it.
   */
  const chartShown = ref(loadChartShown());

  /**
   * Whether a chart is on screen (RunCharts.vue mounted: My Runs › Your latest run, LatestRunView.vue).
   * The chart's data is built only while the chart is both shown AND on screen, so a remembered "shown"
   * costs nothing on every batch while Compare is closed. `chartMounted` counts the mounted charts.
   */
  const chartOnScreen = ref(false);
  let chartViewers = 0;
  function chartLive(): boolean {
    return chartShown.value && chartOnScreen.value;
  }

  /**
   * The heat map's running counts (lib/chartThin.ts): a fixed grid fed only the chains priced since
   * the last feed, so it costs the same on a 100-chain run and a 120,000-chain one. `heat` is the
   * copy the chart draws, taken on the same 30-second beat as everything else here.
   */
  let heatGrid = createHeat();
  let heatFedLive = 0;
  let heatFedCoarse = 0;
  const heat = shallowRef<HeatSnapshot | null>(null);

  /** Forget the chart data: a new run, or a saved one opened. */
  function resetChartData(): void {
    heatGrid = createHeat();
    heatFedLive = 0;
    heatFedCoarse = 0;
    heat.value = null;
    pricedChains.value = markRaw([]);
    pricedCount.value = 0;
    chartsWanted.value = false;
  }

  /** Open or close the chart. Opening builds it from everything priced so far; closing frees it. */
  function setChartShown(on: boolean): void {
    if (chartShown.value === on) return;
    chartShown.value = on;
    saveChartShown(on);
    if (on) {
      refreshChartData();
    } else {
      freeChartData();
    }
  }

  /** Drop the chart's data (hidden, or off screen); showing it again rebuilds from the caches. */
  function freeChartData(): void {
    heatGrid = createHeat();
    heatFedLive = 0;
    heatFedCoarse = 0;
    heat.value = null;
    pricedChains.value = markRaw([]);
    chartsWanted.value = false;
  }

  /** A chart mounted (`true`) or unmounted (`false`): the first one on screen builds the data, the last
   *  one off screen frees it. The remembered shown/hidden choice is untouched. */
  function chartMounted(on: boolean): void {
    chartViewers = Math.max(0, chartViewers + (on ? 1 : -1));
    const next = chartViewers > 0;
    if (next === chartOnScreen.value) return;
    chartOnScreen.value = next;
    if (next) refreshChartData();
    else freeChartData();
  }

  /** Build the chart's data from the caches as they are. A no-op while the chart is hidden or off screen. */
  function refreshChartData(): void {
    if (!chartLive()) return;
    feedHeat();
    heat.value = heatSnapshot(heatGrid);
    // Past the limit, no point list unless asked for: dropping it frees the old copy too.
    pricedChains.value =
      pricedCount.value <= CHART_AUTO_LIMIT || chartsWanted.value ? buildPricedChains(allEntries()) : markRaw([]);
  }

  function feedHeatFrom(list: CacheEntry[], from: number): number {
    for (let i = from; i < list.length; i++) {
      const e = list[i];
      if (!(e.seconds > 0)) continue;
      // The last checkpoint is the key's second-to-last number (or the only one).
      const end = e.key.lastIndexOf(',');
      const start = end > 0 ? e.key.lastIndexOf(',', end - 1) + 1 : 0;
      const last = end > 0 ? Number(e.key.slice(start, end)) : Number(e.key);
      addToHeat(heatGrid, last, e.seconds / 86400);
    }
    return list.length;
  }

  /**
   * Only what arrived since the last call. Both caches only ever grow at the end during a run (the
   * smart search hands over a fresh array each batch, but in the same order), so a length is enough
   * to know where to carry on. A cache that got SHORTER was replaced, and starts the map again.
   * (A smart search's coarse scan and driver can price the same chain; those few are counted twice.)
   */
  function feedHeat(): void {
    if (liveCache.length < heatFedLive || coarseCache.length < heatFedCoarse) {
      heatGrid = createHeat();
      heatFedLive = 0;
      heatFedCoarse = 0;
    }
    heatFedCoarse = feedHeatFrom(coarseCache, heatFedCoarse);
    heatFedLive = feedHeatFrom(liveCache, heatFedLive);
  }

  function buildPricedChains(entries: CacheEntry[]): PricedChain[] {
    const out: PricedChain[] = [];
    for (const e of entries) {
      if (!(e.seconds > 0)) continue;
      const chain = e.key.split(',').map(Number);
      out.push({
        chain,
        days: e.seconds / 86400,
        prestiges: chain.length,
        // The last checkpoint before the target: the axis every measured sawtooth is drawn
        // against, so the user's own run can be read the same way as the explainer's figures.
        lastCheckpoint: chain.length > 1 ? chain[chain.length - 2] : chain[0],
      });
    }
    return markRaw(out);
  }

  /** "Draw the charts" on a big run: build the point list now, and keep it on the usual beat. */
  function drawCharts(): void {
    if (!chartLive()) return;
    chartsWanted.value = true;
    pricedChains.value = buildPricedChains(allEntries());
  }

  /** "Back to the heat map": stop keeping the dots' data. Past the limit this frees the point list. */
  function releaseCharts(): void {
    chartsWanted.value = false;
    if (pricedCount.value > CHART_AUTO_LIMIT) pricedChains.value = markRaw([]);
  }

  /**
   * How many chains keep their PER-LEG DETAIL in memory. 0 means all of them.
   *
   * This is the run's memory budget, expressed in the unit the run is actually made of. A priced
   * chain is two numbers -- its key and its duration -- plus a `legs` array that is most of its
   * weight: each leg carries its twelve shifts as objects, so the detail is on the order of
   * kilobytes per chain while the answer is on the order of tens of bytes.
   *
   * An overnight exhaustive run prices hundreds of thousands of chains, and keeping full detail
   * for every one of them is what makes a tab die at 4am with no error -- the renderer is killed,
   * which is why the page comes back as "This page is having a problem" rather than anything this
   * code could catch and report.
   *
   * THE CHECKPOINT HAS ALWAYS DONE THIS. `buildCheckpoint` writes `durations` for every chain and
   * `bestLegs` for one, and `restoreEntries` brings the rest back with `legs: []` -- so leg-less
   * entries are a shape this codebase already produces, already resumes from, and already renders
   * (the CSV prints blank per-leg cells and says why). All this does is stop the IN-MEMORY cache
   * being the one place that keeps everything.
   *
   * WHAT IS LOST, stated plainly: the runners-up table can only show per-leg timings for chains
   * still holding detail. The kept set is the FASTEST ones, which is what that table shows, so in
   * practice the loss lands on chains nobody was going to open.
   */
  // Remembered per browser (QA 26 Oct: a reload put it back to the default, and a carried-on run ran with it).
  const legDetailBudget = ref(readLegDetailBudget(browserStorage()) ?? DEFAULT_LEG_DETAIL_BUDGET);
  watch(legDetailBudget, n => writeLegDetailBudget(browserStorage(), Number(n)));

  /**
   * EVERY ROUTE'S LEGS ON DISK (search/legSpill.ts; Jordan, 26 Oct 2026). With a spill the platform sets
   * (the CLI's file; the page's later), each priced route's legs are written to it before the budget
   * above drops them, and the DOWNLOADED file (`streamFullCsv`) has every route's detail. Uploads keep
   * their rule: legs for the top DEADLINE_LEG_ROUTES. Null: no spill, every file as before.
   */
  /** One a screen: the page can run Fastest and By a date at once. */
  const legSpills: Record<'fastest' | 'deadline', LegSpill | null> = { fastest: null, deadline: null };
  /** Entries already written to Fastest's spill (a re-priced route is a new entry, written again). */
  let spilled = new WeakSet<CacheEntry>();
  /** `kind` omitted: both (the CLI runs one search a process). */
  function setLegSpill(s: LegSpill | null, kind?: 'fastest' | 'deadline'): void {
    if (kind !== 'deadline') {
      legSpills.fastest = s;
      legSpillSet.fastest = !!s;
      spilled = new WeakSet();
    }
    if (kind !== 'fastest') {
      legSpills.deadline = s;
      legSpillSet.deadline = !!s;
    }
  }
  function spillNew(entries: readonly CacheEntry[]): void {
    const spill = legSpills.fastest;
    if (!spill) return;
    for (const e of entries)
      if (e.legs.length && !spilled.has(e)) {
        spill.put(e.key, e.legs);
        spilled.add(e);
      }
  }
  /** A run's start: the spill cut back to its checkpoint's length (0: a fresh run) and its index rebuilt. */
  /**
   * How the page opens a screen's spill when a run starts (lib/legSpillOpfs.ts: an OPFS file per account
   * and screen, null where the browser has none: then no spill, every file as before). The CLI sets its
   * spill directly instead (it has no OPFS; `openPageLegSpill` answers null there).
   */
  let openLegSpill: ((kind: 'fastest' | 'deadline', partition: string, timezone: string) => Promise<LegSpill | null>) | null =
    openPageLegSpill;
  /** A spill set directly (the CLI's): kept as it is, never replaced by the opener. */
  const legSpillSet: Record<'fastest' | 'deadline', boolean> = { fastest: false, deadline: false };
  /** The account each screen's open spill is for: another account's run opens its own. */
  const legSpillFor: Record<'fastest' | 'deadline', string> = { fastest: '', deadline: '' };
  function setLegSpillOpener(open: typeof openLegSpill): void {
    openLegSpill = open;
  }
  /** A finished Fastest run after a reload: its spill opened again at the checkpoint's length, for the
   *  full download. Null when there is none (no disk, or a run from before spills). */
  async function reopenFastestSpill(): Promise<LegSpill | null> {
    const cp = resumable.value;
    if (!openLegSpill || legSpillSet.fastest || !cp?.spillBytes || allEntries().length) return null;
    const spill = await openLegSpill('fastest', partitionHash, planTimezone()).catch(() => null);
    if (!spill) return null;
    await spill.restore(cp.spillBytes).catch(() => null);
    legSpills.fastest = spill;
    legSpillFor.fastest = partitionHash;
    return spill;
  }
  /** The last run's spill as Setup > Memory shows it (refreshed on the shortlist's beat and By a date's
   *  progress): routes on disk, bytes, and why storing stopped (disk full). Null: no spill. */
  const legSpillInfo = ref<SpillInfo | null>(null);
  /** What each screen's spill holds, for Setup > Memory: routes, bytes, and why it stopped (disk full). */
  function legSpillStatus(kind: 'fastest' | 'deadline'): { routes: number; bytes: number; stopped: string | null } | null {
    const s = legSpills[kind];
    return s ? { routes: s.count, bytes: s.bytes, stopped: s.stopped } : null;
  }
  /**
   * Whether a screen's CSV download (`streamFullCsv`) has every priced route's per-ascension detail: its spill
   * is open and stored them all (not stopped by a full disk), and for By a date its own finished run's list of
   * every route. Else the top routes' detail (the card's button says which, components/auto/csvButton.ts). A
   * Fastest run carried over a reload says top routes, though its spill may reopen at the click.
   */
  function csvHasEveryRoute(kind: 'fastest' | 'deadline'): boolean {
    // Read so a template showing this follows a run (the spill is set before either changes).
    if (kind === 'fastest') {
      void isRunning.value;
      void csvRows.value;
      const s = legSpills.fastest;
      return !!s && !s.stopped;
    }
    void deadlineResult.value;
    const s = legSpills.deadline;
    return !!s && !s.stopped && deadlineAll.length > 0 && !!deadlineAllPriced;
  }
  /**
   * Whether a screen's card offers its table for Excel (.xlsx, composables/useRunDownloads.ts `downloadXlsx`): a
   * finished result whose top-routes CSV (`exportCsvChunks`, `deadlineCsvChunksNow`) has at most `xlsxRowCap()`
   * rows (utils/xlsxRows.ts). Never mid-run: counting walks every route, so a Fastest run counts only once stopped.
   */
  const xlsxOfferedNow = computed(() => {
    const cap = xlsxRowCap();
    const fastest = (() => {
      if (isRunning.value) return false;
      // At least a row a route: a run over the cap is answered without walking it.
      if (csvRows.value > cap) return false;
      const own = allEntries();
      if (own.length) return own.length <= cap && fastestTableRows(own.map(e => e.legs.length)) <= cap;
      const r = resumable.value;
      if (!r || r.durations.length > cap) return false;
      const best = r.bestChain.join(',');
      return r.durations.length > 0 && fastestTableRows(r.durations.map(([key]) => (key === best ? r.bestLegs.length : 0))) <= cap;
    })();
    const deadline = (() => {
      const r = deadlineResult.value;
      if (!r) return false;
      const own = deadlineAll.length > 0;
      const routes = own ? deadlineAll : r.routes;
      const priced = own && deadlineAllPriced?.size ? deadlineAllPriced.size : null;
      if ((priced ?? 0) > cap) return false;
      return deadlineTableRows(routes.map(x => x.legs?.length ?? 0), DEADLINE_LEG_ROUTES, priced) <= cap;
    })();
    return { fastest, deadline };
  });
  function xlsxOffered(kind: 'fastest' | 'deadline'): boolean {
    return xlsxOfferedNow.value[kind];
  }
  /** Write what is new and make the spill durable; its length, for the checkpoint. */
  async function commitSpill(entries: readonly CacheEntry[]): Promise<number> {
    spillNew(entries);
    return legSpills.fastest ? legSpills.fastest.commit() : 0;
  }
  async function restoreLegSpill(kind: 'fastest' | 'deadline', bytes: number | undefined): Promise<void> {
    if (kind === 'fastest') spilled = new WeakSet();
    // The page's: the account's own file, opened at its first run (the CLI sets its spill itself).
    const opener = openLegSpill && !legSpillSet[kind] ? openLegSpill : null;
    const open = async (): Promise<void> => {
      if (!opener || !partitionHash) return;
      await legSpills[kind]?.close().catch(() => {});
      legSpills[kind] = await opener(kind, partitionHash, planTimezone()).catch(() => null);
      // Only an open spill is kept for the account: with none, the next run asks again (review 7 Nov 2026,
      // finding 11), the other tab may have let go of the file by then.
      legSpillFor[kind] = legSpills[kind] ? partitionHash : '';
      // No spill here: Setup > Memory says why (no OPFS, another tab holds the file).
      if (!legSpills[kind]) legSpillInfo.value = { routes: 0, bytes: 0, stopped: null, unavailable: lastSpillOpenFailure() ?? 'error' };
    };
    let fresh = false;
    if (opener && partitionHash && legSpillFor[kind] !== partitionHash) {
      await open();
      fresh = true;
    }
    for (;;) {
      const spill = legSpills[kind];
      if (!spill) return;
      try {
        await spill.restore(bytes ?? 0);
        return;
      } catch (e) {
        console.warn('chain search: could not reopen the leg spill', e);
      }
      // One spill-worker failure must not turn the spill off for the page (review 7 Nov 2026, finding 11): a spill
      // that cannot be read is let go, and one kept from an earlier run is opened afresh once (a new worker).
      if (!opener || fresh) {
        if (opener) {
          await spill.close().catch(() => {});
          legSpills[kind] = null;
          legSpillFor[kind] = '';
        }
        return;
      }
      await open();
      fresh = true;
    }
  }

  /** Chains currently holding per-leg detail, and a measured estimate of what that costs. */
  const legsHeld = ref(0);
  const legDetailBytes = ref(0);

  /**
   * Apply the budget to both caches.
   *
   * Runs on the shortlist's beat rather than per batch: the rule is an O(n log n) pass over the
   * whole cache, which is exactly what `pickShortlist` already costs there, and doing it per batch
   * would put that on the hot path for nothing -- memory freed a few seconds later is still freed
   * long before it matters.
   *
   * The rule itself, and why it keeps the fastest rather than the newest, is in search/legBudget.ts.
   */
  function pruneLegDetail(): void {
    const entries = [...liveCache, ...coarseCache];
    // Every route's legs to disk first (when the run has a spill), so the budget drops only memory's copy.
    spillNew(entries);
    if (legSpills.fastest) {
      legSpills.fastest.flush();
      legSpillInfo.value = legSpillStatus('fastest');
    }
    const { held } = applyLegBudget(entries, legDetailBudget.value);
    legsHeld.value = held;
    legDetailBytes.value = estimateLegBytes(entries, held);
  }

  function refreshShortlist(force = false): void {
    // Every call, not only on the beat: it reads just the chains that arrived since the last one.
    // (Nothing at all while the chart is hidden or off screen.)
    if (chartLive()) feedHeat();
    const now = Date.now();
    if (!force && now - lastShortlistAt < SHORTLIST_INTERVAL_MS) return;
    lastShortlistAt = now;
    // Before the views are built, so the table is built from what is actually being kept rather
    // than from detail that is about to be dropped underneath it.
    pruneLegDetail();
    const entries = allEntries();
    shortlist.value = buildView(entries, shortlistView.value, {
      planStart: resultsPlanStart(),
      timezone: useAutoPlannerStore().timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    let priced = 0;
    for (const e of entries) if (e.seconds > 0) priced++;
    pricedCount.value = priced;
    topBeat.value++;
    if (chartLive()) {
      heat.value = heatSnapshot(heatGrid);
      // Past the limit, no point list unless asked for: dropping it frees the old copy too.
      pricedChains.value = priced <= CHART_AUTO_LIMIT || chartsWanted.value ? buildPricedChains(entries) : markRaw([]);
    }
  }

  /** Coarse-scan results plus driver cache, de-duplicated by chain, driver winning. */
  function allEntries(): CacheEntry[] {
    const byKey = new Map<string, CacheEntry>();
    for (const e of coarseCache) byKey.set(e.key, e);
    for (const e of liveCache) byKey.set(e.key, e);
    return [...byKey.values()];
  }

  /**
   * The run's chain -> duration cache as CSV text.
   *
   * Built from this session's own results (per-leg detail intact), falling back to a resumable
   * checkpoint's flattened durations when nothing has run yet — that fallback is why
   * `buildChainsCsv` emits leg-less rows instead of skipping them.
   */
  /**
   * What the simulator has to work with: the virtue inventory, plus the best earnings set it can
   * build out of it.
   *
   * Computed ON DEMAND rather than as a computed ref, because `getOptimalEarningsSet` solves a
   * combinatorial set problem over the whole inventory and would run on every unrelated store
   * change. The panel calls this once when the section is first opened.
   *
   * NOTE ON WHAT THIS IS NOT. It is today's inventory, held fixed for a plan that runs two years.
   * The search never varies artifacts — see `inventoryCaveat` for why that matters and which way
   * it errs.
   */
  function readInventory(): {
    artifacts: InventoryCount[];
    stones: InventoryCount[];
    earnings: EquippedArtifact[] | null;
    elr: EquippedArtifact[] | null;
    equippedNow: EquippedArtifact[] | null;
  } {
    const context = getSimulationContext();
    const raw = context.rawBackup ?? null;
    const { artifacts, stones } = virtueInventory(raw);
    if (!raw) return { artifacts, stones, earnings: null, elr: null, equippedNow: null };

    const equippedNow = getArtifactLoadoutFromBackup(raw);
    // Exactly the two calls `buildContinueVariant` in search/leg.ts makes, with the same options,
    // so this shows the sets the search is actually running rather than a plausible-looking pair.
    // `assumeMaxHabsVehicles: false` and the CURRENT research levels are what make this leg 1's
    // set specifically; later legs re-solve against their own research and will differ.
    const farmState = useInitialStateStore().currentFarmState;
    const elr =
      getOptimalELRSet(raw, {
        commonResearch: farmState?.commonResearches,
        epicResearchLevels: context.epicResearchLevels,
        colleggtibleModifiers: context.colleggtibleModifiers,
        currentSet: equippedNow,
        assumeMaxHabsVehicles: false,
      }) ?? equippedNow;

    return { artifacts, stones, earnings: getOptimalEarningsSet(raw), elr, equippedNow };
  }

  /**
   * What this run will be given, checked before hours are spent on it.
   *
   * Reads the SAME `readInventory()` the submission and the CSV header use, so what the panel shows
   * before a run is literally what the run gets -- not a second, plausible-looking derivation that
   * can agree with the real one right up until the day it does not.
   */
  /**
   * The save's last sync against the route start (lib/saveAge.ts): the farm is caught up to the start at
   * its current rate, all the time since the sync (not capped at its silos since 10 Nov 2026, as Joo's engine). A warning
   * only for a start before the sync. Whether the save itself is old is the save-age banner's (`saveClock`, spec-saveage).
   */
  const saveAgeNote = computed(() => {
    const iss = useInitialStateStore();
    // The save's farm while the stores hold a Manual plan (search/saveStart.ts), never the plan's.
    const kept = saveStartNow();
    const farm = (kept ? kept.currentFarmState : iss.currentFarmState) as { lastStepTime?: number; numSilos?: number } | null;
    const approx = kept ? kept.approxTime : (iss.rawBackup as { approxTime?: number } | null)?.approxTime;
    const sync = farm?.lastStepTime && farm.lastStepTime > 1e9 ? farm.lastStepTime : (approx ?? null);
    return describeSaveAge(
      sync,
      planStart.value,
      siloSeconds(farm?.numSilos, kept ? kept.siloLevel : iss.epicResearchLevels?.['silo_capacity']),
      !!farm
    );
  });

  /**
   * The save-age banner's inputs (lib/saveFreshness.ts `saveClockOf`, spec-saveage): the save's backup time, its
   * virtue farm's last step and silos, read from the save itself. While the stores hold a Manual plan, the kept
   * save (search/saveStart.ts, the R6 snapshot rule), never the plan's redacted save or its farm.
   */
  const saveClock = computed(() => {
    const kept = saveStartNow();
    return saveClockOf(kept ? kept.context.rawBackup : useInitialStateStore().rawBackup);
  });
  /** The banner's red, said in a search's run notes (the banner itself is on the screen). */
  function saveRunNote(): string | null {
    const c = saveClock.value;
    if (!c) return null;
    const zone = useAutoPlannerStore().timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    return saveState({ ...c, nowSeconds: Math.floor(Date.now() / 1000), zone })?.runNote ?? null;
  }

  const setupIssues = computed<HealthIssue[]>(() => {
    const blank = { artifacts: [], stones: [], delivery: [], earnings: [], currentTE: 0, backupTE: 0 };
    if (!getSimulationContext().rawBackup) return reviewSetup({ hasBackup: false, ...blank });
    const inv = readInventory();
    const stale: HealthIssue[] =
      saveAgeNote.value?.level === 'warning'
        ? [{ kind: 'save-past-silos', level: 'warning', message: saveAgeNote.value.text }]
        : [];
    return [
      ...stale,
      ...reviewSetup({
        hasBackup: true,
        artifacts: inv.artifacts,
        stones: inv.stones,
        delivery: describeLoadoutSlots(inv.elr),
        earnings: describeLoadoutSlots(inv.earnings),
        // The PLANNER's TE against the save's: every search now starts from the save (`currentTE`),
        // so the two can only disagree while the planner has not caught up -- which `saveNotReady`
        // refuses a start over, and this explains.
        currentTE: plannerTE.value,
        backupTE: backupTE.value,
      }),
    ];
  });

  /**
   * The economic inputs, for the panel to print next to the loadout.
   *
   * WHY THESE AND NOT MORE. The reported failure looked like the farm "could not buy things": leg 1
   * continued an already-built farm and was exactly right, while every later leg -- which has to
   * fund its own research and habs out of earnings -- came back at a fraction of the rate and never
   * unlocked tier 13. The same account's OFFICIAL planner showed the same wrong number until it was
   * refreshed, which puts the fault in the loaded state rather than in this search. These are the
   * numbers that state is made of, so showing them is how a bad load becomes visible before a run
   * instead of after one.
   */
  const setupFacts = computed(() => {
    const initialStateStore = useInitialStateStore();
    const raw = initialStateStore.rawBackup;
    const epic = summariseEpicResearch(
      epicResearchDefs.map(d => ({
        id: d.id,
        name: d.name,
        level: initialStateStore.epicResearchLevels[d.id] ?? 0,
        maxLevel: d.maxLevel,
      }))
    );
    return {
      soulEggs: initialStateStore.soulEggs,
      epicAtMax: epic?.atMax ?? 0,
      epicTotal: epic?.total ?? 0,
      colleggtibles: raw ? (summariseColleggtibles(getColleggtibleTiers(raw))?.total ?? 0) : 0,
      currentTE: currentTE.value,
      backupTE: backupTE.value,
    };
  });

  /** The same review applied to the winning chain's legs, once there is one. */
  const resultIssues = computed<HealthIssue[]>(() => (bestLegs.value.length ? reviewLegs(bestLegs.value) : []));
  /** The issues that say the numbers may be wrong, as opposed to the long-continue remark. */
  // Leg 1's notes (a long continue, the build-up against frozen continue) are not faults.
  const LEG1_NOTES: HealthIssue['kind'][] = ['long-continue', 'build-up-sooner'];
  const resultContradictions = computed(() => resultIssues.value.filter(i => !LEG1_NOTES.includes(i.kind)));
  /** Ascension 1 carries on the build-up (search/health.ts `buildUpNote` on a 'buildup' leg): good news, a clause in
   *  the cards' First ascension line (RouteExtras.vue `firstNote`; UX fluff review 2, 5 Nov 2026, item C3). */
  const buildUpClause = computed(() =>
    bestLegs.value[0]?.key === 'buildup' ? (resultIssues.value.find(i => i.kind === 'build-up-sooner')?.message ?? '') : ''
  );
  /** Leg 1's other notes (a long continue, the advice to carry on the build-up): amber on the cards. */
  const continueWarning = computed(() =>
    resultIssues.value
      .filter(i => LEG1_NOTES.includes(i.kind) && !(buildUpClause.value && i.message === buildUpClause.value))
      .map(i => i.message)
      .join(' ')
  );

  /**
   * Build the shareable summary of this run.
   *
   * Deliberately NOT the CSV. The CSV is the run's full working -- ten thousand rows, every
   * candidate, local timestamps on every leg -- and it exists so the player can audit their own
   * search. A submission is the handful of fields a leaderboard needs, assembled by whitelist in
   * `search/submission.ts`, so a field added to the CSV later cannot leak by being forgotten
   * about here.
   */
  /**
   * What a submission says about the ACCOUNT, rather than the run: gear, research, colleggtibles,
   * the save. The same for a fastest run and a deadline run from the same save. `te` is the TE the
   * search started from, which Clothed TE is worked out against.
   */
  /**
   * The loaded account's epic research and colleggtibles, summarised (search/progression.ts). Read
   * straight off the loaded backup. Null when there is no backup to read, never guessed: "all maxed"
   * asserted for an account nobody looked at would be worse than saying nothing.
   */
  function progression() {
    const initialStateStore = useInitialStateStore();
    return {
      epicResearch: summariseEpicResearch(
        epicResearchDefs.map(d => ({
          id: d.id,
          name: d.name,
          level: initialStateStore.epicResearchLevels[d.id] ?? 0,
          maxLevel: d.maxLevel,
        }))
      ),
      colleggtibles: initialStateStore.rawBackup
        ? summariseColleggtibles(getColleggtibleTiers(initialStateStore.rawBackup))
        : null,
    };
  }

  function accountFields(te: number) {
    const inv = readInventory();
    const initialStateStore = useInitialStateStore();
    const prog = progression();
    return {
      artifacts: inv.artifacts,
      stones: inv.stones,
      delivery: describeLoadoutSlots(inv.elr),
      earnings: describeLoadoutSlots(inv.earnings),
      epicResearch: prog.epicResearch,
      colleggtibles: prog.colleggtibles,
      // Leg 1's delivery set, the same one `delivery` above describes. Later legs re-solve, but
      // the gear they choose from is the same, so the score is the account's and not the leg's.
      deliveryScore: inv.elr ? deliveryScore(inv.elr) : null,
      // The same formula the Clothed TE panel shows, against the TE this search starts from.
      clothedTE: inv.earnings
        ? calculateClothedTEForSet(inv.earnings, {
            truthEggs: te,
            colleggtibleModifiers: getSimulationContext().colleggtibleModifiers,
            labUpgradeLevel: initialStateStore.epicResearchLevels['cheaper_research'] ?? 0,
            proPermit: initialStateStore.rawBackup?.game?.permitLevel === 1,
          })
        : null,
      // The planner's per-egg TE when it adds up to the save's TE (search/teByEgg.ts): the save's own
      // eovEarned leaves out pending TE the planner has taken in.
      teByEgg: teByEggFor({
        perEgg: initialStateStore.initialTeEarned,
        eovEarned: initialStateStore.rawBackup?.virtue?.eovEarned,
        eggsDelivered: initialStateStore.rawBackup?.virtue?.eggsDelivered,
        te: initialStateStore.rawBackup ? backupTE.value : te,
      }),
      backupTime: initialStateStore.rawBackup?.approxTime ?? null,
      // Schema 7. The save's own TE only with a save loaded: `backupTE` reads 0 without one, which
      // would claim every plan was typed in from above it.
      backupTE: initialStateStore.rawBackup ? backupTE.value : null,
      build: appBuildId(),
      // Where the start came from (search/startProvenance.ts), as the run starts: an account snapshot is
      // taken then (`accountUsed`, `lightRun`, a By a date run's own), so a send later still says how it began.
      start: startProvenanceNow() as StartProvenance | null,
    };
  }

  /**
   * The account as it was when the run (or its carry-on) started: the save, inventory and research
   * the run priced. A run carried on over days keeps its own save while the tab may load a newer
   * one (the watcher's reopen, Load latest save), and the submission read the newer one -- so the
   * board saw a route starting 18 h "before the save it was made from" and filed it as a what-if
   * (Halceyx, 6 Oct). Same live-vs-run bug as runSettingsUsed; same fix.
   */
  type AccountSnapshot = ReturnType<typeof accountFields>;
  /** A plain-JSON copy of an account snapshot: what IndexedDB stores, free of store proxies. */
  function plainAccount(a: AccountSnapshot): AccountSnapshot {
    return JSON.parse(JSON.stringify(a)) as AccountSnapshot;
  }
  let accountUsed: ReturnType<typeof accountFields> | null = null;
  /** The TE the run (or the opened saved run) started from: its inputs' `currentTE`, not the live
   *  save's, which may have moved on since. Null before any run. */
  let runTEUsed: number | null = null;
  let deadlineAccount: ReturnType<typeof accountFields> | null = null;
  /** The save each run priced, for its CSV header (inventory, loadouts): the same snapshot rule. */
  let runBackupUsed: unknown = null;
  /**
   * The chain the run (or the opened saved run) actually started from; [] for a run over a stated
   * space, which has none; null before any run. `seedChain` is LIVE: it follows the instant answer,
   * which re-ranks its routes once its exact check is done, so a Fast run started from the table's
   * 4-ascension route had its CSV say "seed chain" of the 7-ascension route the instant answer
   * settled on afterwards, a chain the run never priced (10 Oct). Read with `seedUsed`.
   */
  let runSeedUsed: number[] | null = null;
  const seedUsed = (): number[] => runSeedUsed ?? seedChain.value;
  let deadlineBackup: unknown = null;

  function buildRunSubmission(nickname?: string): Submission | null {
    if (!bestChain.value.length || bestDays.value <= 0) return null;
    const sub = buildSubmission({
      nickname,
      note: runNoteUsed.value,
      chain: [...bestChain.value],
      seconds: bestDays.value * 86400,
      legs: bestLegs.value,
      planStart: resultsPlanStart(),
      timezone: useAutoPlannerStore().timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      currentTE: runTEUsed ?? currentTE.value,
      // The run's own target -- its chain ends there -- not the box as it reads now: a run finished
      // at 309 and sent after the box was changed to 308 was filed under 308 (b7c361cc).
      finalTE: bestChain.value[bestChain.value.length - 1] ?? finalTE.value,
      effort: usedSettings().effort,
      // The level that found it (15 Oct): a Full sweep is Exhaustive, a Smart search its effort (Fast,
      // Exact, Very high are quick, normal, thorough).
      level: (runKindUsed.value ?? (searchSpace.value ? 'full' : 'smart')) === 'full' ? 'exhaustive' : levelOf(usedSettings().effort),
      availability: isConstrained(usedSettings().availability) ? usedSettings().availability : null,
      holdShifts: usedSettings().deferShifts,
      firstAscension: usedSettings().firstAscension,
      chainsPriced: csvRows.value,
      // Null for a checkpoint replay, and left off entirely in that case, so the board never reads
      // "0 minutes for 400 chains" as a very fast machine.
      ...(runCost.value ? { run: runCost.value } : {}),
      // Omitted alongside a space, for the reason `seed` documents: an exhaustive run enumerates
      // rather than descends, so it has no starting guess to report and the typed chain would be
      // a starting point the search never used.
      ...(searchSpace.value ? {} : { seed: [...seedUsed()] }),
      ...(searchSpace.value ? { space: searchSpace.value } : {}),
      searched: fastestSearchedText(),
      // Only alongside a space. The block describes the distribution over an ENUMERATED set, and
      // the same numbers taken from a staged run would be the distribution over whatever the
      // heuristic chose to look at -- a spread that says more about the pruning than the game.
      ...(searchSpace.value
        ? {
            proof: summariseProof(
              allEntries().map(e => ({ chain: e.key.split(',').map(Number), days: e.seconds / 86400 })),
              bestChain.value
            ),
          }
        : {}),
      ...(accountUsed ?? accountFields(runTEUsed ?? currentTE.value)),
      // A run opened from the library that kept no save: this tab's start is not how that run began.
      ...(!accountUsed && openedRun.value ? { start: null } : {}),
      // The player's earlier plans priced again, once `prepareRechecks` (or the end of the run) has
      // worked them out for THIS result. Until then the preview simply has none, and the send adds
      // them if they arrive in time (see `sendSubmission`). Named plans for a named send, anonymous
      // ones for an anonymous send: see `rechecksFor`.
      rechecks: rechecksFor(safeResultKey(), isNamed(nickname)),
      flags: submissionFlags(),
      integrityWaitSeconds: integrityWait.value,
      timeOff: usableTimeOff(usedSettings().timeOff),
    });
    // A run started from one of the Chain Explorer's "Run this sweep" links carries its preset, so it
    // counts toward that sweep's coverage there without anyone having to tag it by hand.
    return runSweepTag ? { ...sub, sweep: { ...runSweepTag } } : sub;
  }

  /**
   * What the Fastest run on screen looked at (search/searched.ts), for its CSV and its board row: an
   * Exhaustive run its stated space, a Nearby routes run the route it started from, the counts it
   * searched from and its limits. Undefined when none of that is known.
   */
  function fastestSearchedText(): string | undefined {
    const sp = searchSpace.value;
    if (sp) return searchedText(sweepSearched(sp));
    const rc = runCounts.value;
    return searchedText(
      nearbySearched({ seed: seedUsed(), counts: rc?.counts, limits: rc ? { min: rc.min, max: rc.max } : null })
    );
  }

  /**
   * The black box's 'run start' entry (lib/blackBoxDiag.ts): build, simulator version, start TE, deadline,
   * sets, and the fixed micro-benchmark, timed here on the page's main thread before the workers start.
   * Never in a worker (those are hashed), and never a reason to fail a run.
   */
  function noteRunStart(kind: string, startTE: number, extra: { deadline?: number; sets?: number } = {}): void {
    try {
      blackBoxDiag.noteRunStart({
        kind,
        build: appBuildId() || 'unknown',
        simVersion: SIM_VERSION,
        startTE,
        benchMs: blackBoxDiag.microBenchmarkMs(),
        ...extra,
      });
    } catch {
      // diagnostics only
    }
  }

  /** What a deadline run's send reads from its run: a finished result has all of it, a running one too. */
  type DeadlineSendBase = Pick<
    SavedDeadlineResult,
    'deadline' | 'planStart' | 'te' | 'note' | 'settings' | 'account' | 'simple' | 'level' | 'priced' | 'searched'
  > &
    Partial<Pick<SavedDeadlineResult, 'bandSets' | 'instantSets' | 'lastLo' | 'lastHi' | 'ceiling'>>;

  /**
   * What a By a date run looked at: the line kept with it, else (a result saved before 18 Oct 2026) read
   * off the boxes it kept. Undefined for an older result without boxes: never guessed.
   */
  function deadlineSearchedOf(r: DeadlineSendBase): string | undefined {
    if (r.searched) return r.searched;
    if (!r.bandSets?.length || r.lastHi === undefined) return undefined;
    return searchedText(
      deadlineSearched({
        bandSets: r.bandSets,
        instantSets: r.instantSets,
        lastLo: r.lastLo,
        lastHi: r.lastHi,
        ceiling: r.ceiling,
      })
    );
  }

  /** The running date search's best route as a submission, for Send best so far. */
  function deadlineBestSoFarSubmission(nickname: string): Submission | null {
    const best = deadlineProgress.value?.best;
    if (!deadlineRunning.value || !deadlineRun || !best) return null;
    const priced = deadlineProgress.value?.priced ?? 0;
    return buildDeadlineSubmission(best, nickname, { ...deadlineRun, priced }, undefined, runningDeadlineCost(priced));
  }

  /**
   * A deadline route as a submission (schema 8): its chain ends at the highest last stop found
   * reachable by the date, so `finalTE` is that stop and the board ranks on it. Priced from the
   * run's own route start and TE; the account half is the loaded save's, as for any send.
   */
  function buildDeadlineSubmission(
    route: DeadlineRoute,
    nickname?: string,
    /** The run the route came from: the result on screen, or (a best so far) the run still going. */
    r: DeadlineSendBase | null = deadlineResult.value,
    /** The note as Share this result's box has it, when that is what is sent; else the run's own. */
    note?: string,
    /** What the run cost this machine (`deadlineRunCost`): a running run's so far; else the finished result's own. */
    cost?: RunCost | null
  ): Submission | null {
    if (!r || !route.chain.length || !(route.reachAt > r.planStart)) return null;
    const runCost =
      cost !== undefined
        ? cost
        : r === deadlineResult.value && deadlineCostKept && 'at' in r && deadlineCostKept.at === r.at
          ? deadlineCostKept.cost
          : null;
    const sub = buildSubmission({
      nickname,
      note: note ?? r.note,
      chain: [...route.chain],
      seconds: route.reachAt - r.planStart,
      legs: route.legs ?? [],
      planStart: r.planStart,
      timezone: useAutoPlannerStore().timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      currentTE: r.te,
      finalTE: route.chain[route.chain.length - 1],
      effort: 'deadline',
      availability: isConstrained((r.settings ?? usedSettings()).availability)
        ? (r.settings ?? usedSettings()).availability
        : null,
      holdShifts: (r.settings ?? usedSettings()).deferShifts,
      firstAscension: readFirstAscension(r.settings ?? usedSettings()),
      mode: r.simple ? 'simple' : 'advanced',
      // The level that found it (15 Oct): the Exhaustive tab's boxes, or the level bar's for a Search nearby
      // run (kept with the run). A nearby result saved before 15 Oct has none: left off, never guessed.
      level: r.simple ? levelOf(r.level) : 'exhaustive',
      chainsPriced: r.priced,
      searched: deadlineSearchedOf(r),
      // The run's own account, kept in its result; then the live run's; and only for a result saved
      // before results kept one, the loaded save (`sendSubmission` refuses it if that contradicts).
      ...((r.account as AccountSnapshot | undefined) ?? deadlineAccount ?? accountFields(r.te)),
      timeOff: usableTimeOff((r.settings ?? usedSettings()).timeOff),
      deadline: { at: r.deadline, ascendAt: route.ascendAt },
    });
    // Not `run`: the board reads that as a Fastest chain's speed (src/lib/deadlineRunCost.ts). Left off
    // for a result that did not run here (opened from the library, replayed): never guessed.
    return runCost ? ({ ...sub, deadlineRunCost: { ...runCost } } as Submission) : sub;
  }

  /** The finished By a date result's cost, kept with its `at` so only that result takes it. */
  let deadlineCostKept: { at: number; cost: RunCost | null } | null = null;
  /** What the running By a date run has cost this session so far (Send best so far). */
  function runningDeadlineCost(priced: number): RunCost | null {
    return deadlineRunCost({
      sessionSeconds: (Date.now() - deadlineStartedAt.value) / 1000,
      suspendedSeconds: deadlinePool?.suspendedSeconds ?? 0,
      priced,
      replayed: deadlineReplayed.value,
      workers: timeWeightedWorkers(
        deadlineWorkerMs.value,
        deadlineWorkersChangedAt.value,
        deadlineWorkersInPool.value,
        deadlineStartedAt.value,
        Date.now()
      ),
      cores: typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : null,
    });
  }

  // ------------------------------------------------------------------ Light's result (search/lightResult.ts)
  //
  // Light (StrongerCheck.vue) prices known routes: no search, no run. Its result goes to the board as the
  // same row a Fast result or a By a date answer makes, with `level: 'light'`, priced under what Light
  // priced under: taken when Light makes its pool (`beginLight`), as `deadlineRun` is for By a date.

  /** What Light priced under: the route start, the TE, the settings and the account, when it made its pool. */
  let lightRun: { planStart: number; te: number; settings: RunSettings; account: AccountSnapshot } | null = null;
  function beginLight(planStart: number, te: number): void {
    try {
      lightRun = { planStart, te, settings: snapshotSettings(), account: plainAccount(accountFields(te)) };
    } catch {
      lightRun = null;
    }
  }

  /** Light's result as a submission: Fastest's shape (schema 7, `effort: 'light'`) or By a date's
   *  (schema 8, `effort: 'deadline'`), with `level: 'light'`, `atOnce` and `lightFrom`. Null before Light
   *  priced anything here, or for a result from another route start. */
  function buildLightSubmission(r: LightResult, nickname?: string, note?: string): Submission | null {
    const run = lightRun;
    const b = r.best;
    if (!run || run.planStart !== r.planStart || !b.chain.length || !(b.seconds > 0)) return null;
    const st = run.settings;
    const date = r.goal.kind === 'date' ? r.goal : null;
    return buildSubmission({
      nickname,
      note,
      chain: [...b.chain],
      seconds: b.seconds,
      legs: b.legs ?? [],
      planStart: run.planStart,
      timezone: planTimezone(),
      currentTE: run.te,
      finalTE: b.chain[b.chain.length - 1],
      effort: date ? 'deadline' : 'light',
      level: 'light',
      atOnce: b.atOnce,
      lightFrom: b.from,
      availability: isConstrained(st.availability) ? st.availability : null,
      holdShifts: st.deferShifts,
      firstAscension: st.firstAscension,
      // The routes Light priced for this answer (at once, earlier, one TE lower).
      chainsPriced: r.routes.length,
      searched: searchedText(lightSearched(r.routes)),
      ...run.account,
      flags: b.seconds / 86400 > DECADES_LONG_DAYS ? ['decades-long'] : [],
      timeOff: usableTimeOff(st.timeOff),
      // By a date: Light makes the date when the last stop is reached by then (strongerCheck.ts `makesDate`).
      ...(date ? { deadline: { at: date.deadline, ascendAt: b.end } } : {}),
    });
  }

  /** Light's routes as a chains CSV (search/csv.ts), the same file as a search's, effort 'light'. */
  function lightCsvChunks(r: LightResult, note?: string): Iterable<string> {
    const run = lightRun;
    const raw = (getSimulationContext().rawBackup ?? null) as ReturnType<typeof getSimulationContext>['rawBackup'] | null;
    const equipped = raw ? getArtifactLoadoutFromBackup(raw) : null;
    const st = run?.settings ?? snapshotSettings();
    return chainsCsvChunks(
      r.routes.map(p => ({ key: p.chain.join(','), seconds: p.seconds, legs: p.legs ?? [] })),
      {
        planStart: r.planStart,
        timezone: planTimezone(),
        currentTE: run?.te ?? currentTE.value,
        final: r.best.chain[r.best.chain.length - 1],
        effort: 'light',
        firstAscension: st.firstAscension,
        availability: st.availability,
        timeOff: usableTimeOff(st.timeOff),
        seedChain: [],
        runNote: note,
        searched: searchedText(lightSearched(r.routes)),
        inventory: raw ? describeVirtueInventory(raw) : undefined,
        loadouts: [
          { label: 'equipped in the backup', loadout: equipped },
          { label: 'best earnings set available', loadout: raw ? getOptimalEarningsSet(raw) : null },
        ],
      }
    );
  }

  /** The key a Light result is remembered under once sent (`aap-submitted:light|...`). */
  function lightKeyOf(r: LightResult): string {
    return lightResultKey(r, lightRun?.te ?? currentTE.value);
  }
  /** This Light result was sent from this browser: Send locks. */
  function lightSent(r: LightResult | null): boolean {
    return !!r && sentRecords.value.has(lightKeyOf(r));
  }

  /**
   * Where a submission is sent, or empty when nowhere is configured.
   *
   * Read from the build's environment rather than hardcoded, because this project is forked and
   * self-hosted and there is no single collector anyone should be posting to by default. With it
   * unset the UI falls back to "save the file and share it yourself", which needs no server at
   * all and is the only mode that works offline.
   *
   * The command line can name one with `--collector` (scripts/siteRun.ts sets `__AAP_SUBMIT_URL__`
   * before the store is first used): its build may have been made where no collector was configured.
   */
  const cliSubmitUrl = ((globalThis as { __AAP_SUBMIT_URL__?: string }).__AAP_SUBMIT_URL__ ?? '').trim();
  const submitUrl = cliSubmitUrl || (import.meta.env.VITE_SUBMIT_URL as string | undefined)?.trim() || '';
  /**
   * Where the board's SENDS go (lib/boardSubmitUrl.ts): the result, a progress send / Send best so far, and what
   * follows a sent row (its CSV and deltas, the full CSV, Put my name on it). `VITE_BOARD_SUBMIT_URL` when the build
   * has one (egg-beta: a newer simulator, so a test board), else `submitUrl` itself. Reading the board, My Runs and the
   * rechecks follow it (spec-betaboard, 16 Nov 2026); the rest (follow, prefs, answers, sync, the beacon) stays on
   * `submitUrl`. A `--collector` on the command line names one collector for all of it.
   */
  const boardSetting = cliSubmitUrl ? '' : buildBoardSetting();
  const sendUrl = boardSubmitUrlOf(boardSetting, submitUrl);
  /** This build sends results to a board of their own (the note near Before you send says so). */
  const boardSendSeparate = !!boardSetting;

  /** The board itself, derived from the send endpoint (the submit endpoint unless the build has its own board, spec-betaboard):
   *  they are the same Worker, and two env vars that have to agree is one more thing to get wrong. */
  const leaderboardUrl = computed(() => sendUrl.replace(/\/submit\/?$/, '/'));

  /**
   * Ship it. Resolves to a short status string for the UI; never throws.
   *
   * The CSV goes as a SEPARATE request rather than as a field in the JSON, for two reasons: it is
   * megabytes of text that would have to be escaped into a string first, and the headline result
   * is worth keeping even when the bulky half fails. A failed CSV upload therefore downgrades the
   * message rather than failing the whole submission.
   */
  /**
   * RESULTS ALREADY ON THE BOARD, remembered per browser. The same result was being sent twice --
   * the automatic send and then the Send button, or anonymously and then with a name -- because a
   * finished send re-enabled the button (13 plans on the board had copies, 25 Sep 2026). The key is
   * what makes it the same result: target, chain, days to 1e-4 (the collector's own precision), plan
   * start, starting TE and the settings that change the answer.
   */
  function resultKey(): string {
    const sp = searchSpace.value;
    // The run's own target, start TE, Hold shifts and silo trick, not the live boxes (code review 22 Nov 2026,
    // rel-chainsearch-1-4): a Setup change after a send unlocked Submit and stranded the kept copy. At a run's end they
    // equal the live values, so keys written before still match.
    const used = usedSettings();
    return [
      bestChain.value.at(-1) ?? finalTE.value,
      bestChain.value.join(' '),
      Math.round(bestDays.value * 1e4),
      // The route start the submission itself carries (see buildRunSubmission).
      resultsPlanStart(),
      runTEUsed ?? currentTE.value,
      // 'fresh' was this key's tag for Fastest (the boolean off) before 9 Oct, so Fastest keeps it and
      // Prestige Now gets one of its own: results already sent still read as sent. Continue my
      // build-up (10 Oct) likewise.
      { continue: 'fc', auto: 'fresh', fresh: 'now', buildup: 'bu' }[used.firstAscension],
      used.deferShifts ? 'hold' : 'free',
      // Only when on, so every key written before stays as it was. Humility-stay is a browser setting, not one of the
      // run's settings: read live, as before.
      ...(used.siloTrick ? ['trick'] : []),
      ...(humilityStay.value ? ['humility'] : []),
      ...shipsKeyParts(humilityShips.value),
      // What makes it a different ROW on the board even with the same answer: a different space or
      // sweep, or a partial run versus the finished one.
      sp ? JSON.stringify([sp.mode, sp.bands ?? sp.range, sp.minGap]) : 'staged',
      runSweepTag?.preset ?? '',
      stoppedEarly.value ? 'partial' : 'whole',
    ].join('|');
  }
  /** `resultKey()`, or null when the settings it reads cannot be read. */
  function safeResultKey(): string | null {
    try {
      return resultKey();
    } catch {
      return null;
    }
  }

  /**
   * What this browser knows about a result it sent: when, the row id the collector stored it under
   * (or, for a copy it already had, the id of that row), and the name it went with ('' for none).
   * The id and name are what "Put my name on it" needs. Stored as JSON under `aap-submitted:<key>`;
   * a value from before this was recorded is a bare ISO date, read as a send with no id.
   */
  interface SentRecord {
    at: string;
    id?: string;
    nickname?: string;
    /** Refused for the leaderboard but stored (collector "quarantine"): `id` is the code to quote, not
     *  a board row, so there is no name to put on it. */
    quarantined?: boolean;
  }
  const SENT_PREFIX = 'aap-submitted:';
  function readSentRecord(raw: string | null): SentRecord {
    if (raw && raw.startsWith('{')) {
      try {
        const v = JSON.parse(raw) as Partial<SentRecord>;
        return {
          at: typeof v.at === 'string' ? v.at : '',
          ...(typeof v.id === 'string' ? { id: v.id } : {}),
          ...(typeof v.nickname === 'string' ? { nickname: v.nickname } : {}),
          ...(v.quarantined === true ? { quarantined: true } : {}),
        };
      } catch {
        /* fall through */
      }
    }
    return { at: raw ?? '' };
  }
  const sentRecords = ref<Map<string, SentRecord>>(
    (() => {
      const out = new Map<string, SentRecord>();
      try {
        for (const k of Object.keys(localStorage)) {
          if (k.startsWith(SENT_PREFIX)) out.set(k.slice(SENT_PREFIX.length), readSentRecord(localStorage.getItem(k)));
        }
        // Only the newest 200 sends are remembered (lib/trackerPrune.ts; 29 Nov 2026 review: one key per send, forever).
        for (const k of sentKeysToDrop(out)) {
          out.delete(k);
          localStorage.removeItem(SENT_PREFIX + k);
        }
      } catch {
        /* storage unavailable: nothing remembered */
      }
      return out;
    })()
  );
  /** True once this exact result has been sent from this browser: the Submit buttons lock. */
  const alreadySubmitted = computed(() => {
    if (!(bestDays.value > 0)) return false;
    const key = safeResultKey();
    // The settings it reads could not be read: never lock a button on a guess.
    return key != null && sentRecords.value.has(key);
  });
  /** The send of the result on screen, when it was sent from this browser. */
  const sentRecord = computed<SentRecord | null>(() => {
    if (!(bestDays.value > 0)) return null;
    const key = safeResultKey();
    return key != null ? (sentRecords.value.get(key) ?? null) : null;
  });
  function rememberSent(key: string | null, record: Omit<SentRecord, 'at'> = {}): void {
    // Never allowed to fail a send that has already landed.
    if (!key) return;
    const full: SentRecord = { at: new Date().toISOString(), ...record };
    const next = new Map(sentRecords.value);
    next.set(key, full);
    sentRecords.value = next;
    try {
      localStorage.setItem(SENT_PREFIX + key, JSON.stringify(full));
    } catch {
      // Not remembered past this visit; the button still locks until the page is reloaded.
    }
  }
  /** A name as the collector would store it: trimmed, any player id redacted, at most 40 characters. */
  function cleanName(name: string): string {
    const t = cleanNickname(name).trim();
    return t ? scrubIdentifiers(t).slice(0, 40) : '';
  }
  /**
   * The name "Put my name on it" would put on the result on screen, or '' when there is nothing to
   * do: it was not sent from this browser, the collector gave no id, the box is empty, or the box
   * already says what was sent.
   */
  function nameToClaim(name: string): string {
    const rec = sentRecord.value;
    if (!rec?.id || rec.quarantined) return '';
    const clean = cleanName(name);
    return clean && clean !== (rec.nickname ?? '') ? clean : '';
  }
  /**
   * The same for a row read off the board (By a date's `deadlineOnBoard`: the account's own rows, which By a date's sends
   * are not remembered as): the name Put my name on it would put on it, or '' when it has no id, the box is empty, or the
   * row already carries the name.
   */
  function claimableName(row: { id?: string; nickname?: string } | null, name: string): string {
    if (!row?.id) return '';
    const clean = cleanName(name);
    return clean && clean !== (row.nickname ?? '') ? clean : '';
  }

  // ------------------------------------------------------------------------- already on the board, on load
  //
  // A result this browser already put on the Leaderboard is said so before Send is pressed (Jordan, 27 Oct
  // 2026: By a date offered "Send 313 TE by this date" for a run already there, and only the press said so).
  // By a date's sends are not remembered in this browser (`rememberSent` is Fastest's and Light's), and a
  // kept result can land without its copy being dropped, so the account's own rows are read: GET /mine with
  // this browser's code (search/sentOnBoard.ts compares them as the collector does). Read once per account
  // and visit, and again after a send; never with no code (none is minted here). Not read, nothing changes.

  /** The account's rows sent with this browser's code, or null until read (or unreadable). */
  const mineRows = ref<BoardRow[] | null>(null);
  /** The partition `mineRows` was read for ('' for none yet, or to read again). */
  let mineFor = '';
  let mineLoad: Promise<void> | null = null;
  async function loadMineRows(): Promise<void> {
    if (!submitUrl) return;
    const partition = await accountPartition();
    if (!partition) return;
    if (mineFor === partition) return mineLoad ?? undefined;
    if (mineFor) mineRows.value = null;
    mineFor = partition;
    const token = existingOwnerToken(partition);
    if (!token) return;
    const load = fetchMineRows(sendUrl.replace(/\/submit\/?$/, ''), token).then(rows => {
      if (mineFor === partition && rows) mineRows.value = rows;
    });
    mineLoad = load.finally(() => {
      if (mineLoad === load) mineLoad = null;
    });
    return mineLoad;
  }
  /** Rows that could be this result: this browser's, the same route and time. Cheap, before a payload is built. */
  function mineLike(chain: readonly number[], days: number): boolean {
    const d = Math.round(days * 1e4);
    const c = chain.join(' ');
    return !!mineRows.value?.some(
      r => r.yours === true && (r.chain ?? []).join(' ') === c && Math.round((r.durationDays ?? NaN) * 1e4) === d
    );
  }
  /** Fastest's result on screen, when its row is already on the board. */
  const fastestOnBoard = computed<BoardRow | null>(() => {
    if (!mineRows.value || isRunning.value || !(bestDays.value > 0) || !mineLike(bestChain.value, bestDays.value))
      return null;
    try {
      return sentRowFor(buildRunSubmission(''), mineRows.value);
    } catch {
      return null;
    }
  });
  /** By a date's `route` (of the result on screen), when its row is already on the board. */
  function deadlineOnBoard(route: DeadlineRoute | null): BoardRow | null {
    const r = deadlineResult.value;
    if (!route || !r || !mineRows.value || !mineLike(route.chain, (route.reachAt - r.planStart) / 86400)) return null;
    try {
      return sentRowFor(buildDeadlineSubmission(route, ''), mineRows.value);
    } catch {
      return null;
    }
  }
  /** A kept result (Send it now) whose row is already on the board. */
  function pendingOnBoard(p: PendingSend): BoardRow | null {
    return sentRowFor(p.payload, mineRows.value);
  }

  // ------------------------------------------------------------------------- re-checks
  //
  // Schema 7's `rechecks` (search/rechecks.ts has the why): the player's best three current plans
  // already on the board, priced again from THIS run's save. Their routes come from GET /mine -- the
  // rows sent with this browser's code for the account -- or, from an older collector or for runs
  // sent before the code existed, from GET /all rows with this save's timezone and artifacts. Their
  // days come from this run's own table when it priced them, else from the run's workers in the last
  // seconds before it ends (only when the run is going to send itself, `recheck: true`), else not at
  // all. Nothing here may hold a send up by more than RECHECK_BUDGET_MS, or fail one.

  const RECHECK_BUDGET_MS = 10_000;
  /** How long a fetched set of plans is reused: a run's end and its send are seconds apart. */
  const RECHECK_REUSE_MS = 5 * 60_000;
  /**
   * Rechecks from the player's NAMED plans and from their ANONYMOUS ones, kept apart. `rechecks` is
   * public, and a re-check is by definition the same player's plan: sent with a named run it would
   * put the player's name on the routes of their anonymous plans, and sent with an anonymous run it
   * would spell out their named route -- either way tying an anonymous run to a name, which the
   * consent text promises an anonymous send never does. So a send carries only the set that matches
   * it, and both are worked out, since the name box can change after the run ends.
   */
  interface RecheckSets {
    named: Recheck[];
    anonymous: Recheck[];
  }
  const NO_RECHECKS: RecheckSets = { named: [], anonymous: [] };
  /** The rechecks worked out for one result, by `resultKey()`. */
  const recheckState = ref<{ key: string; rechecks: RecheckSets } | null>(null);
  /** Days the run's workers priced for rechecks at its end, by chain key. Cleared when a run starts. */
  let recheckPriced = new Map<string, number>();
  let recheckFetch: { key: string; at: number; plans: Promise<Plan[]> } | null = null;

  /** The rechecks for a send of this result, named or not; null when none are worked out yet. */
  function rechecksFor(key: string | null, named: boolean): Recheck[] | null {
    if (key == null || recheckState.value?.key !== key) return null;
    return recheckState.value.rechecks[named ? 'named' : 'anonymous'];
  }

  /** The loaded account's partition hash (lib/storage/db.ts `hashID`), or '' with no account. */
  async function accountPartition(): Promise<string> {
    if (partitionHash) return partitionHash;
    // No panel has recorded the player yet (By a date, or the instant answer on its own): the save's.
    const id = currentPlayerId || (useInitialStateStore().rawBackup as { eiUserId?: string } | null)?.eiUserId || '';
    return id ? await hashID(id).catch(() => '') : '';
  }

  /** This save's "timezone + best artifact per family", as a row from it carries; null with no save. */
  function saveAccountKey(): string | null {
    const raw = useInitialStateStore().rawBackup;
    if (!raw) return null;
    const labels = bestPerFamily(keepVirtueArtifacts(virtueInventory(raw).artifacts)).map(a => a.label);
    return accountKeyOf({ timezone: planTimezone(), artifacts: labels });
  }

  /** Rows from a collector answer, loosely: a row without a route is not a row. */
  function boardRows(body: unknown): BoardRow[] {
    // Made to match its type first (lib/boardRowGuard.ts): a bare row never breaks the recheck.
    return normalizeBoardRows<BoardRow>((body as { rows?: unknown } | null)?.rows);
  }

  async function fetchRecheckPlans(partition: string, target: number): Promise<Plan[]> {
    const base = sendUrl.replace(/\/submit\/?$/, '');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), RECHECK_BUDGET_MS);
    try {
      let rows: BoardRow[] = [];
      // Read-only: an account this browser never sent for has no code, and gets none minted here.
      const token = existingOwnerToken(partition);
      if (token) {
        try {
          const res = await fetch(`${base}/mine`, { headers: { 'x-owner-token': token }, signal: ctrl.signal });
          if (res.ok) rows = boardRows(await res.json()).map(r => ({ ...r, yours: true }));
        } catch {
          // An older collector has no /mine; the fallback below still works.
        }
      }
      let accountKey: string | null = null;
      if (!rows.some(r => r.finalTE === target && !r.flags?.length)) {
        accountKey = saveAccountKey();
        if (accountKey) {
          const res = await fetch(`${base}/all?final=${encodeURIComponent(String(target))}`, { signal: ctrl.signal });
          if (res.ok) rows = [...rows, ...boardRows(await res.json()).filter(r => accountKeyOf(r) === accountKey)];
        }
      }
      return currentPlans(rows, accountKey, target, Date.now());
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  /** The player's current plans at this target, fetched once and shared by the run's end, the
   *  preview and the send. Empty with no collector or no account. */
  async function recheckPlans(): Promise<Plan[]> {
    if (!submitUrl) return [];
    const partition = await accountPartition();
    if (!partition) return [];
    const key = `${partition}|${finalTE.value}`;
    if (recheckFetch && recheckFetch.key === key && Date.now() - recheckFetch.at < RECHECK_REUSE_MS) {
      return recheckFetch.plans;
    }
    const plans = fetchRecheckPlans(partition, finalTE.value);
    recheckFetch = { key, at: Date.now(), plans };
    return plans;
  }

  /** The settings this run priced under, as `recheckChains` compares them. */
  function recheckRun(): RecheckRun {
    return {
      currentTE: runTEUsed ?? currentTE.value,
      finalTE: finalTE.value,
      winner: [...bestChain.value],
      window: isConstrained(usedSettings().availability) ? describeAvailability(usedSettings().availability) : null,
      holdShifts: usedSettings().deferShifts,
      firstAscension: usedSettings().firstAscension,
      timeOff: usableTimeOff(usedSettings().timeOff),
    };
  }

  /** Seconds this run knows for each chain: its own table first, then the end-of-run pricing. */
  function knownSeconds(chains: readonly number[][]): Map<string, number> {
    const want = new Set(chains.map(c => c.join(',')));
    const out = new Map<string, number>();
    for (const cache of [coarseCache, liveCache]) {
      for (const e of cache) if (want.has(e.key) && e.seconds > 0) out.set(e.key, e.seconds);
    }
    for (const k of want) {
      const s = recheckPriced.get(k);
      if (!out.has(k) && s && s > 0) out.set(k, s);
    }
    return out;
  }

  /** Resolves to the promise's value, or to null once `deadline` (ms since the epoch) passes. */
  function byDeadline<T>(promise: Promise<T>, deadline: number): Promise<T | null> {
    const wait = Math.max(0, deadline - Date.now());
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), wait);
      promise.then(
        v => {
          clearTimeout(timer);
          resolve(v);
        },
        () => {
          clearTimeout(timer);
          resolve(null);
        }
      );
    });
  }

  /**
   * Work out the rechecks for the result on screen within `budgetMs`, for a named send and for an
   * anonymous one (`RecheckSets`). `livePool` is the run's own pool while it still exists (the end of
   * a run); chains its table did not price are priced there. Never throws; empty lists when there is
   * nothing to re-check or no time to do it.
   */
  async function computeRechecks(budgetMs: number, livePool: ChainSearchPool | null = null): Promise<RecheckSets> {
    if (!submitUrl || !bestChain.value.length || !(bestDays.value > 0)) return NO_RECHECKS;
    const deadline = Date.now() + budgetMs;
    try {
      const plans = await byDeadline(recheckPlans(), deadline);
      if (!plans?.length) return NO_RECHECKS;
      const run = recheckRun();
      const isNamed = (p: Plan) => !!p.row.nickname?.trim();
      const wanted = {
        named: recheckChains(
          plans.filter(p => isNamed(p)),
          run
        ),
        anonymous: recheckChains(
          plans.filter(p => !isNamed(p)),
          run
        ),
      };
      const byKey = new Map([...wanted.named, ...wanted.anonymous].map(c => [c.join(','), c]));
      const chains = [...byKey.values()];
      if (!chains.length) return NO_RECHECKS;
      if (livePool) {
        const known = knownSeconds(chains);
        const missing = chains.filter(c => !known.has(c.join(',')));
        if (missing.length) {
          // Copies, not the arrays above: a worker cannot be posted a reactive proxy (see the
          // winner fill-in in startExhaustive).
          const got = await byDeadline(livePool.evaluate(missing.map(c => [...c])), deadline);
          for (const r of got?.results ?? []) if (r.seconds > 0) recheckPriced.set(r.chain.join(','), r.seconds);
        }
      }
      const known = knownSeconds(chains);
      const priced = (list: readonly number[][]): Recheck[] =>
        list.flatMap(c => {
          const s = known.get(c.join(','));
          return s ? [{ chain: [...c], days: Number((s / 86400).toFixed(4)) }] : [];
        });
      return { named: priced(wanted.named), anonymous: priced(wanted.anonymous) };
    } catch {
      return NO_RECHECKS;
    }
  }

  /**
   * Work the rechecks out ahead of the send, so "Show exactly what is sent" shows them. The panels
   * call this once the player has opted in to sharing -- it reads the board with this browser's
   * code, which is not something to do for a player who has not said they want to send anything.
   */
  async function prepareRechecks(): Promise<void> {
    const key = safeResultKey();
    if (key == null || recheckState.value?.key === key) return;
    const rechecks = await computeRechecks(RECHECK_BUDGET_MS);
    if (safeResultKey() === key) recheckState.value = { key, rechecks };
  }

  /** The end-of-run hook: price what the table did not, on the pool that is about to be terminated. */
  async function recheckBeforeTheEnd(livePool: ChainSearchPool): Promise<void> {
    const key = safeResultKey();
    if (key == null) return;
    // A few plans want a few workers: the rest are let go first, so their memory is back before the
    // send builds its CSV. And none at all when the page is already short of memory: then only the
    // run's own prices are used (rechecks never hold up or fail a send).
    let pricing: ChainSearchPool | null = livePool;
    try {
      livePool.resize(Math.min(livePool.size, RECHECK_WORKERS));
      if (memoryTight(livePool)) pricing = null;
    } catch {
      pricing = null;
    }
    if (!pricing) blackBox.note('rechecks: memory is tight, so only the run’s own prices are used');
    const rechecks = await computeRechecks(RECHECK_BUDGET_MS, pricing);
    recheckState.value = { key, rechecks };
  }

  /**
   * The page plus its workers are near what the browser allows one page: main heap plus each worker's
   * (or ~150 MB a worker where they don't say) past MEMORY_TIGHT_MB, or the main heap past 70% of its
   * own limit. False where the browser does not tell (only Chromium does).
   */
  function memoryTight(p: ChainSearchPool | null): boolean {
    try {
      const mem = (performance as Performance & { memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number } })
        .memory;
      const used = mem?.usedJSHeapSize;
      if (typeof used !== 'number') return false;
      const mb = used / 1048576;
      const heaps = p ? p.workerHeaps() : [];
      const workersMB = heaps.reduce<number>((n, h) => n + (typeof h === 'number' ? h : WORKER_MB_GUESS), 0);
      if (mb + workersMB > MEMORY_TIGHT_MB) return true;
      return typeof mem?.jsHeapSizeLimit === 'number' && used > 0.7 * mem.jsHeapSizeLimit;
    } catch {
      return false;
    }
  }

  /** The reply of a POST /submit, read loosely: an older collector sends only the first three. */
  interface SubmitReply {
    id?: string;
    uploadToken?: string;
    /** With a progress send's `csvRun`: the token for its deltas (search/csvDelta.ts). */
    deltaToken?: string;
    flagged?: string[];
    duplicate?: 'exact' | 'result';
    firstAt?: string;
    renamed?: boolean;
    /** On an exact copy: the name the stored row is on the board under ('' for none). */
    nickname?: string;
    /** A send with `replaces`: the provisional row it took the place of, or why it could not. */
    replaced?: string;
    replaceRefused?: string;
    /** Refused for the leaderboard but stored privately (collector "quarantine"); `id` is its code. */
    quarantined?: boolean;
    reasons?: string[];
    reasonText?: string;
  }

  /** A send in the run timeline's log (search/runTimeline.ts). Never throws. */
  function noteTimelineSend(s: Omit<runTimeline.SendNote, 'now'>): void {
    runTimeline.updateTimeline(t => runTimeline.noteSendIn(t, { ...s, now: Date.now() }));
  }
  /**
   * "Also send diagnostics" on a By a date send: the run timeline beside them, as `timing` (private,
   * like `diagnostics`: the collector keeps a body's unknown fields under `extra:<id>`, whole or not
   * at all within 16 KB, and the timeline is held to 8 KB). Only the run the payload is about.
   */
  function withTimeline(payload: Submission): Submission {
    if (!payload.diagnostics || payload.deadline === undefined) return payload;
    const timing = runTimeline.timelineFor(payload.deadline);
    return timing ? { ...payload, timing } : payload;
  }

  /**
   * "Share my instant baseline with my runs" (lib/instantBaseline.ts): the instant answer logged in this browser for
   * the run's goal and save, added to the row. Nothing when the box isn't ticked or no baseline is logged.
   */
  function withBaseline(payload: Submission): Submission {
    if (payload.baseline || !consentAgreed('shareBaseline')) return payload;
    const e = findBaseline(readBaselines(), {
      account: accountOf(useInitialStateStore().rawBackup) || null,
      goal: rowGoalWords(payload),
      backupTime: rowBackupTime(payload),
    });
    return e ? { ...payload, baseline: rowBaselineOf(e) } : payload;
  }

  /**
   * A run's own final send holds `resultSending` until it is done, its table's upload included (code review 22 Nov
   * 2026, rel-ui-1): the Fastest sends set nothing, so the egg-beta reload fired mid-send. Not a best so far, nor a
   * result sent from a file or a kept one (`saved`: Send it now holds it itself). Held only when nothing holds it
   * already: `resultSending` is one flag, not a count, so a send inside an outer hold (sendDeadlineAnswer, a By a date
   * run's end) leaves that hold to its owner rather than clear it on the way out.
   */
  async function sendSubmission(...args: Parameters<typeof sendSubmissionNow>): ReturnType<typeof sendSubmissionNow> {
    const [payload, , saved] = args;
    const hold = !saved && payload.provisional !== true && !resultSending.value;
    if (!hold) return sendSubmissionNow(...args);
    beginResultSend();
    try {
      return await sendSubmissionNow(...args);
    } finally {
      endResultSend();
    }
  }

  async function sendSubmissionNow(
    payload: Submission,
    /**
     * The table: text, or better its chunks (`exportCsvChunks`, `deadlineCsvChunksNow`), compressed a
     * chunk at a time so the whole file never sits in the page as one string (search/progressSend.ts),
     * or bytes already gzipped (`{ gz }`: a By a date send kept them, `sendDeadlineAnswer`).
     */
    csv?: string | Iterable<string> | { gz: ArrayBuffer },
    /**
     * For a result sent later from a file (the command line's `submit --from`): no run is loaded, so
     * the account's partition hash and the result's own key come from the file instead of this
     * store. Without it, exactly the site's send.
     */
    saved?: {
      partition: string;
      resultKey: string | null;
      /** Light's result (`sendLightResult`): sent beside the run on screen, never as it. Its table is its
       *  own (`pendingTable.source` 'light'), and a By a date one is remembered as sent too. */
      light?: boolean;
    }
  ): Promise<{
    ok: boolean;
    message: string;
    duplicate?: 'exact' | 'result';
    id?: string;
    tooSoon?: boolean;
    /** With `tooSoon`: seconds until the collector will take another best so far. */
    retryAfter?: number;
    /** With `tooSoon`: it was the collector's daily cap on progress sends, not its 25-minute gap. */
    dailyCap?: boolean;
    /** A provisional row's token for its CSV so far (`sendBestSoFar` posts it itself). */
    uploadToken?: string;
    /** And for its deltas, when the collector takes them (search/csvDelta.ts). */
    deltaToken?: string;
    /** Refused for the leaderboard but stored (collector "quarantine"): `ok` (nothing to retry, nothing
     *  left unsent), `message` says so with the code to quote, and `id` is that code. */
    quarantined?: boolean;
  }> {
    if (!sendUrl) return { ok: false, message: "the planner's server is not configured" };
    // The instant baseline, when the player shares it (never for a result sent from a file: another save's).
    if (!saved) payload = withBaseline(payload);
    // A payload whose start contradicts its own save is never sent, from any screen or the command
    // line: the board would file it under a TE the route was not priced from.
    const contradiction = startContradictsSave(payload);
    if (contradiction) return { ok: false, message: contradiction };
    // A deadline route (schema 8) is its own result: it must not mark the fastest run on screen as
    // sent, nor drop that run's pending table, nor pick up its rechecks.
    const deadlineSend = payload.deadline !== undefined;
    // The key of the result being SENT, taken now: the awaits below give the page time to change it.
    const sentKey = saved ? saved.resultKey : safeResultKey();
    // A best so far (Send best so far): no table, no rechecks, and the result is not "sent" -- the
    // run's final send is still to come, and must not be turned away as a copy.
    const provisional = payload.provisional === true;
    // Only a Fastest table (code review 22 Nov 2026, rel-chainsearch-2-7): By a date's stays for its own Retry the table.
    if (!deadlineSend && !provisional && !saved?.light && pendingTable.value?.source === 'fastest') pendingTable.value = null;
    // Schema 7's rechecks, when the payload is this run's result and has none yet. Bounded, and a
    // failure only means the send goes without them.
    // By the chain alone (it ends at the run's target): the target box may have changed since.
    const thisRun =
      !saved &&
      !deadlineSend &&
      payload.chain?.length === bestChain.value.length &&
      payload.chain.every((v, k) => v === bestChain.value[k]);
    // The run's final send takes the place of its best so far on the board (collector "Provisional
    // rows"): the result on screen, from this screen's run, never one sent from a file.
    const kind = deadlineSend ? 'deadline' : 'fastest';
    // A best so far still on its way (Stop pressed while one was sending, or the automatic one just
    // went) must land first: its row is the one this final send replaces. Without the wait, a final
    // sent before its reply had no `replaces` (or the older row's), and the best so far stayed on the
    // board beside the result. Every final send, whichever screen sends it, comes through here.
    if (!saved && !provisional) await bestSoFarSettled();
    // The result as kept when its run finished (`keepFinishedResult`): its CSV is already built, and
    // the yes given now is recorded on it, so a page that dies mid-send offers Send it now next time.
    let kept: PendingSend | null = null;
    if (!saved && !provisional) {
      await pendingBuild;
      kept = pendingFor(payload, sentKey);
      if (kept) {
        if (csv && kept.csvGz) csv = { gz: kept.csvGz };
        await notePendingConsent(kept, {
          nickname: payload.nickname ?? '',
          sendCsv: !!csv,
          sendDiagnostics: !!payload.diagnostics,
        });
      }
    }
    const held = provisionalRows.value[kind];
    if (!saved && !provisional && held && payload.replaces === undefined && (deadlineSend || thisRun)) {
      payload = { ...payload, replaces: held.id };
    }
    if (thisRun && !provisional && !payload.rechecks?.length) {
      // Only the set that matches this send's name, or lack of one (see `RecheckSets`).
      const set = isNamed(payload.nickname) ? 'named' : 'anonymous';
      const rechecks = rechecksFor(sentKey, set === 'named') ?? (await computeRechecks(RECHECK_BUDGET_MS))[set];
      if (rechecks.length) payload = { ...payload, rechecks };
    }
    /**
     * Refused for the leaderboard, but stored (collector "quarantine"). Never retried and never kept as
     * unsent: the same run would only be refused again, and it is stored already. The result counts as
     * sent (its Submit locks), with the code to quote in place of a row. Its table goes along as
     * evidence, privately; a best so far's CSV so far follows from `sendBestSoFar` with the token.
     */
    const quarantined = async (r: SubmitReply) => {
      const code = typeof r.id === 'string' ? r.id : '';
      if (kept) void dropPending(kept.id);
      if ((!deadlineSend || saved?.light) && !provisional)
        rememberSent(sentKey, { ...(code ? { id: code } : {}), quarantined: true });
      // The run is over either way: its best so far stays where it was (nothing replaced it).
      if (!provisional && payload.replaces) markProvisionalDone(payload.replaces);
      if (!provisional && payload.replaces && provisionalRows.value[kind]?.id === payload.replaces)
        setProvisional(kind, null);
      let message = quarantineMessage(code, Array.isArray(r.reasons) ? r.reasons : [], r.reasonText ?? '');
      const base = { ok: true, quarantined: true, ...(code ? { id: code } : {}) };
      if (provisional)
        return {
          ...base,
          message,
          ...(r.uploadToken ? { uploadToken: r.uploadToken } : {}),
          ...(typeof r.deltaToken === 'string' ? { deltaToken: r.deltaToken } : {}),
        };
      if (csv && code && r.uploadToken) {
        try {
          let body: ArrayBuffer | null;
          if (typeof csv === 'string') body = await gzip(scrubIdentifiers(csv));
          else if ('gz' in csv) body = csv.gz;
          else {
            const gz = await gzipChunksCapped(csv, TABLE_LIMIT_BYTES, scrubIdentifiers);
            body = gz.ok ? gz.body : null;
          }
          const up = body
            ? await uploadCsv(
                `${sendUrl.replace(/\/submit\/?$/, '/csv')}?id=${encodeURIComponent(code)}`,
                r.uploadToken,
                body
              )
            : null;
          if (up && (up.kind === 'stored' || up.kind === 'already')) message += ' Its CSV was stored with it.';
          else if (up?.kind === 'failed') blackBox.note(`kept-off-the-board send: CSV not stored: ${up.why}`);
        } catch {
          // The row is stored; the table was only evidence.
        }
      }
      return { ...base, message };
    };
    let reply: SubmitReply;
    // The owner code (search/owner.ts): what lets this browser find the run again if it lands on
    // the flagged board, fold a repeated send, put a name on it later, and let this account's later
    // runs replace its older plans. Random, per account, never derived from the player id.
    const partition = saved ? saved.partition : await accountPartition();
    const owner = partition ? ownerToken(partition) : null;
    // A board that never answers must not leave the send on "Sending..." for good.
    const ctrl = new AbortController();
    const answerTimer = setTimeout(() => ctrl.abort(), SUBMIT_TIMEOUT_MS);
    // The run timeline's send log (search/runTimeline.ts): By a date sends only, the run it is about.
    const body = JSON.stringify(payload);
    const logSend = (ok: boolean, status: number | null) => {
      if (deadlineSend && !saved?.light) noteTimelineSend({ what: provisional ? 'progress' : 'final', ok, status, bytes: body.length });
    };
    try {
      // ?quarantine=1: a run the collector refuses for the board but stores comes back as an answer
      // (`quarantined`), not as an error to retry. An older collector ignores it.
      const res = await fetch(quarantineAwareUrl(sendUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(owner ? { 'x-owner-token': owner } : {}) },
        body,
        signal: ctrl.signal,
      });
      logSend(res.ok, res.status);
      if (!res.ok) {
        // Say WHY. The collector answers a rejection with the list of problems -- "unknown
        // schema 1", "chain must strictly increase" -- and reporting only the status code turned
        // an answerable message into a wall. A stale build submitting an old schema looked
        // exactly like a broken collector.
        const detail = (await res.json().catch(() => ({}))) as {
          problems?: string[];
          retryAfter?: number;
          tooSoon?: boolean;
          dailyCap?: boolean;
        };
        // The collector's daily cap on progress sends (collector "Provisional rows"): until UTC midnight.
        if (res.status === 429 && detail.tooSoon && detail.dailyCap) {
          const wait = Math.max(1, detail.retryAfter ?? 3600);
          return {
            ok: false,
            message: `the Leaderboard takes at most 48 progress sends a day from one account; more after midnight UTC, in ${aboutIn(wait * 1000)}.`,
            tooSoon: true,
            dailyCap: true,
            retryAfter: wait,
          };
        }
        // A best so far sent too soon after the last one (the collector's own gap, collector "Provisional rows").
        if (res.status === 429 && detail.tooSoon) {
          const minutes = Math.max(1, Math.ceil((detail.retryAfter ?? 60) / 60));
          return {
            ok: false,
            message: `You can send again in ${minutes} min.`,
            tooSoon: true,
            retryAfter: Math.max(1, detail.retryAfter ?? 60),
          };
        }
        if (res.status === 429) return { ok: false, message: tooManySubmissionsMessage(detail.retryAfter) };
        const why = detail.problems?.length ? `: ${detail.problems.join('; ')}` : '';
        return { ok: false, message: `the planner's server said ${res.status}${why}` };
      }
      reply = ((await res.json().catch(() => ({}))) ?? {}) as SubmitReply;
    } catch {
      logSend(false, null);
      // Ordinary: someone is offline, or the collector is down. It must not look like the run
      // broke, and "Failed to fetch" -- the browser's own words -- says neither what happened nor
      // that nothing is lost.
      return {
        ok: false,
        message: ctrl.signal.aborted
          ? `the Leaderboard didn't answer within ${Math.round(SUBMIT_TIMEOUT_MS / 1000)} seconds. Your results are still here; press it again in a while.`
          : "could not reach the planner's server (check your connection). Your results are still here. Press Submit again once you are back online, or use Save the file instead to keep a copy.",
      };
    } finally {
      clearTimeout(answerTimer);
    }
    if (reply.quarantined === true) return quarantined(reply);
    const { id, uploadToken, flagged } = reply;
    const duplicate = reply.duplicate === 'exact' || reply.duplicate === 'result' ? reply.duplicate : undefined;
    // On the board: the kept copy has done its job (a table that did not upload has Retry the table).
    if (kept) void dropPending(kept.id);

    // The summary is in: from here on this result is on the board, whatever happens to the table.
    // Remembered with the row it is on, which for a copy the collector already had is THAT row, and
    // with the name that row is on the board under: what was sent for a new row; for a copy, the
    // stored row's name as the collector says it (it renames only an anonymous row). An older
    // collector that does not say leaves the name unknown, so "Put my name on it" is offered whenever
    // the box holds a name, rather than never.
    const storedName =
      duplicate === 'exact'
        ? reply.renamed
          ? (payload.nickname ?? '')
          : typeof reply.nickname === 'string'
            ? reply.nickname
            : undefined
        : (payload.nickname ?? '');
    if ((!deadlineSend || saved?.light) && !provisional)
      rememberSent(sentKey, { ...(id ? { id } : {}), ...(storedName !== undefined ? { nickname: storedName } : {}) });
    // The final went: the best so far it carried `replaces` for is done with, replaced or not (a
    // refusal leaves that row up, and sending again cannot change that). Its checkpoint still names it,
    // so a carry-on of the run must not take it again (search/doneProvisional.ts).
    if (!provisional && payload.replaces) markProvisionalDone(payload.replaces);
    if (!provisional && payload.replaces && provisionalRows.value[kind]?.id === payload.replaces)
      setProvisional(kind, null);
    // The board has a new row of this account's: the next run's rechecks should see it, and so should the
    // next "already on the board" (`loadMineRows` reads again).
    recheckFetch = null;
    mineFor = '';

    // Said with every success message, because a run that went to the flagged board will not appear
    // on the main one, and without this it looks lost.
    const replacedNote = reply.replaced
      ? provisional
        ? ' It replaced the best so far you sent before.'
        : ' It replaced the best so far you sent during the run.'
      : reply.replaceRefused
        ? ` The best so far you sent earlier is still on the Leaderboard (${reply.replaceRefused}).`
        : '';
    // R8 (spec-syncclient-c): a typed starting TE ('typed-te') is said in its own words, in place of "sent"; any other
    // flag keeps the flagged Leaderboard note, naming only those.
    const typedTe = !!flagged?.includes('typed-te');
    const otherFlags = (flagged ?? []).filter(f => f !== 'typed-te');
    // A copy the collector caught is said as a plain note, not an error and not a thank-you for
    // something that stored nothing (see `duplicateMessage`).
    const exactNote = {
      firstAt: reply.firstAt,
      renamed: reply.renamed ? payload.nickname : undefined,
      sent: payload.nickname ?? '',
      stored: typeof reply.nickname === 'string' ? reply.nickname : undefined,
    };
    const typedLead = `${TYPED_TE_NOT_RANKED.charAt(0).toLowerCase()}${TYPED_TE_NOT_RANKED.slice(1)}`;
    const lead = duplicate ? duplicateMessage(duplicate, exactNote) : typedTe ? typedLead : 'sent';
    // The flagged note follows the lead as its own sentence: "sent. It went to ..." (it read "sent It went to ..." before).
    const flaggedSep = /[.!?]$/.test(lead) ? ' ' : '. ';
    const note =
      (otherFlags.length
        ? `${flaggedSep}It went to the flagged Leaderboard (${otherFlags.join(', ')}), shown anonymously; Insights shows it to you as yours in this browser.`
        : '') +
      // A copy already on the board keeps its own lead: the typed start is said after it.
      (typedTe && duplicate ? ` ${TYPED_TE_NOT_RANKED_SHORT}` : '') +
      replacedNote;
    const done = (message: string) => ({
      ok: true,
      message,
      ...(duplicate ? { duplicate } : {}),
      ...(id ? { id } : {}),
      // A provisional row's CSV so far follows from `sendBestSoFar`, never through `pendingTable`.
      ...(provisional && uploadToken ? { uploadToken } : {}),
      ...(provisional && typeof reply.deltaToken === 'string' ? { deltaToken: reply.deltaToken } : {}),
    });
    if (!csv) return done(lead + note);
    // An exact copy stores nothing; the collector hands back a CSV token only when the stored row is
    // this browser's and has no table yet, so a table-less first send gets its table now.
    if (duplicate === 'exact' && !uploadToken) return done(lead + note);
    if (!id) return done(`${lead} (no id came back, so the CSV was skipped)${note}`);
    // The collector only accepts a CSV carrying the token its /submit answer signed for this id.
    if (!uploadToken) return done(`${lead} (the planner's server does not take CSVs, so it was skipped)${note}`);
    // A table's outcome is written to follow "sent". A result from another search IS a send, so it
    // reads on from that lead; for a result already on the board it is what happened to THAT row's
    // missing table ("its missing CSV was added"), never "nothing new stored - sent, with the CSV".
    const withTable = (t: { message: string; landed?: 'new' | 'already' | null; size?: string }): string => {
      if (duplicate === 'result') return t.message.replace(/^sent/, lead);
      // A typed start: its own lead, then the table's outcome without a second "sent" (QA 7 Nov 2026, finding 12).
      if (duplicate !== 'exact') return typedTe ? `${lead} ${sentence(t.message.replace(/^sent,?\s*/, '')).replace(/\.$/, '')}` : t.message;
      if (t.landed) return duplicateMessage('exact', { ...exactNote, table: { landed: t.landed, size: t.size } });
      return `${lead}, but ${t.message.replace(/^sent,?\s*(but\s+)?/, '')}`;
    };
    try {
      let body: ArrayBuffer;
      if (typeof csv === 'string') body = await gzip(scrubIdentifiers(csv));
      else if ('gz' in csv) body = csv.gz;
      else {
        const gz = await gzipChunksCapped(csv, TABLE_LIMIT_BYTES, scrubIdentifiers);
        if (!gz.ok) return done(withTable({ message: tableTooLargeMessage(`over ${sizeLabel(gz.atLeast)}`) }) + note);
        body = gz.body;
      }
      pendingTable.value = {
        source: saved?.light ? 'light' : deadlineSend ? 'deadline' : 'fastest',
        url: `${sendUrl.replace(/\/submit\/?$/, '/csv')}?id=${encodeURIComponent(id)}`,
        token: uploadToken,
        body,
      };
      // A very large run's final send: its full CSV goes to the collector's private store too, with this
      // row's token (search/bigCsvUpload.ts). Not for a result sent from a file, nor a light send.
      if (!saved && !provisional && Number((payload as { chainsPriced?: number }).chainsPriced) > BIG_CSV_MIN_ROUTES)
        bigCsvRow = { kind: deadlineSend ? 'deadline' : 'fastest', id, token: uploadToken };
    } catch {
      return done(
        withTable({ message: 'sent, but the table could not be compressed in this browser, so it was skipped' }) + note
      );
    }
    const table = await postTable();
    // The page sends the full CSV in the background (the result is in already); the CLI awaits it itself.
    if (bigCsvRow && bigCsvAuto) void sendFullCsv();
    return {
      ok: table.ok,
      message: withTable(table) + note,
      ...(duplicate ? { duplicate } : {}),
      id,
      // A result sent from a file (the CLI's submit --from): the row's final token, for its full CSV upload.
      ...(saved && !saved.light ? { uploadToken } : {}),
    };
  }

  /**
   * The CSV so far of the run going now, a chunk at a time, its header marked "in progress, N of M"
   * (search/csv.ts `partial`); null with nothing priced. Fastest: every chain priced, as Download CSV
   * writes them. By a date: every route found so far, as its finished CSV would list them.
   */
  function progressCsvChunks(kind: 'fastest' | 'deadline', p: RunProgress): Iterable<string> | null {
    const partial = { done: p.done, total: p.total, unit: p.unit };
    if (kind === 'fastest') return allEntries().length ? exportCsvChunks({ partial }) : null;
    const routes = deadlineRunCsv?.routes() ?? [];
    if (!routes.length || !deadlineRun || !deadlineRunCsv) return null;
    // Every route priced so far gets its summary line, as in the final CSV.
    return deadlineCsvChunks(routes, deadlineCsvMeta(deadlineRun, deadlineRunCsv.ceiling, partial), {
      deadline: deadlineRun.deadline,
      priced: deadlineProgress.value?.priced ?? 0,
      all: deadlineRunCsv.all,
    });
  }

  /**
   * The CSV so far after a progress send's row: compressed a chunk at a time (search/progressSend.ts),
   * stopped at the collector's 64 MB, and posted (in parts past 8 MB) with the row's own token. Never throws: what happened
   * comes back as a `ProgressCsv` for the status line.
   */
  /** How a progress send in flight is told to give up its CSV so far. */
  interface ProgressStop {
    stopped: boolean;
    why: string;
    /** The run ended: its final send takes over. */
    superseded: boolean;
  }
  /** The running By a date run's CSV so far in deltas (search/csvDelta.ts); null when none runs. */
  let deadlineDelta: DeltaState | null = null;
  /** The progress send in flight's stop, so the run's end can supersede it (`supersedeProgressSend`). */
  let progressStop: ProgressStop | null = null;
  /** The run ended: a CSV so far still being built is dropped (the final send carries the whole CSV),
   *  so the final send, which waits for it (`bestSoFarSettled`), is not held up behind it. */
  function supersedeProgressSend(): void {
    if (progressStop && !progressStop.stopped) {
      progressStop.stopped = true;
      progressStop.superseded = true;
    }
  }

  async function sendCsvSoFar(
    kind: 'fastest' | 'deadline',
    p: RunProgress,
    id: string | undefined,
    token: string | undefined,
    /** Set to give up part-way: a timeout (`why` says so), or the run's end (`superseded`). */
    stop: ProgressStop = { stopped: false, why: '', superseded: false },
    /** The collector takes this run's CSV so far in deltas (search/csvDelta.ts). */
    deltaToken?: string
  ): Promise<ProgressCsv> {
    if (!useShareExtras().sendCsv.value) return { kind: 'off' };
    const chunks = progressCsvChunks(kind, p);
    if (!chunks) return { kind: 'none' };
    // A collector from before progress sends hands a provisional row no token.
    if (!id || !token || !sendUrl) return { kind: 'not-taken' };
    if (kind === 'deadline' && deltaToken && deadlineDelta && deadlineRunCsv?.all && deadlineRun)
      return sendCsvDeltas(p, id, token, deltaToken, stop);
    // In the black box's history only: a page that dies building it says so on the next visit,
    // without taking the run's own open beat away.
    blackBox.note(`progress send: building the CSV so far (${p.done} ${p.unit})`);
    let gz: Awaited<ReturnType<typeof gzipChunksCapped>>;
    try {
      gz = await gzipChunksCapped(chunks, PROGRESS_CSV_LIMIT_BYTES, scrubIdentifiers, () => stop.stopped);
    } catch (e) {
      if (e instanceof GzipStopped) return stop.superseded ? { kind: 'superseded' } : { kind: 'failed', why: stop.why };
      return { kind: 'failed', why: 'it could not be compressed in this browser' };
    }
    if (!gz.ok) return { kind: 'too-big', bytes: gz.atLeast };
    // Over 8 MB it goes in parts, each retried (search/progressSend.ts `uploadCsv`).
    let tries = 0;
    const up = await uploadCsv(
      `${sendUrl.replace(/\/submit\/?$/, '/csv')}?id=${encodeURIComponent(id)}`,
      token,
      gz.body,
      { onTry: () => tries++ }
    );
    const bytes = gz.body.byteLength;
    if (kind === 'deadline')
      noteTimelineSend({
        what: 'csv-so-far',
        ok: up.kind === 'stored' || up.kind === 'already',
        status: up.kind === 'failed' ? (up.status ?? null) : null,
        bytes,
        parts: up.kind === 'stored' ? up.parts : csvPartCount(bytes),
        tries,
        ...(up.kind === 'failed' ? { why: up.why } : {}),
      });
    if (up.kind === 'failed') blackBox.note(`progress send: CSV so far not stored: ${up.why}`);
    switch (up.kind) {
      case 'stored':
      // An earlier try landed and its answer was lost.
      // falls through
      case 'already':
        return { kind: 'sent', bytes };
      case 'too-big':
        return { kind: 'too-big', bytes };
      case 'no-parts':
        return { kind: 'failed', why: `the Leaderboard doesn't take a CSV over ${sizeLabel(CSV_PART_BYTES)} yet` };
      case 'refused':
        return { kind: 'failed', why: 'the Leaderboard answered 403' };
      default:
        return { kind: 'failed', why: up.why };
    }
  }

  /**
   * The CSV so far in deltas (search/csvDelta.ts): the summary lines of the routes priced since the
   * last delta that landed, then a small head for this row (header, top routes' legs, the summary
   * section's header) that seals the row's file at that many deltas. Never throws.
   */
  async function sendCsvDeltas(p: RunProgress, id: string, token: string, deltaToken: string, stop: ProgressStop): Promise<ProgressCsv> {
    const all = deadlineRunCsv!.all!;
    const run = deadlineRun!;
    const base = sendUrl!.replace(/\/submit\/?$/, '');
    const st = deadlineDelta!;
    const meta = deadlineCsvMeta(run, deadlineRunCsv!.ceiling, { done: p.done, total: p.total, unit: p.unit });
    blackBox.note(`progress send: CSV so far in deltas (${all.size - st.sent} new routes)`);
    let deltaBytes = 0;
    let deltaFailed = '';
    const stoppedOut = (): ProgressCsv => (stop.superseded ? { kind: 'superseded' } : { kind: 'failed', why: stop.why });
    try {
      // A carry-on still replaying below what was sent has nothing new: the head alone goes.
      const to = all.size;
      if (to > st.sent && (st.sent === 0 || all.hashAt(st.sent - 1) === st.hash)) {
        const seg = await deflateSegment(
          pricedDeltaChunks(all, st.sent, to, meta, run.deadline),
          CSV_PART_BYTES,
          scrubIdentifiers,
          () => stop.stopped
        );
        if (!seg.ok) deltaFailed = `the new part was over ${sizeLabel(CSV_PART_BYTES)}`;
        else {
          let tries = 0;
          const up = await uploadDelta(base, { run: st.run, seq: st.seq, token: deltaToken, seg, count: to - st.sent }, (...a) => {
            tries++;
            return fetch(...a);
          });
          noteTimelineSend({
            what: 'csv-so-far',
            ok: up.kind === 'stored',
            status: up.kind === 'failed' ? (up.status ?? null) : null,
            bytes: seg.body.byteLength,
            parts: 1,
            tries,
            ...(up.kind === 'failed' ? { why: up.why } : {}),
          });
          if (up.kind === 'failed') blackBox.note(`progress send: CSV part not stored: ${up.why}`);
          if (up.kind === 'stored' && deadlineDelta === st) {
            const sent = st.sent + up.count;
            deadlineDelta = { run: st.run, seq: st.seq + 1, sent, hash: sent ? all.hashAt(sent - 1) : 0 };
            deltaBytes = seg.body.byteLength;
            // Into the checkpoint at its next write, now rather than in up to 30 s.
            deadlineSavedAt = 0;
          } else if (up.kind === 'failed') deltaFailed = up.why;
        }
      }
      const now = deadlineDelta ?? st;
      const head = await deflateSegment(
        deadlineCsvChunks(
          deadlineRunCsv?.routes() ?? [],
          meta,
          {
            deadline: run.deadline,
            priced: deadlineProgress.value?.priced ?? 0,
            all,
            pricedInDeltas: true,
          },
          DELTA_HEAD_LEG_ROUTES
        ),
        CSV_PART_BYTES,
        scrubIdentifiers,
        () => stop.stopped
      );
      if (!head.ok) return { kind: 'too-big', bytes: CSV_PART_BYTES };
      let headTries = 0;
      const sealed = await uploadDeltaHead(base, { id, run: now.run, deltas: now.seq, token, deltaToken, seg: head }, (...a) => {
        headTries++;
        return fetch(...a);
      });
      noteTimelineSend({
        what: 'csv-head',
        ok: sealed.kind === 'stored',
        status: sealed.kind === 'failed' ? (sealed.status ?? null) : null,
        bytes: head.body.byteLength,
        parts: 1,
        tries: headTries,
        ...(sealed.kind === 'failed' ? { why: sealed.why } : {}),
      });
      if (sealed.kind === 'failed') {
        blackBox.note(`progress send: CSV head not stored: ${sealed.why}`);
        // A piece the board lost: the next send starts the run's deltas again from route 0.
        if (sealed.status === 422) deadlineDelta = freshDeltaState();
        return { kind: 'failed', why: sealed.why };
      }
      if (deltaFailed) return { kind: 'failed', why: `its newest part didn't (${deltaFailed})` };
      return { kind: 'sent', bytes: head.body.byteLength + deltaBytes };
    } catch (e) {
      if (stop.stopped) return stoppedOut();
      return { kind: 'failed', why: e instanceof Error ? e.message : String(e) };
    }
  }

  /**
   * Send best so far, which is now a PROGRESS SEND (10 Oct): the running search's best as a provisional
   * row its final send will replace, plus the run's data -- the CSV so far when "Send my CSV too" is
   * ticked, and the private diagnostics when "Also send diagnostics" is. The button and the automatic
   * option ("Send my progress every ...") both come here: a headline-only press would replace the last
   * progress send's row, and the collector deletes a replaced row's CSV with it, so the button sends
   * the data too rather than throw the saved work away. Needs the player's yes for this run
   * (`bestSoFar.consent`). No rechecks. A second send replaces the first row. Never throws.
   */
  async function sendBestSoFar(): Promise<{
    ok: boolean;
    text: string;
    tooSoon?: boolean;
    retryAfter?: number;
    dailyCap?: boolean;
    /** Refused for the leaderboard but stored (collector "quarantine"): the automatic option stops. */
    quarantined?: boolean;
  }> {
    const say = (
      ok: boolean,
      text: string,
      more: { tooSoon?: boolean; retryAfter?: number; dailyCap?: boolean; quarantined?: boolean } = {}
    ) => {
      // Too soon is a wait, not a failure: said in neither green nor red.
      bestSoFarStatus.value = { ok, text, ...(more.tooSoon ? { pending: true } : {}) };
      return { ok, text, ...more };
    };
    const run = bestSoFar.value;
    const p = runProgress.value;
    if (bestSoFarSending.value) return { ok: false, text: 'Already sending.' };
    if (!run) return say(false, 'This run cannot send its best so far.');
    if (!run.consent) return say(false, 'Not sent: tick the box under Run to agree first.');
    if (!p?.best || (p.kind === 'by-date') !== (run.kind === 'deadline'))
      return say(false, 'Nothing found yet to send.');
    // One every 30 minutes (BEST_SO_FAR_GAP_MS): each send costs the collector several KV writes.
    bestSoFarNow.value = Date.now();
    if (bestSoFarWait.value > 0)
      return say(false, `You can send again in ${bestSoFarWait.value} min.`, {
        tooSoon: true,
        retryAfter: bestSoFarWait.value * 60,
      });
    const kind = run.kind;
    bestSoFarSending.value = true;
    const go = (async () => {
      const base =
        kind === 'deadline'
          ? deadlineBestSoFarSubmission(run.consent!.nickname)
          : buildRunSubmission(run.consent!.nickname);
      if (!base) return say(false, 'Nothing found yet to send.');
      let payload = asProvisional(base, provisionalProgress(p.done, p.total), provisionalRows.value[kind]?.id);
      // The CSV so far in deltas (search/csvDelta.ts): checked against the routes priced so far first
      // (a carry-on that priced in another order, or the board's cap, starts a fresh run key).
      if (kind === 'deadline' && deadlineDelta && deadlineRunCsv?.all && useShareExtras().sendCsv.value) {
        deadlineDelta = checkDeltaState(deadlineDelta, deadlineRunCsv.all).state;
        payload = { ...payload, csvRun: deadlineDelta.run };
      }
      // "Also send diagnostics": a private field of the body, kept by the collector as `extra:<id>`.
      if (useShareExtras().sendDiagnostics.value) {
        try {
          const parsed = JSON.parse(diagnosticsLine());
          if (parsed && typeof parsed === 'object') payload = withTimeline({ ...payload, diagnostics: parsed });
        } catch {
          // sent without them
        }
      }
      const res = await sendSubmission(payload);
      if (!res.ok)
        return say(
          false,
          res.tooSoon && !res.dailyCap ? res.message : `Not sent: ${res.message}`,
          res.tooSoon ? { tooSoon: true, retryAfter: res.retryAfter, dailyCap: res.dailyCap } : {}
        );
      // Refused for the leaderboard but stored: no row for the final to replace, so nothing is remembered.
      if (res.id && !res.quarantined) {
        // Remembered before the CSV is built: building it is the heaviest moment of the send, and a
        // page that dies there must still carry on replacing THIS row (into the run's checkpoint at its
        // next write, which is now rather than in a minute or two).
        setProvisional(kind, { id: res.id, nickname: payload.nickname ?? '', at: Date.now() });
        // The clock too, so the wait reads 30 min rather than 31 until the ticker's next beat.
        bestSoFarNow.value = Date.now();
        if (kind === 'fastest') lastCheckpointAt = 0;
        else deadlineSavedAt = 0;
      }
      // The data, after the row: the row is what must land, and the CSV follows it. Given at most
      // PROGRESS_CSV_TIMEOUT_MS, and given up at once if the run ends meanwhile (its final send then
      // carries the whole CSV): a send that sat on "Sending..." until the run was over helped nobody.
      const stop: ProgressStop = { stopped: false, why: '', superseded: false };
      progressStop = stop;
      const timer = setTimeout(() => {
        stop.stopped = true;
        stop.why = `building it took over ${Math.round(PROGRESS_CSV_TIMEOUT_MS / 60_000)} minutes`;
      }, PROGRESS_CSV_TIMEOUT_MS);
      let csv: ProgressCsv;
      try {
        csv = await sendCsvSoFar(kind, p, res.id, res.uploadToken, stop, res.deltaToken);
      } finally {
        clearTimeout(timer);
        if (progressStop === stop) progressStop = null;
      }
      // What the row on the board now carries, for the automatic option's "anything new since". A CSV
      // that did not upload leaves the key unset, so the next due time sends again even if nothing new
      // was priced: the point is the saved work.
      bestSoFarAuto.value = {
        ...bestSoFarAuto.value,
        lastKey: csvSettled(csv) ? progressKey(p) : null,
        lastBest: p.best ? bestLabel(kind, p.best.te, finishDay(p.best.at)) : null,
        lastDetail: progressDetail(p.done, p.unit, csv),
      };
      if (res.quarantined) {
        const evidence = csv.kind === 'sent' ? ` Its CSV so far (${sizeLabel(csv.bytes)}) was stored with it.` : '';
        return say(false, `${res.message}${evidence}`, { quarantined: true });
      }
      const typedNote = typedTeNoted(res.message) ? ` ${TYPED_TE_NOT_RANKED_SHORT}` : '';
      const flaggedNote = (/flagged (board|Leaderboard)/i.test(res.message) ? ' It went to the flagged Leaderboard.' : '') + typedNote;
      const as = payload.nickname ? ` as ${payload.nickname}` : ' anonymously';
      const carried = [
        csv.kind === 'sent' ? `the CSV so far (${sizeLabel(csv.bytes)})` : '',
        payload.diagnostics ? 'your diagnostics' : '',
      ].filter(Boolean);
      const withText = carried.length ? `, with ${carried.join(' and ')}` : '';
      return say(true, `Sent${as}${withText}. It will be replaced when the run finishes.${csvNote(csv)}${flaggedNote}`);
    })();
    bestSoFarInFlight = go;
    try {
      return await go;
    } catch (e) {
      // Never throws (the buttons do not wait on it): whatever went wrong is said where they are.
      return say(false, `Not sent: ${plainError(e)}`);
    } finally {
      bestSoFarSending.value = false;
      if (bestSoFarInFlight === go) bestSoFarInFlight = null;
    }
  }

  // ------------------------------------------------------------------ results not yet sent
  //
  // search/pendingSends.ts has the why. A finished run's send material is kept (`keepFinishedResult`)
  // before anything sends it; `sendSubmission` uses its CSV, records the player's yes on it as a send
  // begins, and drops it once the send lands.

  /** This account's kept results, newest first (at most MAX_PENDING_SENDS). */
  const pendingSends = ref<PendingSend[]>([]);
  /** The kept result being built for the run that just ended: a send waits for it, then uses it. */
  let pendingBuild: Promise<void> = Promise.resolve();
  /** Kept results queued or being built (`keepFinishedResult`): a next run waits for none (`settleBackground`). */
  let keepsPending = 0;
  /**
   * The same, for the page: true from the moment a finished run's result is being kept until it is. The egg-beta reload
   * waits for it (App.vue `eggBetaBusy`; code review 22 Nov 2026, rel-ui-1): it fired between a Fastest run's end and
   * its own send, losing both. Not in `resultSending`, which the build-up tracker reads as a search running.
   */
  const keepingResult = ref(false);

  /**
   * Whose kept results `pendingSends` lists (code review 22 Nov 2026, rel-chainsearch-2-4): a run's kept result replaces
   * the list only for that account, so a run for A that ends while B is on screen leaves B's list as it is. Send it now,
   * Dismiss and the recorded yes work in this account's partition, the list's own.
   */
  let pendingOwner = '';

  async function refreshPendingSends(hash = partitionHash): Promise<void> {
    if (!hash) return;
    try {
      const list = await listPendingSends(hash);
      // The account on screen (or the only one named yet). partitionHash is left as it is.
      if (!partitionHash || hash === partitionHash) {
        pendingSends.value = list;
        pendingOwner = hash;
      }
    } catch (e) {
      console.warn('chain search: could not read the results waiting to be sent', e);
    }
  }

  /** The kept result for what is on screen: By a date's result, or the Fastest result (`resultKey`). */
  function pendingKeyFor(kind: PendingKind): string | null {
    if (kind === 'deadline') return deadlineResult.value ? `deadline:${deadlineResult.value.at}` : null;
    return safeResultKey();
  }

  /**
   * Keep the run that just finished (or was stopped with an answer) for sending: payload, CSV, save.
   * Built after the workers are gone and before any send, the CSV streamed into gzip; over the
   * board's 64 MB a By a date file tries again with legs for fewer routes. Never throws.
   */
  function keepFinishedResult(kind: PendingKind, runHash: string): Promise<void> {
    const go = async () => {
      // The run's own account (code review 22 Nov 2026, rel-chainsearch-2-1), not the one on screen now.
      const hash = runHash;
      if (!hash || !sendUrl) return;
      blackBox.note(`keeping the ${kind === 'deadline' ? 'By a date' : 'Fastest'} result until it is sent`);
      let payload: Submission | null = null;
      let label = '';
      let key: string | null = null;
      let inputsKey: string | undefined;
      let gz: ArrayBuffer | undefined;
      let consent: PendingConsent | null = null;
      let rechecksNamed: Recheck[] | undefined;
      const extras = useShareExtras();
      if (kind === 'deadline') {
        const r = deadlineResult.value;
        const route = r?.routes[0];
        if (!r || !route) return;
        key = `deadline:${r.at}`;
        payload = buildDeadlineSubmission(route, '', r);
        label = `${route.chain[route.chain.length - 1]} TE by ${finishDay(r.deadline)}`;
        inputsKey = r.inputsKey;
        const intent = deadlineSubmitIntent();
        if (intent)
          consent = { nickname: intent.nickname, sendCsv: intent.sendCsv, sendDiagnostics: intent.sendDiagnostics };
        gz = (await deadlineUploadGz()) ?? undefined;
      } else {
        if (!(bestDays.value > 0)) return;
        key = safeResultKey();
        payload = buildRunSubmission('');
        // The named set too, for a send of it under a name later (Send it now's "Credit me as"), as
        // `sendSubmission` adds them to a named send of the result on screen.
        const named = rechecksFor(key, true);
        if (named?.length) rechecksNamed = named;
        label = `${finalTE.value} TE in ${bestDays.value.toFixed(2)} days`;
        inputsKey = runInputsKey || undefined;
        const c = bestSoFar.value?.kind === 'fastest' ? bestSoFar.value.consent : null;
        if (submitsWhenDone.value || c)
          consent = {
            nickname: c?.nickname ?? '',
            sendCsv: extras.sendCsv.value,
            sendDiagnostics: extras.sendDiagnostics.value,
          };
        const table = await fastestUploadCsv().catch(() => null);
        if (table && 'gz' in table) gz = table.gz;
        else if (table) {
          const out = await gzipChunksCapped(table, TABLE_LIMIT_BYTES, scrubIdentifiers).catch(() => null);
          if (out?.ok) gz = out.body;
        }
      }
      if (!payload || !key) return;
      // The yes read again after the CSV awaits (code review 22 Nov 2026, rel-chainsearch-1-7): a withdrawal while the
      // table gzipped found nothing kept yet to clear, and the old yes was then stored with the result. What
      // withdrawShareConsent clears is read, not consentDeclined, an account-wide no that would drop this run's own yes.
      if (kind === 'deadline') {
        if (!deadlineSubmitIntent()) consent = null;
      } else if (!submitsWhenDone.value && !(bestSoFar.value?.kind === 'fastest' && bestSoFar.value.consent)) consent = null;
      // The run's own diagnostics, as they are now, for a send after a reload (bounded in size).
      const diagnostics = diagnosticsToKeep(diagnosticsLine({ kind: kind === 'deadline' ? 'by-date' : undefined }));
      const held = provisionalRows.value[kind];
      const p: PendingSend = {
        id: newPendingId(),
        kind,
        key,
        label,
        createdAt: Date.now(),
        payload: JSON.parse(JSON.stringify(held ? { ...payload, replaces: held.id } : payload)) as Submission,
        ...(gz ? { csvGz: gz } : {}),
        consent,
        ...(inputsKey ? { inputsKey } : {}),
        ...(rechecksNamed ? { rechecksNamed: JSON.parse(JSON.stringify(rechecksNamed)) as Recheck[] } : {}),
        ...(diagnostics ? { diagnostics } : {}),
      };
      const list = await keepPendingSend(hash, p);
      // Shown only when the list is this run's account's (`pendingOwner`), or no list was read yet and it is on screen.
      if (hash === pendingOwner || (!pendingOwner && hash === partitionHash)) {
        pendingSends.value = list;
        pendingOwner = hash;
      }
    };
    keepsPending++;
    keepingResult.value = true;
    pendingBuild = pendingBuild
      .then(go)
      .catch(e => console.warn('chain search: could not keep the result', e))
      .finally(() => {
        keepsPending--;
        keepingResult.value = keepsPending > 0;
      });
    return pendingBuild;
  }

  /** The kept result a send of `payload` is sending, if any (`sendSubmission`). */
  function pendingFor(payload: Submission, sentKey: string | null): PendingSend | null {
    const key = payload.deadline !== undefined ? pendingKeyFor('deadline') : sentKey;
    return key ? (pendingSends.value.find(p => p.key === key) ?? null) : null;
  }

  /**
   * Forget the kept results of By a date runs an automatic widening went past (search/autoWiden.ts):
   * the rounds before the last one would otherwise each wait as "This result wasn't sent". Waits for
   * the result being kept now first.
   */
  async function dropDeadlineSends(ats: readonly number[]): Promise<void> {
    await pendingBuild;
    const keys = new Set(ats.map(at => `deadline:${at}`));
    for (const p of pendingSends.value.filter(x => keys.has(x.key))) await dropPending(p.id);
  }

  /** Forget a kept result: sent, or dismissed by the player. */
  async function dropPending(id: string): Promise<void> {
    pendingSends.value = pendingSends.value.filter(p => p.id !== id);
    try {
      const hash = pendingOwner || (await accountPartition());
      if (hash) await dropPendingSend(hash, id);
    } catch (e) {
      console.warn('chain search: could not forget the kept result', e);
    }
  }

  /** The player's yes on a kept result, as a send of it begins: Send it now then needs no second yes. */
  async function notePendingConsent(p: PendingSend, consent: PendingConsent): Promise<void> {
    const next = { ...p, consent };
    pendingSends.value = pendingSends.value.map(x => (x.id === p.id ? next : x));
    try {
      const hash = pendingOwner || (await accountPartition());
      if (hash) await keepPendingSend(hash, next);
    } catch {
      // the list in memory has it; a reload asks again
    }
  }

  /**
   * "Send it now" for a kept result: its own payload and CSV, under `consent` (its recorded yes, or
   * the one given in the list). Works after a reload, on any save: nothing is read from the page.
   */
  async function sendPending(
    id: string,
    consent?: PendingConsent
  ): Promise<{ ok: boolean; message: string; duplicate?: 'exact' | 'result'; quarantined?: boolean }> {
    const p = pendingSends.value.find(x => x.id === id);
    const yes = consent ?? p?.consent ?? null;
    if (!p) return { ok: false, message: 'There is nothing waiting to be sent.' };
    if (!yes) return { ok: false, message: 'Tick the box to agree to share it first.' };
    beginResultSend();
    try {
      const hash = pendingOwner || (await accountPartition());
      let payload = pendingPayload(p, cleanName(yes.nickname));
      if (yes.sendDiagnostics) {
        // The snapshot kept with the result; a result kept before snapshots existed gets the page's own.
        const kept =
          keptDiagnostics(p) ??
          diagnosticsToKeep(
            diagnosticsLine({
              from: 'kept',
              kind: p.kind === 'deadline' ? 'by-date' : p.payload.space ? 'full' : 'smart',
            })
          );
        if (kept) payload = withTimeline({ ...payload, diagnostics: { ...kept, sentFrom: 'kept' } });
      }
      await notePendingConsent(p, yes);
      blackBoxMark('submit', 'sending a kept result');
      const res = await sendSubmission(payload, yes.sendCsv && p.csvGz ? { gz: p.csvGz } : undefined, {
        partition: hash,
        resultKey: p.kind === 'fastest' ? p.key : null,
      });
      if (res.ok) await dropPending(p.id);
      else pendingSends.value = pendingSends.value.map(x => (x.id === p.id ? { ...x, lastError: res.message } : x));
      return res;
    } finally {
      blackBoxEnd('submit');
      endResultSend();
    }
  }

  /**
   * Send By a date's answer to the board (Share this result's button, and Find and submit at the end).
   * The workers are gone by now and the instant answer is kept asleep (`beginResultSend`); the CSV is
   * the kept one when the run kept it, else streamed into gzip. Never throws.
   */
  /**
   * This Fastest result with its re-checks, for a send later from a file (the command line's --out
   * submission.json, sent by `fastsearch submit --from`), as `sendSubmission` adds them to this run's send now.
   */
  async function withRechecks(payload: Submission): Promise<Submission> {
    if (payload.rechecks?.length || payload.provisional) return payload;
    const named = isNamed(payload.nickname);
    const rechecks =
      rechecksFor(safeResultKey(), named) ?? (await computeRechecks(RECHECK_BUDGET_MS))[named ? 'named' : 'anonymous'];
    return rechecks.length ? { ...payload, rechecks } : payload;
  }

  async function sendDeadlineAnswer(o: {
    route: DeadlineRoute;
    nickname: string;
    sendCsv: boolean;
    diagnostics: boolean;
  }): Promise<{ ok: boolean; message: string; duplicate?: 'exact' | 'result'; quarantined?: boolean }> {
    const r = deadlineResult.value;
    if (!r) return { ok: false, message: 'Nothing to send yet.' };
    beginResultSend();
    try {
      blackBoxMark('submit', 'building the result');
      let payload = buildDeadlineSubmission(o.route, o.nickname, r);
      if (!payload) return { ok: false, message: 'Nothing to send yet.' };
      if (o.diagnostics) {
        try {
          const from = r.carriedOn ? 'carry-on' : deadlineAll.length ? 'live' : 'saved';
          const parsed = JSON.parse(diagnosticsLine({ from, kind: 'by-date' }));
          if (parsed && typeof parsed === 'object') payload = withTimeline({ ...payload, diagnostics: parsed });
        } catch {
          // sent without them
        }
      }
      blackBoxMark('submit', o.sendCsv ? 'sending (the CSV is built as it goes)' : 'sending');
      return await sendSubmission(payload, o.sendCsv ? deadlineCsvChunksNow() : undefined);
    } catch (e) {
      return { ok: false, message: plainError(e) };
    } finally {
      blackBoxEnd('submit');
      endResultSend();
    }
  }

  /**
   * Send Light's result (LightShare.vue's Send): its own row, beside whatever search is on screen, never
   * replacing it. A second send of the same result is refused here (`lightSent`). Never throws.
   */
  async function sendLightResult(o: {
    result: LightResult;
    nickname: string;
    note?: string;
    sendCsv: boolean;
    diagnostics: boolean;
  }): Promise<{ ok: boolean; message: string; duplicate?: 'exact' | 'result'; quarantined?: boolean }> {
    try {
      if (lightSent(o.result))
        return { ok: true, duplicate: 'exact', message: 'Already on the Leaderboard: this result was sent from this browser.' };
      let payload = buildLightSubmission(o.result, o.nickname, o.note);
      if (!payload) return { ok: false, message: 'Nothing to send yet.' };
      const problems = validateSubmission(payload);
      if (problems.length) return { ok: false, message: `this result can't go on the Leaderboard (${problems.join('; ')}).` };
      if (o.diagnostics) {
        try {
          const parsed = JSON.parse(
            diagnosticsLine({
              from: 'live',
              light: {
                goal: o.result.goal.kind,
                routes: o.result.routes.length,
                atOnce: o.result.routes.filter(p => p.atOnce).length,
              },
            })
          );
          if (parsed && typeof parsed === 'object') payload = { ...payload, diagnostics: parsed };
        } catch {
          // sent without them
        }
      }
      const partition = await accountPartition();
      return await sendSubmission(payload, o.sendCsv ? lightCsvChunks(o.result, o.note) : undefined, {
        partition,
        resultKey: lightKeyOf(o.result),
        light: true,
      });
    } catch (e) {
      return { ok: false, message: plainError(e) };
    }
  }

  /** A finish moment (unix seconds) as the day the player reads, in the plan's zone: "Feb 24, 2029". */
  function finishDay(at: number): string {
    if (!at || !Number.isFinite(at)) return '';
    return showDay(formatInZone(at, planTimezone()).slice(0, 10));
  }

  /** A claim this soon after its send that finds no row is the board catching up, not a lost run. */
  const CLAIM_CATCH_UP_MS = 5 * 60_000;

  /**
   * "Put my name on it": name a result this browser already sent, typically sent anonymously (the
   * Submit panel starts on "anonymous") and wanted in the race after all. POST /claim with the
   * account's owner code; the collector renames the row only when it was stored with that same code,
   * so nobody can put their name on another player's run. Resolves to a message; never throws.
   */
  async function claimName(id: string, nickname: string): Promise<{ ok: boolean; message: string }> {
    if (!sendUrl) return { ok: false, message: "the planner's server is not configured" };
    const name = cleanName(nickname);
    if (!name) return { ok: false, message: 'type the name to put on it first.' };
    const partition = await accountPartition();
    const token = partition ? existingOwnerToken(partition) : null;
    if (!token) {
      return {
        ok: false,
        message:
          "this browser has no code for the account, so it cannot show the planner's server the run is yours (it was sent from another browser, or site data was cleared).",
      };
    }
    let res: Response;
    try {
      res = await fetch(sendUrl.replace(/\/submit\/?$/, '/claim'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-owner-token': token },
        body: JSON.stringify({ id, nickname: name }),
      });
    } catch {
      return {
        ok: false,
        message:
          "could not reach the planner's server (check your connection). Nothing changed. Try again once you are back online.",
      };
    }
    if (res.ok) {
      // Every result this browser remembers on that row now carries the name.
      const next = new Map(sentRecords.value);
      for (const [key, rec] of next) {
        if (rec.id !== id) continue;
        const full = { ...rec, nickname: name };
        next.set(key, full);
        try {
          localStorage.setItem(SENT_PREFIX + key, JSON.stringify(full));
        } catch {
          /* remembered for this visit only */
        }
      }
      sentRecords.value = next;
      // The collector puts the name on its board before it answers, and the Leaderboard never reads a
      // copy the browser kept, so a refresh shows it.
      return { ok: true, message: `your name is on it now: ${name}. Refresh the Leaderboard to see it there.` };
    }
    const detail = (await res.json().catch(() => ({}))) as { problems?: string[]; retryAfter?: number; error?: string };
    if (res.status === 403) {
      return {
        ok: false,
        message:
          "the Leaderboard would not rename it: it was not stored with this browser's code for the account (sent from another browser, or before codes existed).",
      };
    }
    if (res.status === 404) {
      // Moments after the send, "not found" means the board has not caught up with it, not that the
      // run is lost; saying the latter sent people to send it again, which only adds a copy.
      const sentAt = [...sentRecords.value.values()].find(r => r.id === id)?.at;
      const age = sentAt ? Date.now() - Date.parse(sentAt) : NaN;
      if (age >= 0 && age < CLAIM_CATCH_UP_MS) {
        return {
          ok: false,
          message: 'the Leaderboard has not caught up with that send yet. Nothing is lost. Try again in a minute.',
        };
      }
      return { ok: false, message: "the Leaderboard does not have that run (or the planner's server cannot rename runs yet)." };
    }
    if (res.status === 429)
      return { ok: false, message: tooManySubmissionsMessage(detail.retryAfter).replace('press Submit', 'press it') };
    const why = detail.problems?.length ? `: ${detail.problems.join('; ')}` : detail.error ? `: ${detail.error}` : '';
    return { ok: false, message: `the planner's server said ${res.status}${why}` };
  }

  /**
   * A table the summary landed without: kept, with its one-time token, so "Retry the table" can send
   * just the table. Pressing Submit again instead would add a second row to the leaderboard to get
   * one CSV in. Cleared once the table is stored, or once retrying cannot help.
   *
   * `source` is the screen whose send left it: Fastest and By a date share this one slot, and each
   * screen offers (and runs) a retry only for its own table, never the other's.
   */
  const pendingTable = ref<{ source: 'fastest' | 'deadline' | 'light'; url: string; token: string; body: ArrayBuffer } | null>(
    null
  );

  /** Send `pendingTable`, and word the outcome as what to do next rather than a status code. */
  /**
   * `landed`: whether a table is now stored for the row -- `new` when this upload stored it,
   * `already` when one was there before, null when it did not land -- and `size` in the words the
   * messages use. `sendSubmission` words an already-stored result's table from these rather than
   * from the message, which is written for a fresh send.
   */
  async function postTable(): Promise<{
    ok: boolean;
    message: string;
    landed?: 'new' | 'already' | null;
    size?: string;
  }> {
    const table = pendingTable.value;
    if (!table) return { ok: false, message: 'there is no table waiting to be sent' };
    // KB under a tenth of a megabyte: a small sweep's table read "0.0 MB", which looks like nothing was sent.
    const kb = table.body.byteLength / 1024;
    const mb = kb < 100 ? `${Math.max(1, Math.round(kb))} KB` : `${(kb / 1024).toFixed(1)} MB`;
    // Past the collector's cap the upload can only be refused (413), and "Retry the table" would
    // send the same bytes again forever. Say so, without spending the upload. The largest table
    // so far (41,581 chains, 8 ascensions) is 3.3 MB compressed; over 8 MB a table goes in parts
    // (search/progressSend.ts `uploadCsv`), so this cap is 64 MB.
    if (table.body.byteLength > TABLE_LIMIT_BYTES) {
      if (pendingTable.value === table) pendingTable.value = null;
      return { ok: true, message: tableTooLargeMessage(mb) };
    }
    let tries = 0;
    const up = await uploadCsv(table.url, table.token, table.body, { onTry: () => tries++ });
    if (table.source === 'deadline')
      noteTimelineSend({
        what: tableRetry ? 'retry' : 'csv',
        ok: up.kind === 'stored' || up.kind === 'already',
        status: up.kind === 'failed' ? (up.status ?? null) : null,
        bytes: table.body.byteLength,
        parts: up.kind === 'stored' ? up.parts : csvPartCount(table.body.byteLength),
        tries,
        ...(up.kind === 'failed' ? { why: up.why } : {}),
      });
    if (up.kind === 'failed') blackBox.note(`final send: CSV not stored: ${up.why}`);
    if (up.kind === 'failed' && up.status === undefined) {
      // Blocked, offline or dropped mid-upload (search/uploadWhy.ts): the token is still good and no
      // table is stored yet.
      return {
        ok: true,
        message: `sent, but the table did not upload (${up.why}). The summary is in. Press Retry the table to send just the table.`,
      };
    }
    // Each clear below is of THIS table only (code review 22 Nov 2026, rel-chainsearch-2-7): a newer send may have
    // put its own in the slot while this one uploaded.
    if (up.kind === 'stored') {
      if (pendingTable.value === table) pendingTable.value = null;
      const parts = up.parts > 1 ? `, in ${up.parts} parts` : '';
      return { ok: true, message: `sent, with the full CSV (${mb} compressed${parts})`, landed: 'new', size: mb };
    }
    if (up.kind === 'too-big') {
      if (pendingTable.value === table) pendingTable.value = null;
      return { ok: true, message: tableTooLargeMessage(mb) };
    }
    if (up.kind === 'no-parts') {
      // A collector from before parts: nothing was stored, and the token stays good for when it is updated.
      return {
        ok: true,
        message: `sent, but the Leaderboard doesn't take a table over ${sizeLabel(CSV_PART_BYTES)} yet (${mb} compressed). The summary is in. Keep the table with Download CSV; Retry the table works once the Leaderboard is updated.`,
      };
    }
    if (up.kind === 'already') {
      // Stored already -- most likely an earlier attempt that landed but whose answer was lost.
      if (pendingTable.value === table) pendingTable.value = null;
      return { ok: true, message: 'sent, and the table was already stored', landed: 'already', size: mb };
    }
    if (up.kind === 'refused') {
      // The token does not match. In practice a tab running a build from before the collector
      // changed its upload rules; retrying from this tab cannot help, a reload can.
      if (pendingTable.value === table) pendingTable.value = null;
      return {
        ok: true,
        message:
          'sent, but the table was refused. Save your results first (Save this run, Save the file instead, or Download CSV) so nothing is lost, then reload the page (it may be an old version) and submit again.',
      };
    }
    // Anything else (a 5xx, a restart mid-deploy) is worth another go with the same token.
    return {
      ok: true,
      message: `sent, but the table did not upload (${up.kind === 'failed' ? up.why : 'unknown'}). The summary is in. Press Retry the table to send just the table.`,
    };
  }

  /** Set while "Retry the table" is the one uploading, for the run timeline's send log. */
  let tableRetry = false;
  /** Parts a gzipped CSV of `bytes` goes in (search/progressSend.ts `csvParts`). */
  const csvPartCount = (bytes: number) => Math.max(1, Math.ceil(bytes / CSV_PART_BYTES));
  /** The "Retry the table" button; `source` is the screen pressing it. */
  async function retryTable(source?: 'fastest' | 'deadline' | 'light'): Promise<{ ok: boolean; message: string }> {
    if (source && pendingTable.value && pendingTable.value.source !== source) {
      return { ok: false, message: 'there is no table waiting to be sent' };
    }
    tableRetry = true;
    try {
      const { ok, message } = await postTable();
      return { ok, message };
    } finally {
      tableRetry = false;
    }
  }

  /**
   * Compress the CSV in the browser rather than on the collector.
   *
   * Measured on real output: 11,000 chains is 15.3 MB of text and 0.66 MB gzipped, about 23x,
   * because a chain table is overwhelmingly repeated numbers and timestamps. That is the
   * difference between a submission that needs R2 (and a payment method on the Cloudflare
   * account) and one that fits KV's 25 MB per-value limit with room to spare.
   *
   * It has to happen HERE and not in the Worker: the free Workers plan allows roughly 10ms of CPU
   * per request, and compressing fifteen megabytes would spend that many times over. Doing it
   * client-side also means the upload itself is 23x smaller, which matters more on a home
   * connection than the CPU does.
   *
   * `scrubIdentifiers` runs BEFORE compression, because it cannot run after: the Worker's own
   * `EI\d{16}` sweep is a regex over text, and an opaque gzip stream is not text. The CSV never
   * carried a player id in the first place -- `buildChainsCsv` has no playerId in its metadata --
   * so this is the same belt-and-braces it always was, just enforced one step earlier.
   */
  async function gzip(text: string): Promise<ArrayBuffer> {
    const stream = new CompressionStream('gzip');
    const writer = stream.writable.getWriter();
    void writer.write(new TextEncoder().encode(text));
    void writer.close();
    return await new Response(stream.readable).arrayBuffer();
  }

  /**
   * "Also send diagnostics": the black box summary as one line (search/blackBox.ts), for a CSV that is
   * being SENT. Only called when the player ticked the box; the collector keeps no field for it, so it
   * rides in the CSV's header comments (search/csv.ts `diagnostics`).
   */
  function diagnosticsLine(
    o: {
      /** Where the send came from: a run that just finished here, its carry-on, a saved result opened
       *  later, or a kept result (search/pendingSends.ts) sent with Send it now. */
      from?: 'live' | 'carry-on' | 'saved' | 'kept';
      /** The run being sent; default: the one going, else the last to end. */
      kind?: 'smart' | 'full' | 'by-date';
      /** A Light send (search/lightResult.ts): no search ran, so its own facts instead of a run's. */
      light?: { goal: 'fastest' | 'date'; routes: number; atOnce: number };
    } = {}
  ): string {
    try {
      const b = detectBrowser();
      const kind = o.light
        ? 'light'
        : (o.kind ??
          (deadlineRunning.value ? 'by-date' : isRunning.value ? (searchSpace.value ? 'full' : 'smart') : lastRunKind));
      const run = o.light
        ? { facts: { goal: o.light.goal, routesPriced: o.light.routes, atOncePriced: o.light.atOnce }, startedAt: 0, carryOns: 0 }
        : kind === 'by-date'
          ? deadlineRunFacts()
          : fastestRunFacts(kind as 'smart' | 'full');
      const from = o.from ?? (run.carryOns ? 'carry-on' : 'live');
      return JSON.stringify(
        blackBox.diagnosticsSummary({
          browser: `${b.browser} on ${b.os}`,
          cores: machineThreads,
          workers: workerBudget.value,
          carryOns: carryOnCount,
          crashed: lastCrash.value?.last ?? null,
          // A crash seen at this page's load (even if dismissed since), a run here that failed, or a
          // run carried on after one: the summary used to say false for all of these.
          lastVisitCrashed: !!crashAtLoad || lastRunFailed || Number(run.carryOns) > 0,
          run: {
            build: appBuildId() || 'unknown',
            ...(BUILT_AT && BUILT_AT !== appBuildId() ? { builtAt: BUILT_AT } : {}),
            kind,
            from,
            ...run.facts,
          },
          ...(run.startedAt ? { runStartedAt: run.startedAt } : {}),
        })
      );
    } catch {
      return '';
    }
  }

  /** The kind of the last run to start here, for a send after it ended. */
  let lastRunKind: 'smart' | 'full' | 'by-date' = 'smart';
  /** The last run here ended failed (search/stepAway.ts `failed`). */
  let lastRunFailed = false;
  /** The black box's unfinished beat as this page found it: kept, though the notice may be dismissed. */
  const crashAtLoad = typeof window !== 'undefined' ? blackBox.readUnfinished() : null;

  /** By a date's run facts for the diagnostics: numbers only. */
  function deadlineRunFacts(): {
    facts: Record<string, string | number | boolean | null>;
    startedAt: number;
    carryOns: number;
  } {
    const r = deadlineResult.value;
    const p = deadlineProgress.value;
    const running = deadlineRunning.value;
    const minutes = running
      ? deadlineRunPrior / 60 + (Date.now() - deadlineStartedAt.value) / 60000
      : (r?.elapsedSeconds ?? 0) / 60;
    const priced = running ? (p?.priced ?? 0) : (r?.priced ?? p?.priced ?? 0);
    const memo = lastBeatMemoPerWorker();
    return {
      facts: {
        runMinutes: Math.round(minutes),
        pricedThisSession: Math.max(0, priced - deadlineReplayed.value),
        replayed: deadlineReplayed.value,
        runCarryOns: deadlineRunCarryOns,
        ...(memo !== null ? { memoPerWorker: memo } : {}),
        checkpointRoutes: deadlineCheckpointSize.routes,
        checkpointKB: Math.round(deadlineCheckpointSize.bytes / 1024),
        ...(deadlineKept ? { setsKept: deadlineKept } : {}),
        ...deadlineWorkerHours(priced),
      },
      startedAt: deadlineRunStartedAt,
      carryOns: deadlineRunCarryOns,
    };
  }

  /** The run's worker-hours from its timeline (whole run, carry-ons included), and its routes per
   *  worker-hour: what a run's speed is when the count changed mid-run (Q1, 18 Oct 2026). */
  function deadlineWorkerHours(priced: number): Record<string, number> {
    const t = runTimeline.readTimeline();
    const w = t && t.runId === deadlineRunStartedAt ? runTimeline.workerHoursOf(t) : null;
    if (!w) return {};
    return {
      workerHours: w.workerHours,
      averageWorkers: w.averageWorkers,
      ...(w.workerHours > 0 && priced > 0 ? { routesPerWorkerHour: Math.round(priced / w.workerHours) } : {}),
    };
  }

  /** Smart search's or the Full sweep's run facts for the diagnostics. */
  function fastestRunFacts(kind: 'smart' | 'full' | 'by-date'): {
    facts: Record<string, string | number | boolean | null>;
    startedAt: number;
    carryOns: number;
  } {
    const mark = readRunMark();
    const marked = mark && mark.kind === (kind === 'full' ? 'sweep' : 'smart') ? mark.autoCarries.length : 0;
    const carryOns = carryOnCount + marked;
    const end = runEndedAt.value || Date.now();
    const memo = lastBeatMemoPerWorker();
    return {
      facts: {
        runMinutes: runStartedAt.value ? Math.round((end - runStartedAt.value) / 60000) : 0,
        pricedThisSession: Math.max(0, chainsDone.value - chainsReplayed.value),
        replayed: chainsReplayed.value,
        runCarryOns: carryOns,
        ...(memo !== null ? { memoPerWorker: memo } : {}),
        checkpointRoutes: liveCache.length,
        // Ascension counts searched from (Smart search), the seed's first: "6,5,7,8".
        ...(kind === 'smart' && runCounts.value ? { countsProbed: runCounts.value.counts.join(',') } : {}),
      },
      startedAt: runStartedAt.value,
      carryOns,
    };
  }

  /** The workers' memo capacity a worker at the last beat that said (`blackBoxBeat`); null before. */
  let memoPerWorker: number | null = null;
  function lastBeatMemoPerWorker(): number | null {
    return memoPerWorker;
  }
  /** By a date's run, for its diagnostics: seconds before this session, when it first began, its
   *  carry-ons (kept in its checkpoint), and its checkpoint's size so far. */
  let deadlineRunPrior = 0;
  let deadlineRunStartedAt = 0;
  let deadlineRunCarryOns = 0;
  let deadlineCheckpointSize = { routes: 0, bytes: 0 };
  /** The running deadline search's last checkpoint that was written: its time (ms epoch, as in the save) and routes,
   *  for the black box's beats; a carry-on starts at the save it carried on from. Null: none yet. */
  let deadlineLastSave: { at: number; routes: number } | null = null;

  function exportCsv(opts: { diagnostics?: boolean } = {}): string {
    const own = allEntries();
    const entries = own.length ? own : resumable.value ? restoreEntries(resumable.value) : [];
    // The entries' own start: the stored checkpoint's when they are its.
    const csvStart = resultsPlanStart(own.length ? null : resumable.value);
    // Read off the backup here, on the main thread: `getSimulationContext()` is Pinia-bound. The
    // run's own save when it has one (a carried-on run keeps its save while the tab may load a newer).
    const raw = (runBackupUsed ?? getSimulationContext().rawBackup ?? null) as
      | ReturnType<typeof getSimulationContext>['rawBackup']
      | null;
    const equipped = raw ? getArtifactLoadoutFromBackup(raw) : null;
    return buildChainsCsv(entries, {
      planStart: csvStart,
      timezone: useAutoPlannerStore().timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      currentTE: runTEUsed ?? currentTE.value,
      // An opened saved run's own target, not the box as it reads now (QA, 11 Dec 2026).
      final: openedRun.value?.finalTE ?? finalTE.value,
      effort: usedSettings().effort,
      firstAscension: usedSettings().firstAscension,
      availability: usedSettings().availability,
      timeOff: usableTimeOff(usedSettings().timeOff),
      seedChain: seedUsed(),
      ...(runCounts.value ? { countsProbed: runCounts.value.counts } : {}),
      runNote: runNoteUsed.value,
      searched: fastestSearchedText(),
      ...(opts.diagnostics ? { diagnostics: diagnosticsLine() } : {}),
      // The ELR set is deliberately NOT listed. `getOptimalELRSet` re-solves the structure per leg
      // against that leg's research state (up to 495 combos, and the reason it is the hotspot in
      // leg.ts), so there is no single "ELR set for the run" to report — and running the search
      // here just to print one would block the main thread for seconds on a button click.
      inventory: raw ? describeVirtueInventory(raw) : undefined,
      loadouts: [
        { label: 'equipped in the backup', loadout: equipped },
        { label: 'best earnings set available', loadout: raw ? getOptimalEarningsSet(raw) : null },
      ],
    });
  }
  /**
   * The same CSV, yielded a chunk at a time, for the download path.
   *
   * The meta block is assembled identically -- it is the same run being described -- so this is
   * deliberately a thin sibling of `exportCsv` rather than a second source of truth for what the
   * file says. Only the delivery differs: see `chainsCsvChunks` for why the download must not go
   * through one giant string.
   */
  function* exportCsvChunks(opts: { partial?: CsvMeta['partial'] } = {}): Generator<string> {
    const { entries, meta } = fastestCsvInput(opts);
    yield* chainsCsvChunks(entries, meta);
  }

  /** What the chain-search CSV is written from: the run's entries and the meta block (one source for
   *  every way the file is written). */
  function fastestCsvInput(opts: { partial?: CsvMeta['partial'] } = {}): { entries: CacheEntry[]; meta: CsvMeta } {
    const own = allEntries();
    const entries = own.length ? own : resumable.value ? restoreEntries(resumable.value) : [];
    // The entries' own start: the stored checkpoint's when they are its.
    const csvStart = resultsPlanStart(own.length ? null : resumable.value);
    // Read off the backup here, on the main thread: `getSimulationContext()` is Pinia-bound. The run's
    // own save when it has one, as `exportCsv` does: the download read whatever save was loaded at
    // click time, so a carried-on run's file could list another save's inventory.
    const raw = (runBackupUsed ?? getSimulationContext().rawBackup ?? null) as
      | ReturnType<typeof getSimulationContext>['rawBackup']
      | null;
    const equipped = raw ? getArtifactLoadoutFromBackup(raw) : null;
    const meta: CsvMeta = {
      ...(opts.partial ? { partial: opts.partial } : {}),
      planStart: csvStart,
      timezone: useAutoPlannerStore().timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      currentTE: runTEUsed ?? currentTE.value,
      // An opened saved run's own target, not the box as it reads now (QA, 11 Dec 2026).
      final: openedRun.value?.finalTE ?? finalTE.value,
      effort: usedSettings().effort,
      firstAscension: usedSettings().firstAscension,
      availability: usedSettings().availability,
      timeOff: usableTimeOff(usedSettings().timeOff),
      seedChain: seedUsed(),
      ...(runCounts.value ? { countsProbed: runCounts.value.counts } : {}),
      runNote: runNoteUsed.value,
      searched: fastestSearchedText(),
      // The ELR set is deliberately NOT listed. `getOptimalELRSet` re-solves the structure per leg
      // against that leg's research state (up to 495 combos, and the reason it is the hotspot in
      // leg.ts), so there is no single "ELR set for the run" to report — and running the search
      // here just to print one would block the main thread for seconds on a button click.
      inventory: raw ? describeVirtueInventory(raw) : undefined,
      loadouts: [
        { label: 'equipped in the backup', loadout: equipped },
        { label: 'best earnings set available', loadout: raw ? getOptimalEarningsSet(raw) : null },
      ],
    };
    return { entries, meta };
  }

  /**
   * THE FULL CSV, streamed: the one function a full-detail download or a later uploader to other storage
   * reads (Jordan, 26 Oct 2026). With the run's leg spill, every route's legs (`legRoutes`: only the top
   * that many, for an upload to our collector, which keeps that rule); without one, the file as before.
   * `kind`: the last Fastest run, or the last By a date run (then `legRoutes` caps only its kept routes'
   * section; the every-route section is the full file's, so a By a date upload keeps
   * `deadlineCsvChunksNow`). Text chunks; the caller gzips them
   * (CompressionStream on the page, zlib in the CLI).
   */
  async function* streamFullCsv(
    kind: 'fastest' | 'deadline',
    opts: { legRoutes?: number; partial?: CsvMeta['partial'] } = {}
  ): AsyncGenerator<string> {
    if (kind === 'fastest') {
      // A run just started has emptied its spill but priced nothing: the file would be the last run's
      // checkpoint without its legs (QA 26 Oct). Say so instead.
      const stale = staleDownloadReason({ ownRoutes: allEntries().length, running: isRunning.value });
      if (stale) throw new Error(stale);
      const { entries, meta } = fastestCsvInput(opts);
      const spill = legSpills.fastest ?? (await reopenFastestSpill());
      if (!spill) {
        yield* chainsCsvChunks(entries, meta);
        return;
      }
      spillNew(entries);
      // The spill's cells are in the timezone the run had: the file says that one.
      yield* chainsCsvChunksFull(entries, { ...meta, timezone: spill.timezone }, spill, opts.legRoutes ?? Infinity);
      return;
    }
    const r = deadlineResult.value;
    if (!r) return;
    const spill = legSpills.deadline;
    if (!spill || !deadlineAll.length || !deadlineAllPriced) {
      yield* deadlineCsvChunksNow(opts.legRoutes !== undefined ? { legRoutes: opts.legRoutes } : {});
      return;
    }
    yield* deadlineCsvChunksFull(
      deadlineAll,
      { ...deadlineCsvMeta(r, r.ceiling ?? r.lastHi), timezone: spill.timezone },
      {
        deadline: r.deadline,
        priced: r.priced,
        stoppedEarly: r.stoppedEarly,
        ascendNeeded: r.ascendNeeded,
        all: deadlineAllPriced,
        ...(deadlineKept ? { kept: deadlineKept } : {}),
      },
      spill,
      opts.legRoutes ?? DEADLINE_LEG_ROUTES
    );
  }

  /**
   * The Fastest table a send uploads: legs for the top DEADLINE_LEG_ROUTES routes (By a date's rule), from
   * the run's leg spill where memory let them go, gzipped and scrubbed; fewer (a quarter, then none) when
   * that is over the collector's limit. Without a spill, the file as it always was (memory's detail).
   */
  async function fastestUploadCsv(): Promise<Iterable<string> | { gz: ArrayBuffer }> {
    const spill = legSpills.fastest ?? (await reopenFastestSpill());
    if (!spill) return exportCsvChunks();
    // Code review 22 Nov 2026, rel-search-3: a dead spill worker threw out of here, so Send threw and the automatic
    // send dropped its table. The file without the spill's legs is sent instead, as with no spill.
    try {
      for (const legRoutes of [DEADLINE_LEG_ROUTES, Math.floor(DEADLINE_LEG_ROUTES / 4), 0]) {
        const out = await gzipChunksCapped(streamFullCsv('fastest', { legRoutes }), TABLE_LIMIT_BYTES, scrubIdentifiers);
        if (out.ok) return { gz: out.body };
      }
    } catch (e) {
      console.warn("chain search: the leg spill could not be read for the send's table; sending it without", e);
    }
    return exportCsvChunks();
  }

  /**
   * The By a date table a kept send or the CLI's run.csv.gz uploads: legs for the top DEADLINE_LEG_ROUTES routes,
   * then a quarter of them, then none, until the gzip fits the collector's limit; null when even that is over.
   */
  async function deadlineUploadGz(): Promise<ArrayBuffer | null> {
    for (const legRoutes of [DEADLINE_LEG_ROUTES, Math.floor(DEADLINE_LEG_ROUTES / 4), 0]) {
      const out = await gzipChunksCapped(deadlineCsvChunksNow({ legRoutes }), TABLE_LIMIT_BYTES, scrubIdentifiers).catch(
        () => null
      );
      if (out?.ok) return out.body;
    }
    return null;
  }

  // ------------------------------------------------------------------ the full CSV to the private store
  /** The last final send of a run over BIG_CSV_MIN_ROUTES: its row and FINAL upload token (memory only). */
  let bigCsvRow: { kind: 'fastest' | 'deadline'; id: string; token: string } | null = null;
  /** The page starts the upload by itself after the send; the command line awaits `sendFullCsv`. */
  let bigCsvAuto = true;
  /** Where the gzipped file is made: the page's OPFS (lib/legSpillOpfs.ts), the CLI's file. */
  let bigCsvSinkOf: () => Promise<BigCsvSink | null> = openBigCsvSink;
  function setBigCsvPlatform(o: { sink: () => Promise<BigCsvSink | null>; auto: boolean }): void {
    bigCsvSinkOf = o.sink;
    bigCsvAuto = o.auto;
  }
  /** How the full CSV's upload stands, for the panel. */
  const bigCsvState = ref<{
    state: 'building' | 'uploading' | 'done' | 'failed' | 'stopped';
    done: number;
    total: number;
    /** Kept: the size the collector has, as the line says it (the download button gives the same). */
    bytes?: number;
    message: string;
  } | null>(null);
  let bigCsvBusy: Promise<BigCsvOutcome | null> | null = null;
  /** Set while the full CSV is being made from the run's live state (`sendFullCsv`), until the file is written: the
   *  upload itself stays in the background, but a next run waits for this (`settleBackground`). */
  let bigCsvBuilding: Promise<void> | null = null;

  /**
   * Wait for the background work a finished run left reading the store: its kept result's build (`keepFinishedResult`)
   * and the making of its full CSV (`sendFullCsv`). Code review 22 Nov 2026, rel-chainsearch-2-2 and 2-9: both read
   * live state when their turn came, so a Full sweep queue's next chain (or a new Find) that started meanwhile emptied
   * the CSV and the leg spill under them, and left the kept build no answer to keep. Snapshotting the spill handle
   * would not do: the next run's restore(0) truncates that same object. Never throws.
   */
  async function settleBackground(): Promise<void> {
    while (backgroundBusy()) await Promise.all([bigCsvBuilding, pendingBuild]).catch(() => undefined);
  }
  function backgroundBusy(): boolean {
    return !!bigCsvBuilding || keepsPending > 0;
  }
  /**
   * The full CSV (store `streamFullCsv`, every route's legs, scrubbed) of the last big run sent, gzipped into the
   * platform's file and uploaded to the collector's private store, resuming an open upload. Null: nothing to send
   * (no big run sent, or no disk for the file). One at a time.
   */
  function sendFullCsv(): Promise<BigCsvOutcome | null> {
    if (bigCsvBusy) return bigCsvBusy;
    const row = bigCsvRow;
    if (!row || !sendUrl) return Promise.resolve(null);
    // Set before the first await, cleared once the file is written (or this ends sooner).
    let built: () => void = () => {};
    const building = new Promise<void>(r => (built = r));
    bigCsvBuilding = building;
    const madeIt = () => {
      if (bigCsvBuilding === building) bigCsvBuilding = null;
      built();
    };
    bigCsvBusy = (async () => {
      try {
        const sink = await bigCsvSinkOf();
        if (!sink) return null;
        bigCsvState.value = { state: 'building', done: 0, total: 0, message: 'Making the full CSV...' };
        const source = await gzipCsvTo(streamFullCsv(row.kind), sink, scrubIdentifiers, n => {
          if (bigCsvState.value) bigCsvState.value = { ...bigCsvState.value, done: n };
        });
        madeIt();
        bigCsvState.value = { state: 'uploading', done: 0, total: source.size, message: 'Uploading the full CSV...' };
        const out = await uploadBigCsv({
          base: sendUrl.replace(/\/submit\/?$/, ''),
          id: row.id,
          token: row.token,
          source,
          onProgress: (done, total) => {
            bigCsvState.value = { state: 'uploading', done, total, message: 'Uploading the full CSV...' };
          },
        });
        bigCsvState.value =
          out.kind === 'unavailable'
            ? null
            : {
                state: out.kind === 'kept' ? 'done' : out.kind === 'stopped' ? 'stopped' : 'failed',
                done: source.size,
                total: source.size,
                ...(out.kind === 'kept' ? { bytes: out.bytes } : {}),
                message: bigCsvMessage(out),
              };
        // Only this upload's row (code review 22 Nov 2026, rel-chainsearch-2-3): a newer big run's send may have set its own.
        if ((out.kind === 'kept' || out.kind === 'unavailable' || out.kind === 'refused') && bigCsvRow === row) bigCsvRow = null;
        return out;
      } catch (e) {
        bigCsvState.value = { state: 'failed', done: 0, total: 0, message: bigCsvMessage({ kind: 'failed', why: plainError(e) }) };
        return { kind: 'failed', why: plainError(e) } as BigCsvOutcome;
      } finally {
        madeIt();
        bigCsvBusy = null;
        // A newer row that came while this one was busy (its send got this one's promise back): its turn now.
        if (bigCsvAuto && bigCsvRow && bigCsvRow !== row) void sendFullCsv();
      }
    })();
    return bigCsvBusy;
  }

  /** Suggested filename, so two exports from different runs do not collide in Downloads. */
  function csvFilename(): string {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    return `chain-search-${effort.value}-${stamp}.csv`;
  }

  /** Keep the save a run is about to be priced under, so a crash can carry on with it. A storage
   *  failure only costs that ability; it never stops the run. */
  async function storeRunSave(inputs: SearchInputs, key: string): Promise<void> {
    // The key is the run's IDENTITY and goes into every checkpoint whether or not the body could be
    // stored: a checkpoint with no key merges with any run on the same fingerprint, which is the
    // two-farms mix this exists to prevent. `runSaveFor` answers the separate question of whether
    // the save itself is there to carry on with.
    runInputsKey = key;
    try {
      partitionHash = partitionHash || (await hashID(currentPlayerId));
      holdSaveLock(partitionHash, key);
      await saveRunInputs(partitionHash, inputs, key);
    } catch (e) {
      console.warn('chain search: could not store the save for this run', e);
    }
  }

  /**
   * THE RUN'S STORAGE IS BOUNDED (spec-stuck3, lib/runStorageLimit.ts): one limit for the awaits at a run's start (the
   * hash, the checkpoint read, the spill's open and restore, the save kept for the run) and one for those at its end.
   * Past it the console says why, once, and the run's mark is removed (useStepAway `stepAwayDropRunMark`), so nothing
   * carries on a run whose storage does not answer; the caller then clears the running flags.
   */
  function runStorageLimit(what: string): StorageLimit {
    return storageLimit(what, {
      // The spill worker's messages and IndexedDB's answers both count (review 7 Nov 2026, finding 7).
      progress: () => Math.max(lastSpillAnswerAt(), lastDbAnswerAt()),
      onExpire: e => {
        console.warn(`chain search: ${e.message}. The page goes on without it.`);
        stepAwayDropRunMark(`${what} did not answer`);
      },
    });
  }
  /** Set by `abandonRunStart`, read (and cleared) by the run watcher when the running flags go. */
  let startAbandoned = false;
  /** A run's start whose storage did not answer: no run, the flags cleared, and the screen says why. */
  function abandonRunStart(kind: 'fastest' | 'deadline'): void {
    error.value = RUN_STORAGE_STUCK;
    errorBeforeStart.value = true;
    // Never a crash to carry on (the black box and the watcher read a failed run as one): it never started.
    runEnd = 'stopped';
    // Nor the player's Stop (review 7 Nov 2026, finding 9): the run watcher reports it as a run that never started.
    startAbandoned = true;
    stage.value = 'idle';
    if (kind === 'fastest') isRunning.value = false;
    else deadlineRunning.value = false;
  }
  /** `persist` at a run's end, bounded: false (a write that failed) when the storage does not answer. */
  async function persistAtEnd(entries: CacheEntry[], complete: boolean): Promise<boolean> {
    const limit = runStorageLimit("saving the run's last checkpoint");
    try {
      return await limit.within(persist(entries, true, complete));
    } catch {
      return false;
    } finally {
      limit.done();
    }
  }

  /** False only when a write was tried and failed (the run's end reads it: `runEnd`). */
  async function persist(entries: CacheEntry[], force = false, complete = false): Promise<boolean> {
    // The run's own account, whatever is on screen now (`fastestRunHash`).
    const hash = fastestRunHash || partitionHash;
    if (!hash) return true;
    // Nothing priced yet. start() seeds bestDays at 0, so persisting here would write the
    // typed chain with a zero duration and - before saveCheckpoint learned to merge - would
    // clobber a better answer from a previous run. saveCheckpoint now refuses to regress, but
    // there is still no reason to write a placeholder.
    if (bestDays.value <= 0) return true;
    const now = Date.now();
    // Spaced out as the cache grows: each write copies the WHOLE cache, and at 40,000 chains doing
    // that every 20 s is steady churn on a tab Safari is already squeezing for memory. 2 ms a chain
    // is about 80 s at 40,000 -- still under two minutes of pricing lost to a crash.
    if (!force && now - lastCheckpointAt < Math.max(CHECKPOINT_INTERVAL_MS, entries.length * 2)) return true;
    lastCheckpointAt = now;
    try {
      await saveCheckpoint(
        hash,
        buildCheckpoint({
          // So a crash leaves something that can carry on, not just a cache nobody can aim at.
          space: searchSpace.value,
          fingerprint: runFingerprint,
          effort: effort.value,
          seedChain: seedUsed(),
          bestChain: bestChain.value,
          bestSeconds: bestDays.value * 86400,
          entries,
          stage: stage.value,
          detail: detail.value,
          chainsDone: chainsDone.value,
          complete,
          inputsKey: runInputsKey || null,
          runNote: runNoteUsed.value,
          provisional: provisionalRows.value.fastest,
          watch: currentWatchLink(),
          // A Full sweep chain run as part of a queue: the rest of the queue, for a carry-on.
          queue: searchSpace.value ? queueRecord(false) : null,
          // A staged run's limits, so a carry-on searches under them (they follow the instant answer).
          limits: searchSpace.value ? null : { min: runLimits.min, max: runLimits.max },
          // The spill made durable first, so the checkpoint never claims more than is on disk.
          ...(legSpills.fastest ? { spillBytes: await commitSpill(entries) } : {}),
        })
      );
      return true;
    } catch (e) {
      console.warn('chain search: could not write checkpoint', e);
      return false;
    }
  }

  /**
   * Start (or resume) a run.
   *
   * `resume` reuses the stored chain->duration cache. Because every stage is deterministic given
   * that cache, the driver simply re-runs from the top: already-priced chains come back as cache
   * hits with no simulation, and the run continues from where it stopped.
   */
  /**
   * Price EVERY chain over a pool. No staged search, no descent, no pruning.
   *
   * The browser twin of the CLI's `--exhaustive`. The staged search returns a strong local optimum
   * and says so; this returns the true optimum of the space it enumerates, because it prices all of
   * it. It shares the enumeration with the CLI (`search/exhaustive.ts`) so the two cannot drift
   * into covering different spaces.
   *
   * NO SAFETY CAP. The CLI refuses past 5,000 chains without `--yes`, which is right for a flag you
   * can typo. This is a form that shows the count and the estimate as you type, on a page reached
   * only by URL, so the guard would only ever be in the way of someone who already knows.
   *
   * Progress, cache, best-so-far and the stop button are the same state the staged search writes,
   * so every results panel works unchanged.
   */
  /** The ascension counts (chain lengths) of every chain priced so far, coarse scan included, for
   *  "a longer route might win" (lib/longerRouteHint.ts). A function, not a ref: the caches are plain
   *  arrays; call it where the run ending already re-renders (isRunning, bestChain). */
  function pricedCounts(): number[] {
    const counts = new Set<number>();
    for (const cache of [coarseCache, liveCache])
      for (const e of cache) if (e.seconds > 0) counts.add(e.key.split(',').length);
    return [...counts].sort((x, y) => x - y);
  }

  /** Best priced chain in `liveCache`, pushed into the fields the panels read. */
  function noteBest(): void {
    let bestSeconds = Infinity;
    let bestEntry: CacheEntry | null = null;
    for (const e of liveCache) {
      if (e.seconds > 0 && e.seconds < bestSeconds) {
        bestSeconds = e.seconds;
        bestEntry = e;
      }
    }
    if (!bestEntry) return;
    // Only when it changed: a new array every chunk re-ran everything that reads the best chain,
    // the run's chart included, every few seconds for the whole run.
    if (bestEntry.key !== bestChain.value.join(',') || bestDays.value !== bestEntry.seconds / 86400) {
      bestChain.value = bestEntry.key.split(',').map(Number);
    }
    bestDays.value = bestEntry.seconds / 86400;
    bestLegs.value = bestEntry.legs;
  }

  /**
   * Bands-vs-pool chain building, shared by `startExhaustive` and `benchmarkMachine` so the two can
   * never enumerate different spaces for what is supposed to be the same configuration.
   *
   * `limit` bounds the DFS walk itself (see exhaustive.ts), not a slice taken after the fact — the
   * benchmark passes one specifically so a space of billions of chains never gets enumerated just to
   * sample the first few dozen.
   */
  function buildChainsForSpec(spec: ExhaustiveSpec, limit = Infinity): { chains: number[][]; error: string | null } {
    const minGap = Math.max(0, Math.floor(spec.minGap ?? 0));

    // One ascension: no checkpoints at all, straight to the target. Asked for as a quick chain to
    // queue behind a bigger one; the pool form cannot express "zero values from the pool".
    if (!spec.bands?.length && spec.minAsc === 1 && spec.maxAsc === 1) {
      return { chains: [[finalTE.value]], error: null };
    }

    if (spec.bands?.length) {
      const chains = sortByPrefix(bandedChains(spec.bands, finalTE.value, currentTE.value, minGap, limit));
      if (!chains.length) {
        return {
          chains: [],
          error:
            'No routes: the ranges leave nothing strictly increasing once the minimum gap and your current TE are applied.',
        };
      }
      return { chains, error: null };
    }

    const poolValues = buildPool({ lo: spec.lo, hi: spec.hi, step: spec.step }, currentTE.value, finalTE.value);
    if (!poolValues.length) {
      return {
        chains: [],
        error: `The pool is empty once values outside (${currentTE.value}, ${finalTE.value}) are dropped.`,
      };
    }
    const chains = sortByPrefix(
      exhaustiveChainsWithGap(poolValues, spec.minAsc, spec.maxAsc, finalTE.value, currentTE.value, minGap, limit)
    );
    if (!chains.length) {
      return {
        chains: [],
        error: minGap
          ? `No routes: nothing in the pool is ${minGap} TE apart at that ascension count.`
          : 'No routes: the ascension range asks for more stops than the pool can supply.',
      };
    }
    return { chains, error: null };
  }

  /**
   * `options.recheck`: the run will send itself when it finishes (the sweep card's consent), so its
   * last seconds, while the workers still exist, go to pricing the player's best earlier plans for
   * the submission's `rechecks`. See "re-checks" above.
   */
  async function startExhaustive(
    playerId: string,
    spec: ExhaustiveSpec,
    /** `own`: the stored inputs of a run carried on with its own save (see `prepareToCarryOn`). */
    options: { recheck?: boolean; own?: SearchInputs } = {}
  ): Promise<void> {
    if (isRunning.value || preparing.value || recheckingLatest.value) return;
    // Read before any await: a caller may set the tag for this one call and put it back straight after (SweepRunner).
    const tagAsked = sweepTag.value ? { ...sweepTag.value } : null;
    // The last run's background work first, before anything here resets what it reads (`settleBackground`).
    if (backgroundBusy()) {
      preparing.value = true;
      try {
        await settleBackground();
      } finally {
        preparing.value = false;
      }
      if (isRunning.value || preparing.value || recheckingLatest.value) return;
    }
    // A carry-on brings its own stored inputs; anything else reads the live save, which must be settled.
    if (!options.own && refuseUnsettledSave()) return;
    currentPlayerId = playerId;
    recheckPriced = new Map();
    recheckFetch = null;

    const minGap = Math.max(0, Math.floor(spec.minGap ?? 0));
    const built = buildChainsForSpec(spec);
    if (built.error) {
      error.value = built.error;
      return;
    }
    const chains = built.chains;
    // A carry-on keeps its run's best so far on the board to replace; a fresh run has none.
    setProvisional('fastest', takeCarriedProvisional());
    takeCarriedWatch();

    runSweepTag = tagAsked;
    runNoteUsed.value = cleanNote(runNote.value);
    // Stated before a single chain is priced, so the submission says what was ASKED for even when
    // the run is stopped halfway. chainsPriced and stoppedEarly are filled in at the end.
    runKindUsed.value = 'full';
    searchSpace.value = {
      mode: spec.bands?.length ? 'bands' : 'range',
      ...(spec.bands?.length
        ? { bands: spec.bands.map(b => [...b]) }
        : { range: { lo: spec.lo, hi: spec.hi, step: spec.step } }),
      minGap,
      minAscensions: spec.bands?.length ? spec.bands.length + 1 : spec.minAsc,
      maxAscensions: spec.bands?.length ? spec.bands.length + 1 : spec.maxAsc,
      chains: chains.length,
      chainsPriced: 0,
      stoppedEarly: false,
    };

    error.value = null;
    errorBeforeStart.value = false;
    stopRequested.value = false;
    stoppedEarly.value = false;
    runEnd = 'failed';
    isRunning.value = true;
    startedAt.value = Date.now();
    chainsDone.value = 0;
    chainsReplayed.value = 0;
    runLog.value = spec.bands?.length
      ? [`--- exhaustive: ${spec.bands.length} ranges, ${spec.bands.length + 1} ascensions`]
      : [`--- exhaustive: ${spec.minAsc}-${spec.maxAsc} ascensions`];
    if (minGap) runLog.value.push(`minimum gap ${minGap} TE between stops`);
    runLog.value.push(`${chains.length.toLocaleString()} routes, no pruning`);
    secondsPerChain.value = 0;
    rateSource.value = null;

    // CARRY FORWARD WHAT IS ALREADY PRICED, rather than starting from an empty cache.
    //
    // This line used to be `liveCache = []` unconditionally, and that is what made an unfinished
    // saved run un-continuable: opening one fills `liveCache` with every chain it managed to price,
    // and pressing Start threw all of it away and re-simulated from nothing. The checkpoint was the
    // only thing that ever got replayed, and a checkpoint is one slot per player that any later run
    // overwrites -- so a run saved deliberately, by name, was the one kind that could not be picked
    // back up.
    //
    // Guarded by the FINGERPRINT, which is the whole reason it is safe. A cached duration only means
    // anything against the route start, TE, schedule and shift handling it was measured under, and
    // every one of those is editable between saving a run and reopening it. Same fingerprint, the
    // numbers describe the same problem and replaying them is free; different, and they are dropped
    // rather than quietly mixed into a ranking with chains priced under another clock.
    //
    // And by the SAVE, when the opened run knows which one it was priced under: two saves at the
    // same TE are two farms, and the fingerprint cannot tell them apart.
    const startInputs = options.own ?? collectInputs();
    if (!options.own) resultsFromOlderSave.value = pickedOlderSave(planStart.value);
    latestRecheck.value = null;
    const startKey = runSaveKey(startInputs);
    const carried = new Map<string, CacheEntry>();
    const currentFingerprint = fingerprint(playerId);
    const opened = openedRun.value;
    // With nothing opened, what is in memory is the LAST RUN's, held to the same test: it used to be
    // carried over unchecked, so a carry-on on an older save picked up the latest save's durations
    // for every chain the two spaces shared (and "Load my latest save" then Start did the reverse).
    const sameAsLastRun = runFingerprint === currentFingerprint && (!runInputsKey || runInputsKey === startKey);
    if (
      opened
        ? !opened.fingerprint ||
          (opened.fingerprint === currentFingerprint && (!opened.inputsKey || opened.inputsKey === startKey))
        : sameAsLastRun
    ) {
      for (const e of [...liveCache, ...coarseCache]) if (e.seconds > 0) carried.set(e.key, e);
    }
    liveCache = [];
    coarseCache = [];
    resetChartData();
    // Cleared once the carry-forward above has been taken: from here this is a LIVE run, not a
    // saved one sitting in the panel, and leaving it set would go on offering to resume something
    // that is already running.
    openedRun.value = null;
    csvRows.value = 0;
    shortlist.value = [];
    lastShortlistAt = 0;
    batchDone.value = 0;
    batchTotal.value = 0;
    suspendedSeconds.value = 0;
    longestStallSeconds.value = 0;
    runStartedAt.value = Date.now();
    tagChainResult(playerId);
    runEndedAt.value = 0;
    lastRateAt = Date.now();
    lastRateChains = 0;

    planStartUsed.value = planStart.value;
    // The first ascension as the workers' inputs price it (a carry-on's stored ones keep their own).
    runSettingsUsed.value = { ...snapshotSettings(), firstAscension: readFirstAscension(startInputs) };
    runTEUsed = startInputs.currentTE;
    accountUsed = accountFields(startInputs.currentTE);
    runBackupUsed = getSimulationContext().rawBackup ?? null;
    chainRunSaveAt.value = backupSecondsOf(runBackupUsed);
    runSeedUsed = [];
    runCounts.value = null;
    chainsEstimated.value = chains.length;
    bestChain.value = [];
    bestDays.value = 0;
    bestLegs.value = [];
    stage.value = 'starting workers';
    detail.value = '';

    // Checkpointing, which this path did without for one release and should not have. An exhaustive
    // over a banded space is a six-to-eight hour commitment; the first version kept every priced
    // chain in memory and wrote nothing until the operator pressed Save, so an unattended machine
    // that restarted lost the lot. The staged search has always checkpointed on a timer. This now
    // does the same, and replays what it finds instead of re-simulating it.
    // Seeded from memory first, then topped up from the checkpoint. Order matters only in that the
    // checkpoint wins a tie, and a tie means the same chain priced under the same inputs twice --
    // identical numbers either way.
    const alreadyPriced = new Map<string, CacheEntry>(carried);
    // Before the try, so a storage failure cannot leave the previous run's fingerprint in place.
    runFingerprint = currentFingerprint;
    const startLimit = runStorageLimit('reading the last run');
    try {
      partitionHash = await startLimit.within(hashID(playerId));
      fastestRunHash = partitionHash;
      const saved = await startLimit.within(loadCheckpoint(partitionHash, runFingerprint));
      const carry = !!saved && (!saved.inputsKey || saved.inputsKey === startKey);
      if (carry) {
        for (const e of restoreEntries(saved!)) if (e.seconds > 0) alreadyPriced.set(e.key, e);
      }
      await startLimit.within(restoreLegSpill('fastest', carry ? saved!.spillBytes : 0));
    } catch (e) {
      if (e instanceof StorageTimeout) {
        startLimit.done();
        return abandonRunStart('fastest');
      }
      console.warn('chain search: could not prepare storage', e);
    }

    // Replay before pricing: a chain already in the checkpoint costs nothing to carry forward, and
    // the counter has to include it or a resumed run looks like it lost its progress.
    const toPrice: number[][] = [];
    for (const chain of chains) {
      const hit = alreadyPriced.get(chain.join(','));
      if (hit) liveCache.push(hit);
      else toPrice.push(chain);
    }
    chainsReplayed.value = liveCache.length;
    chainsDone.value = liveCache.length;
    csvRows.value = liveCache.length;
    // Start the clock AFTER the replay. Measured from zero, the first batch looked like it had
    // priced every replayed chain as well, and a resumed run promised to finish absurdly soon.
    noteRate(chainsDone.value, true);
    sweepChainSamples.value = [];
    if (chainsReplayed.value) {
      runLog.value.push(`replayed ${chainsReplayed.value.toLocaleString()} routes from a previous run`);
      noteBest();
      refreshShortlist(true);
    }

    // REFUSE rather than warn. A run started against a half-loaded save produces a complete,
    // confident, wrong answer after hours of CPU, and the operator cannot tell from the result --
    // which is how this was found in the first place, from a CSV rather than from the app.
    const review = reviewRunInputs(startInputs);
    runNotes.value = review.filter(i => i.level === 'warning').map(i => i.message);
    if (saveAgeNote.value?.level === 'warning') runNotes.value.push(saveAgeNote.value.text);
    const staleSave = saveRunNote();
    if (staleSave) runNotes.value.push(staleSave);
    const blocking = review.filter(i => i.level === 'error');
    // The inputs moved during the awaits above (a backup landing and rewriting the start boxes, say).
    // The replayed chains were priced under `runFingerprint`; pricing the rest under different
    // inputs would file two problems' durations as one.
    const moved = fingerprint(playerId) !== runFingerprint;
    if (blocking.length || moved) {
      error.value = blocking.length
        ? blocking[0].message
        : 'Your route start or settings changed while the run was starting. Check them, then press Run.';
      errorBeforeStart.value = true;
      isRunning.value = false;
      stage.value = 'idle';
      startLimit.done();
      return;
    }
    try {
      await startLimit.within(storeRunSave(startInputs, startKey));
    } catch {
      return abandonRunStart('fastest');
    } finally {
      startLimit.done();
    }

    holdRunLock();
    void holdScreenLock();
    document.addEventListener('visibilitychange', onVisibilityChange);
    tabHidden.value = document.visibilityState === 'hidden';
    noteRunStart('fastest full', startInputs.currentTE);
    try {
      pool = await createChainSearchPool(startInputs, {
        size: workerBudget.value,
        onFault: f => noteWorkerFault(f, false),
        onSuspend: gap => {
          suspendedSeconds.value += gap;
          markRatePaused();
          longestStallSeconds.value = Math.max(longestStallSeconds.value, gap);
          runLog.value.push(`--- the browser suspended this tab for ${Math.round(gap / 60)} minutes`);
        },
      });
      workersInPool.value = pool.size;
      startWorkerClock();
      if (!(await checkIntegrity(pool))) return void (runEnd = 'stopped');
      stage.value = 'pricing every route';
      // And again once the workers are up: starting them and the integrity check are not a chain's
      // cost, and the first batch's rate (the benchmark this machine keeps) was charged them.
      noteRate(chainsDone.value, true);
      sweepChainSamples.value = [];
      noteSweepSample();

      // Chunked so progress is visible and so the pool re-deals by prefix each time. Sorted above,
      // which is what makes the evaluator's prefix memo pay: siblings land in the same chunk.
      //
      // DELIBERATELY SMALLER THAN THE CLI'S `jobs * 8`. The chunk is the unit of both the progress
      // counter and the stop check, and at 19 workers `* 8` is 152 chains -- about two minutes
      // during which the bar reads "0 / 6,006" and Stop does nothing. In a terminal that is a
      // quiet stretch between printed lines; in a UI it looks broken. `* 2` keeps every worker fed
      // (the pool splits a batch by prefix internally) while checking the stop flag four times as
      // often, at the cost of a little prefix sharing across chunk boundaries.
      //
      // Re-read every chunk, not once: the worker count can change mid-run, and a chunk sized for 4
      // workers would leave 12 of 16 idle.
      for (let i = 0; i < toPrice.length && !stopRequested.value; ) {
        const chunk = Math.max(pool.size * 2, 32);
        const slice = toPrice.slice(i, i + chunk);
        const { results } = await pool.evaluate(slice, noteBatch);
        for (const r of results) liveCache.push({ key: r.chain.join(','), seconds: r.seconds, legs: r.legs });
        i += slice.length;

        chainsDone.value = chainsReplayed.value + i;
        // The chunk is in `chainsDone` now. Left at its last heartbeat, it was counted twice by
        // everything that adds the chunk in flight (`runProgress`, the panels' "priced so far")
        // until the next chunk's first heartbeat: 32 of 32 on a 16-chain sweep, at the end.
        batchDone.value = 0;
        csvRows.value = liveCache.length;
        noteRate(chainsDone.value);
        noteSweepSample();
        noteBest();
        detail.value = `${chainsDone.value.toLocaleString()} / ${chains.length.toLocaleString()}`;
        refreshShortlist();
        // On the checkpoint timer, not every chunk. Losing at most a few minutes of pricing to a
        // crash is the trade; losing eight hours is not.
        void persist(liveCache);
      }

      // A replayed winner has no per-leg detail. Entries carried over from an earlier run in
      // memory have usually had their legs trimmed by the leg budget (they were slow there), and
      // a checkpoint only keeps legs for its own best. A real submission arrived with a chain, a
      // total and `legs: []` -- every one of its 365 chains replayed -- which leaves it out of
      // every per-leg analysis. Re-pricing the one winning chain is seconds, and the simulation is
      // deterministic under an unchanged fingerprint, so the total does not move.
      //
      // OPTIONAL, so it cannot fail the run. Everything is priced by now; if this one extra chain
      // does not come back, the result stands without per-leg detail rather than the whole run
      // being reported as failed with nothing saved as complete.
      if (bestChain.value.length && !bestLegs.value.length && pool) {
        stage.value = 'filling in the winning route';
        try {
          // A COPY, not `bestChain.value`: that is a Vue reactive proxy, and a proxy cannot be
          // posted to a worker. It failed every resumed run at its very last step with "Failed to
          // execute 'postMessage' on 'Worker': [object Object] could not be cloned" (2026-09-25).
          const { results } = await pool.evaluate([[...bestChain.value]]);
          const r = results[0];
          if (r) {
            const key = r.chain.join(',');
            const at = liveCache.findIndex(e => e.key === key);
            if (at >= 0) liveCache[at] = { key, seconds: r.seconds, legs: r.legs };
            noteBest();
          }
        } catch (e) {
          runLog.value.push(
            `--- could not fill in the winning route's legs (${describeRunError(e)}); the result stands without them`
          );
        }
      }

      stoppedEarly.value = stopRequested.value;
      if (searchSpace.value) {
        searchSpace.value.chainsPriced = liveCache.length;
        searchSpace.value.stoppedEarly = stopRequested.value;
      }
      stage.value = stopRequested.value ? 'stopped' : 'done';
      refreshShortlist(true);
      runEnd = (await persistAtEnd(liveCache, !stopRequested.value))
        ? stopRequested.value
          ? 'stopped'
          : 'finished'
        : 'failed';
      if (options.recheck && !stopRequested.value && bestDays.value > 0 && pool) {
        const finalStage = stage.value;
        stage.value = 're-checking your earlier routes for the Leaderboard';
        await recheckBeforeTheEnd(pool);
        stage.value = finalStage;
      }
    } catch (e) {
      if (!(await endOnLostWorker(e))) {
        error.value = describeRunError(e);
        stage.value = 'failed';
      }
    } finally {
      runEndedAt.value = Date.now();
      chainResultAt.value = runEndedAt.value;
      pool?.terminate();
      pool = null;
      // The answer (finished, or stopped with one) kept for sending until sent or dismissed, built now
      // the workers are gone and before any send, which waits for it (search/pendingSends.ts).
      if (runEnd !== 'failed' && bestDays.value > 0) void keepFinishedResult('fastest', fastestRunHash);
      isRunning.value = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      dropRunLock();
      dropScreenLock();
    }
  }

  /**
   * Prices the same first chunk `startExhaustive` would, through a throwaway pool, and uses the
   * result to seed `secondsPerChain` before the operator commits to a real run.
   *
   * Deliberately not "a chain per worker" or any other synthetic probe shape: `secondsPerChain` is a
   * specific quantity (wall clock for one parallel batch ÷ chains it contained), and matching the
   * real run's own chunk size and prefix-sorted ordering is what makes this number mean the same
   * thing as "what the live rate would read after one chunk" rather than a differently-biased guess.
   */
  /**
   * Put the route start back on the latest save after a run carried on with an older one: the pin
   * held the run's own start, and a new plan from it would begin before the save it uses existed.
   */
  function resetPlanStartTo(ts: number | null | undefined): void {
    planStartPin.value = 0;
    pinnedBoxes = null;
    if (!ts || !(ts > 1e9)) return;
    const planner = useAutoPlannerStore();
    const tz = planner.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const [d, t] = formatInZone(Math.max(ts, Date.now() / 1000), tz).split(' ');
    if (d && t) {
      planner.startDate = d;
      planner.startTime = t;
    }
  }

  /**
   * Re-price the fastest few chains of results that came from an older save, on the latest save.
   *
   * Compared by FINISH DATE, never by days: the two runs start from different instants, so their
   * day counts answer different questions. A handful of chains on a throwaway pool, the same way
   * the benchmark prices its probe.
   */
  async function recheckOnLatestSave(n = 10): Promise<void> {
    const older = resultsFromOlderSave.value;
    if (busy.value || !older || useUIStore().runSaveLoaded) return;
    if (staleBackupBlocked.value) {
      error.value = "Your latest save didn't load, so there is nothing newer to re-check against yet.";
      return;
    }
    const top = [...liveCache]
      .filter(e => e.seconds > 0)
      .sort((a, b) => a.seconds - b.seconds)
      .slice(0, n);
    if (!top.length) return;
    recheckingLatest.value = true;
    error.value = null;
    let pool: ChainSearchPool | null = null;
    try {
      const inputs = collectInputs();
      const blocking = reviewRunInputs(inputs).filter(i => i.level === 'error');
      if (blocking.length) {
        error.value = blocking[0].message;
        return;
      }
      // Stops the latest save has already passed are dropped, as the board's own re-checks do:
      // asking the simulator for a TE already behind it fails the whole batch.
      const routes = top.map(e => {
        const chain = e.key.split(',').map(Number);
        const final = chain[chain.length - 1];
        return { e, chain: [...usableCheckpoints(chain.slice(0, -1), inputs.currentTE, final), final] };
      });
      const unique = [...new Map(routes.map(r => [r.chain.join(','), r.chain])).values()];
      pool = await createChainSearchPool(inputs, { size: Math.min(workerBudget.value, unique.length) });
      const { results } = await pool.evaluate(unique);
      const priced = new Map(results.map(r => [r.chain.join(','), r.seconds]));
      latestRecheck.value = {
        te: inputs.currentTE,
        at: Date.now(),
        rows: routes.map(({ e, chain }) => {
          const sec = priced.get(chain.join(','));
          return {
            chain,
            oldFinish: older.planStart + e.seconds,
            newFinish: sec && sec > 0 ? inputs.planStart + sec : null,
            newDays: sec && sec > 0 ? sec / 86400 : null,
          };
        }),
      };
    } catch (e) {
      error.value = describeRunError(e);
    } finally {
      pool?.terminate();
      recheckingLatest.value = false;
    }
  }

  // ------------------------------------------------------------------ highest TE by a deadline
  //
  // search/deadline.ts does the searching; this owns the workers, the progress and the result. Kept
  // apart from `isRunning` on purpose: the exhaustive panel reads that for its own progress, and a
  // deadline run is a different question with its own results.

  const deadlineRunning = ref(false);
  const deadlineProgress = ref<DeadlineProgress | null>(null);
  const deadlineResult = ref<SavedDeadlineResult | null>(null);
  /** Whose `deadlineResult` (or the date search going now) is: the partition hash of the player ID it was
   *  loaded, opened or run for (lib/accountHash.ts), '' when unknown; see `chainResultOwner`. */
  const deadlineResultOwner = ref('');
  /** A deadline run that stopped before finishing (crash, reload, Stop), ready to carry on. */
  const deadlineUnfinished = ref<{
    spec: DeadlineRunSpec;
    priced: number;
    te: number;
    updatedAt: number;
    saveKept: boolean;
    /** It was to send its result at the end, on these choices (`DeadlineSubmitIntent`). */
    submit?: DeadlineSubmitIntent | null;
  } | null>(null);
  let deadlineStop = false;
  let deadlineSavedAt = 0;
  /** The running date search's own start, for a best so far sent before it has a result. */
  let deadlineRun: DeadlineSendBase | null = null;
  /** The running date search's deadline (unix seconds), for its live best so far card; 0 when none ran. */
  const deadlineRunDeadline = ref(0);
  /** The running date search's route start and first-ascension setting, for Simulate this route on its
   *  best so far; null when none ran. */
  const deadlineRunPlan = ref<{ planStart: number; firstAscension: FirstAscension } | null>(null);
  /** What a progress send's CSV so far needs from the date search going now: its routes found so far
   *  (search/deadline.ts `routesSoFar`) and its top target. */
  let deadlineRunCsv: {
    routes: () => DeadlineRoute[];
    /** Every route priced so far (search/deadline.ts `PricedRoutes`), for the CSV's summary lines. */
    all: PricedRoutes | null;
    ceiling: number;
  } | null = null;
  /** Whether the date search going now sends its result when it ends, and on what choices (kept in
   *  its checkpoint, so a carry-on sends too). Null: it doesn't. */
  function deadlineSubmitIntent(): DeadlineSubmitIntent | null {
    const consent = bestSoFar.value?.kind === 'deadline' ? bestSoFar.value.consent : null;
    if (!submitsWhenDone.value && !consent) return null;
    const extras = useShareExtras();
    return {
      whenDone: submitsWhenDone.value,
      nickname: consent?.nickname ?? '',
      sendCsv: extras.sendCsv.value,
      sendDiagnostics: extras.sendDiagnostics.value,
    };
  }
  /**
   * How the run going now (or last) ended, for the run mark (composables/useStepAway.ts): `finished`
   * only once its result is saved, `stopped` when the player stopped it, and `failed` otherwise --
   * the default each run starts with, so an error anywhere reads as one.
   */
  let runEnd: 'finished' | 'stopped' | 'failed' = 'failed';
  /**
   * A worker was lost mid-run (pool.ts `WorkerLostError`: it crashed, sent an unreadable reply, or went
   * silent). With a route already found the run ends as if stopped, keeping that best route and the
   * routes priced, and says a worker stopped; with none it is still a failure. Red team 21 Oct 2026,
   * data-inputs #5: the run froze, and Stop & keep best never finished.
   */
  async function endOnLostWorker(e: unknown): Promise<boolean> {
    if (!(e instanceof WorkerLostError) || !(bestDays.value > 0)) return false;
    stoppedEarly.value = true;
    if (searchSpace.value) searchSpace.value.stoppedEarly = true;
    stage.value = 'stopped';
    runLog.value.push(`--- a search worker stopped: ${e.message.slice(0, 160)}`);
    runNotes.value = [
      ...runNotes.value,
      'A search worker stopped, so the search ended early with the best route it had found. Press Run again to carry on: the routes already priced are kept.',
    ];
    refreshShortlist(true);
    runEnd = (await persistAtEnd(liveCache, false)) ? 'stopped' : 'failed';
    return true;
  }
  /**
   * A finished run's own send to the board is on its way (or about to be): the instant answer keeps
   * its route workers asleep until it is done (InstantRoute.vue), so the CSV is built and compressed
   * with the memory the run's workers just gave back, not shared with freshly woken ones. Set as the
   * run ends when it will send, cleared when the send is done; a timer clears it if nothing does.
   */
  const resultSending = ref(false);
  let resultSendTimer: ReturnType<typeof setTimeout> | null = null;
  function beginResultSend(): void {
    resultSending.value = true;
    if (resultSendTimer) clearTimeout(resultSendTimer);
    resultSendTimer = setTimeout(endResultSend, 10 * 60_000);
  }
  function endResultSend(): void {
    if (resultSendTimer) clearTimeout(resultSendTimer);
    resultSendTimer = null;
    resultSending.value = false;
  }

  /** Saved By a date answers for this account (search/deadlineStore.ts `saveAnswer`). */
  const savedAnswers = ref<SavedAnswer[]>([]);
  /** Whose `savedAnswers` are (`deadlineResultOwner` of one opened). */
  let savedAnswersOwner = '';
  async function refreshSavedAnswers(playerId: string): Promise<void> {
    if (!playerId) return;
    const hash = await hashID(playerId);
    const owner = await accountHash(playerId);
    savedAnswers.value = await listSavedAnswersOnce(hash);
    savedAnswersOwner = owner;
    await refreshKeptSaves(hash);
  }
  /** The saved answers, each answer once (lib/savedAnswerIdentity.ts): duplicates kept before 29 Oct 2026 (the
   *  card's Save answer and Save this answer, both pressed) are deleted here, the first saved kept. */
  async function listSavedAnswersOnce(hash: string): Promise<SavedAnswer[]> {
    const list = await listSavedAnswers(hash);
    const { kept, dropped } = collapseSavedAnswers(list);
    for (const id of dropped) await deleteSavedAnswer(hash, id);
    return kept;
  }
  /**
   * Keep the answer on screen under a name, with the save it was priced from (`entrySaveFor`). The same answer saved
   * again (same date, route and save: lib/savedAnswerIdentity.ts) replaces its entry, saved now, under the name it
   * had unless `named` (a name typed for it). Returns the name it is kept under.
   */
  async function saveCurrentAnswer(playerId: string, label: string, named = false): Promise<string> {
    if (!playerId || !deadlineResult.value) return label;
    const hash = await hashID(playerId);
    const result = JSON.parse(JSON.stringify(deadlineResult.value)) as SavedDeadlineResult;
    const save = await entrySaveFor(hash, {
      inputsKey: result.inputsKey,
      backupAt: result.backupAt ?? (result.account?.backupTime as number | null | undefined) ?? null,
      te: result.te,
    });
    const key = answerIdentity(result);
    const same = key === null ? [] : (await listSavedAnswers(hash)).filter(a => answerIdentity(a.result) === key);
    const first = collapseSavedAnswers(same).kept[0];
    const keptLabel = first && !named ? first.label : label;
    for (const a of same) await deleteSavedAnswer(hash, a.id);
    const saved = await saveAnswer(hash, result, keptLabel, Date.now(), save ?? first?.save ?? save);
    savedAnswers.value = await listSavedAnswersOnce(hash);
    await pruneKept(hash);
    return saved.label;
  }
  /** The answer on screen is in Saved answers (both its save buttons say Saved ✓). */
  const currentAnswerSaved = computed(() => {
    const key = answerIdentity(deadlineResult.value);
    return key !== null && savedAnswers.value.some(a => answerIdentity(a.result) === key);
  });
  /** Show a saved answer as the current one (it doesn't re-run anything). */
  function openSavedAnswer(id: string): void {
    const a = savedAnswers.value.find(x => x.id === id);
    // Never during a run: the running search's account and save are what ITS submission sends, and
    // clearing them here (as this once did, before the guard) sent it with the live save instead.
    if (!a || deadlineRunning.value) return;
    deadlineAll = [];
    // Another answer on screen: sending it must not replace the last run's best so far.
    setProvisional('deadline', null);
    deadlineResult.value = JSON.parse(JSON.stringify(a.result)) as SavedDeadlineResult;
    deadlineResultOwner.value = savedAnswersOwner;
    restoreDeadlineAccount(deadlineResult.value);
  }
  /** The account a shown result was priced with: its own, when it kept one (results from 7 Oct). */
  function restoreDeadlineAccount(r: SavedDeadlineResult | null): void {
    deadlineAccount = r?.account ? (r.account as AccountSnapshot) : null;
    deadlineBackup = null;
  }
  async function removeSavedAnswer(playerId: string, id: string): Promise<void> {
    const hash = await hashID(playerId);
    await deleteSavedAnswer(hash, id);
    savedAnswers.value = await listSavedAnswersOnce(hash);
    await pruneKept(hash);
  }

  // ------------------------------------------------------------------ saves kept for saved entries
  //
  // Saved answers and Saved runs keep the save they were priced from (search/keptSaves.ts), so an
  // entry can bring that save back as the planner's active save after the game has moved on: the
  // game only ever serves the current one.

  /** The kept saves' index for the player whose entries are listed. */
  const keptSaves = ref<KeptSaveSummary[]>([]);
  async function refreshKeptSaves(hash: string): Promise<void> {
    try {
      keptSaves.value = await listKeptSaves(hash);
    } catch (e) {
      console.warn('chain search: could not read the kept saves', e);
    }
  }

  /**
   * What a saved entry can say about its save: 'kept' (Use it, Download it), 'dropped' (it named one,
   * since dropped to make room), 'missing' (saved when its save was no longer here to keep) or
   * 'before' (saved before saves were kept).
   */
  function entrySaveState(entry: { save?: EntrySave | null }): 'kept' | 'dropped' | 'missing' | 'before' {
    if (entry.save === undefined) return 'before';
    if (entry.save === null) return 'missing';
    return keptSaves.value.some(s => s.key === entry.save!.key) ? 'kept' : 'dropped';
  }

  /**
   * Keep the exact save a result was priced from, for a saved entry, and say which it is; null when
   * that save is no longer anywhere on this device. In order:
   *   1. the save its run stored to carry on with (runSaves.ts, by `inputsKey`): exact by construction;
   *   2. a save already kept from the same moment (an opened entry saved again, a second answer);
   *   3. the save loaded now, when it is that same save (same moment).
   * Never fails the save of the entry itself: a storage error only costs its save.
   */
  async function entrySaveFor(
    hash: string,
    src: { inputsKey?: string | null; backupAt?: number | null; te: number; save?: EntrySave | null }
  ): Promise<EntrySave | null> {
    try {
      const kept = await listKeptSaves(hash);
      if (src.save && kept.some(k => k.key === src.save!.key)) return src.save;
      if (src.inputsKey) {
        const inputs = await loadRunInputs(hash, src.inputsKey);
        const raw = inputs?.context?.rawBackup;
        if (inputs && raw) {
          const k = await keepSave(hash, raw, inputs.currentTE);
          return { key: k.key, te: inputs.currentTE, backupAt: k.backupAt };
        }
      }
      const at = src.backupAt ?? 0;
      if (!(at > 0)) return null;
      const same = kept.find(k => k.backupAt === at);
      if (same) return { key: same.key, te: src.te, backupAt: same.backupAt };
      const loaded = toRaw(useInitialStateStore().rawBackup) as { approxTime?: number } | null;
      if (loaded && loaded.approxTime === at) {
        const k = await keepSave(hash, loaded, src.te);
        return { key: k.key, te: src.te, backupAt: k.backupAt };
      }
    } catch (e) {
      console.warn('chain search: could not keep the save for this entry', e);
    }
    return null;
  }

  /** Drop kept saves no saved entry names any more, or past the cap (keptSaves.ts `keptToKeep`). */
  async function pruneKept(hash: string): Promise<void> {
    try {
      const refs: { key: string; at: number }[] = [];
      for (const a of await listSavedAnswers(hash)) if (a.save) refs.push({ key: a.save.key, at: a.savedAt });
      for (const r of await listRuns(hash)) if (r.save) refs.push({ key: r.save.key, at: r.savedAt });
      keptSaves.value = await pruneKeptSaves(hash, refs);
    } catch (e) {
      console.warn('chain search: could not tidy the kept saves', e);
    }
  }

  /** Why the last "Use the save" / "Load a save file" / download did not happen, for the lists. */
  const olderSaveError = ref<string | null>(null);

  /** Put stored settings (a saved answer's `settings`) back in Your setup: what it was priced under. */
  function applyStoredSettings(st: unknown): void {
    // A saved answer's settings, not the player's: never remembered (lib/setupMemory.ts).
    muteSetupMemory(() => applyStoredSettingsNow(st));
  }
  function applyStoredSettingsNow(st: unknown): void {
    const set = settingsOf(st);
    if (!set) return;
    setFirstAscension(set.firstAscension);
    if (typeof set.deferShifts === 'boolean') deferShifts.value = set.deferShifts;
    siloTrick.value = !!set.siloTrick;
    if (set.availability) {
      scheduleEnabled.value = true;
      availableFrom.value = set.availability.fromHour;
      availableTo.value = set.availability.toHour;
      availableDays.value = [...set.availability.days];
      blockedHours.value = set.availability.blocked ? validBlocked(set.availability.blocked) : null;
      const planner = useAutoPlannerStore();
      if (set.availability.timezone && planner.timezone !== set.availability.timezone) {
        planner.timezone = set.availability.timezone;
      }
    } else {
      scheduleEnabled.value = false;
    }
    if (Array.isArray(set.timeOff)) timeOff.value = JSON.parse(JSON.stringify(set.timeOff)) as TimeOffDates[];
  }

  /**
   * Make an older save the planner's active save, the way carrying on a run does
   * (`prepareToCarryOn`): the planner is rebuilt on it, RunSaveNotice says so with "Load my latest
   * save", and Your plan, Simulate this route, Check exactly and every new search use it. Anything sent
   * from it carries that save's own moment and TE (`accountFields` reads the loaded save), so the
   * board's backup-age and what-if rules see it as it is.
   */
  const ANOTHER_ACCOUNTS_SAVE = "That save is another account's than the one loaded now, so it wasn't loaded.";
  async function loadOlderSave(
    playerId: string,
    raw: unknown,
    o: {
      from: 'entry' | 'file';
      /** A file loaded with no account on screen (`loadSaveFile`). */
      noAccount?: boolean;
      label?: string;
      te?: number;
      planStart?: number;
      fingerprint?: string;
      settings?: unknown;
    }
  ): Promise<boolean> {
    const ui = useUIStore();
    // A loaded save holding the stand-in (a downloaded file's ID) names no account to compare with (R7 red team 2).
    const loaded = toRaw(useInitialStateStore().rawBackup) as { eiUserId?: string | null } | null;
    const now = isPlaceholderId(loaded?.eiUserId) ? '' : accountOf(loaded);
    const then = accountOf(raw);
    if (now && then && now !== then) {
      olderSaveError.value = ANOTHER_ACCOUNTS_SAVE;
      return false;
    }
    try {
      // Loaded on demand, as for a carry-on: it pulls in the whole save loader.
      const { initPlanFuture } = await import('@/lib/modes/planFuture');
      await initPlanFuture(playerId, raw as never, o.from === 'file' ? 'file' : 'stored');
    } catch (e) {
      olderSaveError.value = `That save could not be loaded (${describeRunError(e)}). Load your latest save to carry on.`;
      return false;
    }
    if (o.fingerprint) applyRunSettings(o.fingerprint);
    else if (o.settings) applyStoredSettings(o.settings);
    const backupAt = (raw as { approxTime?: number }).approxTime ?? 0;
    // From that point in time: the entry's own start, else the save's own moment.
    const start = o.planStart || fingerprintPlanStart(o.fingerprint) || backupAt;
    if (start) pinPlanStart(start);
    ui.staleBackup = null;
    ui.runSaveLoaded = {
      te: o.te ?? currentTE.value,
      backupAt,
      from: o.from,
      ...(o.label ? { label: o.label } : {}),
      ...(o.noAccount ? { noAccount: true } : {}),
    };
    ownSaveBackup = toRaw(useInitialStateStore().rawBackup);
    // Banners about the previous results (a carry-on's older save, its re-check) don't apply.
    resultsFromOlderSave.value = null;
    latestRecheck.value = null;
    return true;
  }

  /**
   * "Use the save from <date> (TE N)" on a saved entry: its kept save as the active save, with the
   * settings and route start it was priced under put back.
   */
  async function useEntrySave(
    playerId: string,
    entry: { label: string; save?: EntrySave | null; planStart?: number; fingerprint?: string; settings?: unknown }
  ): Promise<boolean> {
    olderSaveError.value = null;
    if (!playerId || !entry.save) return false;
    if (busy.value || useUIStore().loading) {
      olderSaveError.value = 'A search is running or a save is loading. Try again when it is done.';
      return false;
    }
    preparing.value = true;
    try {
      const hash = await hashID(playerId);
      const raw = await loadKeptSave(hash, entry.save.key);
      if (!raw) {
        olderSaveError.value = `That save is no longer kept on ${thisDevice()}.`;
        await refreshKeptSaves(hash);
        return false;
      }
      return await loadOlderSave(playerId, raw, {
        from: 'entry',
        label: entry.label,
        te: entry.save.te,
        planStart: entry.planStart,
        fingerprint: entry.fingerprint,
        settings: entry.settings,
      });
    } finally {
      preparing.value = false;
    }
  }

  /** A saved entry's kept save as a file: the game's backup as JSON, named by TE and date, with every player ID in it
   *  replaced (lib/saveScrub.ts; "Load a save file" takes the account from the screen). */
  async function entrySaveFile(playerId: string, save: EntrySave): Promise<{ name: string; text: string } | null> {
    olderSaveError.value = null;
    const raw = await loadKeptSave(await hashID(playerId), save.key);
    if (!raw) {
      olderSaveError.value = `That save is no longer kept on ${thisDevice()}.`;
      return null;
    }
    // Only what the planner reads (Jordan, 6 Nov 2026: lib/saveKeep.ts `plannerFieldsOnly`), then, as before, the
    // device identifiers blank (R7 red team, finding 1) and the item numbers that link two downloads of one account
    // renumbered (red team P5, lib/saveScrub.ts `blankLinkingIds`).
    const kept = plannerFieldsOnly(raw);
    return { name: saveFileName(save, planTimezone()), text: scrubPlayerIds(backupText(blankLinkingIds(blankDeviceIds(kept)))) };
  }

  /**
   * "Load a save file": a downloaded save (or the game's backup as JSON) as the active save. Its account is the one
   * on screen, never the file's (lib/saveScrub.ts `idFromScreen`): a downloaded save has every player ID replaced, so
   * the save loads for that account as the original would (its own instant answer, Follow, settings). With no account
   * on screen it loads with none, the instant answer still worked out, and RunSaveNotice says what is off.
   */
  async function loadSaveFile(playerId: string, text: string): Promise<boolean> {
    olderSaveError.value = null;
    if (busy.value || useUIStore().loading) {
      olderSaveError.value = 'A search is running or a save is loading. Try again when it is done.';
      return false;
    }
    let raw: ReturnType<typeof parseSaveFile>;
    try {
      raw = parseSaveFile(text);
    } catch (e) {
      olderSaveError.value = plainError(e, 'That file could not be read as a save.');
      return false;
    }
    // The account on screen, in the form its loaded save names it (lower case or "mk2!" on screen), so the account
    // check in `loadOlderSave` compares like with like; the screen's own form when the loaded save names none (or
    // the stand-in). Every "Load a save file" (SaveFileBar.vue, wherever it shows) comes through here (R7 red team 2).
    const screen = (playerId ?? '').trim();
    const loadedId = String((toRaw(useInitialStateStore().rawBackup) as { eiUserId?: string | null } | null)?.eiUserId ?? '').trim();
    // A scrubbed file (the stand-in, or no ID) is this account's, so it takes the loaded save's own ID whenever that
    // names one, even when the screen's ID differs from it (QA's r7ids save: R7 red team 2, recheck).
    const fileId = String((raw as { eiUserId?: string | null }).eiUserId ?? '').trim();
    const scrubbed = !fileId || isPlaceholderId(fileId);
    const loadedReal = /^EI\d{16}$/i.test(loadedId.replace(/^mk2!/i, '')) && !isPlaceholderId(loadedId);
    const who = idFromScreen(raw, sameAccountId(loadedId, screen) || (screen && scrubbed && loadedReal) ? loadedId : screen);
    if (who === 'other') {
      olderSaveError.value = ANOTHER_ACCOUNTS_SAVE;
      return false;
    }
    preparing.value = true;
    try {
      // What the fetch does to every save it hands over (fetchBackup.ts); a no-op when already done.
      resolveColleggtibleContracts(raw);
      return await loadOlderSave(who === 'none' ? '' : screen, raw, { from: 'file', noAccount: who === 'none' });
    } finally {
      preparing.value = false;
    }
  }

  /** A search starting on a save the player picked (an entry's, a file's): its results say so after
   *  the latest save is loaded back (RunSaveNotice), as a carried-on run's do. */
  function pickedOlderSave(start: number): { te: number; backupAt: number; planStart: number } | null {
    const l = useUIStore().runSaveLoaded;
    return l && (l.from === 'entry' || l.from === 'file') ? { te: l.te, backupAt: l.backupAt, planStart: start } : null;
  }

  /** The saved result and any unfinished run, for the panel to show on opening. */
  async function loadDeadlineState(playerId: string): Promise<void> {
    if (!playerId || deadlineRunning.value) return;
    restoreDeadlineAccount(null);
    try {
      partitionHash = await hashID(playerId);
      const owner = await accountHash(playerId);
      runSaves.value = await listRunSaves(partitionHash);
      deadlineAll = []; // the last run's full list, which may be another account's
      // A run may have started during the awaits above: its result and account are its own.
      if (deadlineRunning.value) return;
      const loadedResult = await loadDeadlineResult(partitionHash);
      if (deadlineRunning.value) return;
      deadlineResult.value = loadedResult;
      deadlineResultOwner.value = owner;
      restoreDeadlineAccount(deadlineResult.value);
      // The header only: the offer needs the count, not a hundred thousand routes read back.
      let loaded = await loadDeadlineCheckpointHeader(partitionHash);
      // A finished run's leftover checkpoint (its result is saved and newer): not an unfinished run.
      if (loaded && checkpointFinished(loaded, deadlineResult.value)) {
        await clearDeadlineCheckpoint(partitionHash).catch(() => {});
        loaded = null;
      }
      if (deadlineRunning.value) return;
      // Another account's unfinished deadline search is not offered on this one.
      const cp = loaded && (await fromOtherAccount(partitionHash, loaded.inputsKey)) ? null : loaded;
      deadlineUnfinished.value = cp
        ? {
            spec: cp.spec,
            priced: cp.count,
            te: cp.te,
            updatedAt: cp.updatedAt,
            saveKept: !!runSaveFor(cp.inputsKey),
            submit: cp.submit ?? null,
          }
        : null;
      // Finished results whose send never landed (the page went first, or nothing sent them).
      await refreshPendingSends(partitionHash);
    } catch (e) {
      console.warn('chain search: could not read the saved deadline search', e);
    }
  }

  /**
   * Find the highest last stop reachable by `spec.deadline`, over routes of `minStops`-`maxStops`
   * stops. Uses the Insane panel's schedule, time off and machine settings like any run, and keeps
   * the save it is priced on so an interruption can carry on (`resumeDeadline`).
   */
  async function startDeadline(playerId: string, spec: DeadlineRunSpec): Promise<void> {
    if (busy.value) return;
    if (refuseUnsettledSave()) return;
    // Held until `runDeadline` takes over (it holds `preparing` over its first await, then sets `deadlineRunning`): the
    // save below is an IndexedDB write of megabytes, and a second click in that gap started a
    // second run on top of the first.
    preparing.value = true;
    try {
      await prepareDeadline(playerId, spec);
    } finally {
      preparing.value = false;
    }
    if (deadlineReady) {
      const [s, inputs, key, account] = deadlineReady;
      deadlineReady = null;
      await runDeadline(s, inputs, key, null, account);
    }
  }

  let deadlineReady: [DeadlineRunSpec, SearchInputs, string, AccountSnapshot] | null = null;
  /** The running deadline search's note, for the black box. */
  let deadlineNote: string | undefined;
  /** The deadline run's own settings from its start, kept in its result for the record. */
  let deadlineSettings: RunSettings | null = null;

  async function prepareDeadline(playerId: string, spec: DeadlineRunSpec): Promise<void> {
    deadlineReady = null;
    currentPlayerId = playerId;
    error.value = null;
    const inputs = collectInputs();
    // The account the run is priced on, taken in the same tick as its inputs: the awaits below give a
    // newer save time to land.
    const account = plainAccount(accountFields(inputs.currentTE));
    // Dated milestones are Insane's filter on routes to its target, not this search's: a milestone
    // above the last stops rejected every route ("nothing reaches any stop"), and one inside their
    // range broke the assumption that a lower last stop is always the easier one, so the halving
    // walked away from the answer. The deadline IS the date here.
    inputs.milestones = [];
    const blocking = reviewRunInputs(inputs).filter(i => i.level === 'error');
    if (blocking.length) {
      error.value = blocking[0].message;
      return;
    }
    if (!(spec.deadline > inputs.planStart)) {
      error.value = 'The date is before the route starts.';
      return;
    }
    const key = runSaveKey(inputs);
    try {
      partitionHash = partitionHash || (await hashID(playerId));
      holdSaveLock(partitionHash, key);
      await saveRunInputs(partitionHash, inputs, key);
    } catch (e) {
      console.warn('chain search: could not store the save for this deadline search', e);
    }
    // The account's own routes as starting points: the chain in the planner, and the last Insane
    // best. Every prefix of each, since a deadline route stops partway along a 490 one.
    const seeds: number[][] = [];
    for (const chain of [seedChain.value, bestChain.value]) {
      const stops = chain.filter(v => v > inputs.currentTE && v < spec.lastHi && v !== finalTE.value);
      for (let n = 1; n <= stops.length; n++) seeds.push(stops.slice(0, n));
    }
    // The worker count goes in with the run, so a carry-on on a different budget still makes the
    // same guesses in the same order and replays them all.
    const note = cleanNote(runNote.value);
    deadlineReady = [
      {
        ...spec,
        seedShapes: seeds,
        parallel: clampPoolSize(workerBudget.value),
        startedAt: Date.now(),
        ...(note ? { note } : {}),
      },
      inputs,
      key,
      account,
    ];
  }

  /** Carry on the unfinished deadline run, on the save it started with. */
  async function resumeDeadline(playerId: string): Promise<void> {
    if (busy.value) return;
    carryOnCount++;
    currentPlayerId = playerId;
    error.value = null;
    let ready: [DeadlineCheckpoint, SearchInputs, AccountSnapshot] | undefined;
    preparing.value = true; // see startDeadline: two Carry on buttons, two awaits before the run
    try {
      partitionHash = partitionHash || (await hashID(playerId));
      const cp = await loadDeadlineCheckpoint(partitionHash);
      if (!cp) return;
      runNote.value = cp.spec.note ?? '';
      carriedProvisional = stillOpen(readProvisionalRow(cp.provisional));
      carriedWatch = readWatchLinkState(cp.watch);
      if (await fromOtherAccount(partitionHash, cp.inputsKey)) {
        error.value = `This search can't carry on: ${OTHER_ACCOUNT}.`;
        return;
      }
      const inputs = await loadRunInputs(partitionHash, cp.inputsKey);
      if (!inputs) {
        error.value = `This search's save is no longer stored on ${thisDevice()}, so it can't carry on. Press Run again.`;
        return;
      }
      ready = [cp, inputs, (cp.account as AccountSnapshot | undefined) ?? accountFromStoredSave(inputs)];
    } finally {
      preparing.value = false;
      // Refused: nothing carried on, so nothing for the next fresh run to take (rel-chainsearch-1-6, as above).
      if (!ready) {
        carriedProvisional = null;
        carriedWatch = null;
      }
    }
    if (ready) {
      const [cp, inputs, account] = ready;
      ready = undefined;
      noteDeadlineCarryOn(cp);
      await runDeadline(cp.spec, inputs, cp.inputsKey, cp, account, cp.elapsedSeconds ?? 0);
    }
  }

  /** The black box's carry-on entry: by Stepping away?'s countdown or a click, from which save, on
   *  how many workers (the stopped run's, from its run mark or last beat, to this one's), and whether
   *  the watcher opened this page. Numbers only. */
  function noteDeadlineCarryOn(cp: DeadlineCheckpoint): void {
    try {
      const mark = readRunMark();
      const crashed = crashAtLoad?.last.phase === 'deadline search' ? crashAtLoad.last.workers : undefined;
      blackBoxDiag.noteCarryOn({
        kind: 'deadline search',
        carryOn: stepAwayTakeAutoCarryOn() ? 'auto' : 'click',
        workersFrom: (mark?.kind === 'deadline' && mark.workers) || crashed || null,
        workersTo: workerBudget.value,
        lastSaveAt: cp.updatedAt ?? null,
        lastSaveRoutes: checkpointCount(cp),
        ...(loadReopen ?? {}),
      });
    } catch {
      // the recorder is a nicety
    }
  }

  /**
   * The account half for a carry-on whose checkpoint predates `account`: the save's moment, TE and
   * per-virtue TE from the run's OWN stored save, the rest (inventory, research) from the loaded one,
   * as `openSavedRun` does. It used to be all live, so a carry-on after a newer save landed sent the
   * newer save's time and TE with a route priced on the older one.
   */
  function accountFromStoredSave(inputs: SearchInputs): AccountSnapshot {
    const stored = inputs.context?.rawBackup as
      | { approxTime?: number; virtue?: { eovEarned?: number[]; eggsDelivered?: number[] } }
      | undefined;
    const live = accountFields(inputs.currentTE);
    if (!stored) return plainAccount(live);
    return plainAccount({
      ...live,
      backupTime: stored.approxTime ?? null,
      backupTE: pricedTE(inputs.baseState),
      teByEgg: teByEggFor({
        perEgg: inputs.baseState.teEarned,
        eovEarned: stored.virtue?.eovEarned,
        eggsDelivered: stored.virtue?.eggsDelivered,
        te: pricedTE(inputs.baseState),
      }),
    });
  }

  async function discardDeadlineRun(playerId: string): Promise<void> {
    partitionHash = partitionHash || (await hashID(playerId));
    await clearDeadlineCheckpoint(partitionHash);
    deadlineUnfinished.value = null;
    await pruneSaves(await loadAnyCheckpoint(partitionHash));
  }

  async function runDeadline(
    spec: DeadlineRunSpec,
    inputs: SearchInputs,
    key: string,
    /** A carry-on's checkpoint: its routes are replayed, and its parts appended to. Null: a fresh run. */
    seed: Pick<
      DeadlineCheckpoint,
      'entries' | 'parts' | 'version' | 'runId' | 'partsWritten' | 'carryOns' | 'bytes' | 'count' | 'csvDelta' | 'spillBytes' | 'updatedAt'
    > | null,
    /** The account the run is priced on (see `prepareDeadline`, `resumeDeadline`). */
    accountIn?: AccountSnapshot,
    /** Seconds an earlier session of this run already spent (a carry-on), for its "took". */
    priorSeconds = 0
  ): Promise<void> {
    // This run's own account for every write it makes (code review 22 Nov 2026, rel-chainsearch-2-1): taken now, as the
    // run's prepare set it. `partitionHash` follows the account on screen, which can change mid-run.
    const runHash = partitionHash || (await hashID(currentPlayerId));
    // The last run's background work first, before the spill below is cut back under it (`settleBackground`). Busy
    // meanwhile; set back below once the run's own spill is open.
    if (backgroundBusy()) {
      preparing.value = true;
      await settleBackground();
    }
    const seedCount = seed ? checkpointCount(seed) : 0;
    // For the diagnostics: when the run began (across carry-ons), how often it was carried on, its checkpoint.
    deadlineRunPrior = priorSeconds;
    deadlineRunStartedAt = spec.startedAt ?? Date.now();
    deadlineRunCarryOns = seed ? (seed.carryOns ?? 0) + 1 : 0;
    deadlineCheckpointSize = { routes: seedCount, bytes: seed?.bytes ?? 0 };
    deadlineLastSave = seed ? { at: seed.updatedAt, routes: seedCount } : null;
    // The leg spill cut back to the checkpoint's length (a fresh run: emptied). Bounded (spec-stuck3): a spill that never
    // answers leaves no run rather than a page waiting for good.
    const startLimit = runStorageLimit('opening the search detail file');
    // Busy across this await (code review 22 Nov 2026, rel-chainsearch-2-6): `deadlineRunning` is set only after it,
    // and the step-away carry-on or a click in the other box could start a second run in the gap. Not by setting
    // `deadlineRunning` sooner: the run watcher would fire before the run takes its carried phone link.
    preparing.value = true;
    try {
      await startLimit.within(restoreLegSpill('deadline', seed ? seed.spillBytes : 0));
    } catch {
      preparing.value = false;
      return abandonRunStart('deadline');
    } finally {
      startLimit.done();
    }
    // Until its result is saved, a run that ends is a run that failed (search/stepAway.ts `failed`).
    runEnd = 'failed';
    deadlineRunning.value = true;
    preparing.value = false;
    // The first ascension as these inputs price it: a carry-on's stored inputs keep their own.
    deadlineSettings = { ...snapshotSettings(), firstAscension: readFirstAscension(inputs) };
    // Held locally as well: the result and the checkpoint take THIS, whatever touches the shared one.
    const account = accountIn ?? plainAccount(accountFields(inputs.currentTE));
    deadlineAccount = account;
    deadlineBackup = inputs.context?.rawBackup ?? getSimulationContext().rawBackup ?? null;
    deadlineNote = spec.note;
    // A carry-on keeps its run's best so far on the board to replace; a fresh run has none.
    setProvisional('deadline', takeCarriedProvisional());
    takeCarriedWatch();
    deadlineRunDeadline.value = spec.deadline;
    // What this run looks at (search/searched.ts), read off its own spec: Nearby routes' boxes are made
    // for it (around the instant answer, or widened round by round), so this is the round's own.
    const searched = searchedText(
      deadlineSearched({
        bandSets: spec.bandSets,
        bands: spec.bands,
        instantSets: spec.instantSets,
        lastLo: Math.max(Math.floor(inputs.currentTE) + 1, spec.lastLo ?? 0),
        lastHi: spec.lastHi,
        ceiling: spec.extend ? Math.max(spec.lastHi, MAX_LAST_STOP) : spec.lastHi,
        step: spec.step,
        minStops: spec.minStops,
        maxStops: spec.maxStops,
      })
    );
    deadlineRunPlan.value = { planStart: inputs.planStart, firstAscension: deadlineSettings.firstAscension ?? 'auto' };
    deadlineRun = {
      deadline: spec.deadline,
      planStart: inputs.planStart,
      te: inputs.currentTE,
      ...(spec.note ? { note: spec.note } : {}),
      ...(deadlineSettings ? { settings: deadlineSettings } : {}),
      account: account as DeadlineAccount,
      ...(spec.simple ? { simple: true } : {}),
      ...(spec.simple && levelOf(spec.level) ? { level: spec.level } : {}),
      ...(searched ? { searched } : {}),
      priced: 0,
    };
    deadlineRunCsv = {
      routes: () => [],
      all: null,
      ceiling: spec.extend ? Math.max(spec.lastHi, MAX_LAST_STOP) : spec.lastHi,
    };
    deadlineEstimate.value = Math.max(0, Math.floor(spec.estimate ?? 0));
    deadlineStop = false;
    deadlineResult.value = null;
    deadlineCostKept = null;
    // The run (and its result) is the account it was started on (`startDeadline`, `resumeDeadline`).
    deadlineResultOwner.value = accountHashNow(currentPlayerId);
    if (!deadlineResultOwner.value) {
      const runFor = currentPlayerId;
      void accountHash(runFor).then(h => {
        if (deadlineRunning.value && currentPlayerId === runFor) deadlineResultOwner.value = h;
      });
    }
    deadlineUnfinished.value = null;
    deadlineSavedAt = 0;
    deadlineProgress.value = {
      stage: seedCount ? `carrying on: replaying ${seedCount.toLocaleString()} routes` : 'starting workers',
      priced: 0,
      best: null,
      open: 0,
      shapes: 0,
      top: [],
    };
    deadlineStartedAt.value = Date.now();
    deadlineInBatch.value = 0;
    deadlineLegSims.value = 0;
    deadlineLegSamples.value = [];
    deadlineReplayed.value = 0;
    deadlineLaterLegs = { legs: 0, routes: 0, lastLegs: 0, lastRoutes: 0 };
    deadlineLaterPerRoute.value = 0;
    deadlineRunSimple.value = !!spec.simple;
    deadlineLegPlan.value = spec.legPlan ?? null;
    deadlineSets.value = spec.legPlan?.sets ?? spec.sets ?? 0;
    // The run timeline (search/runTimeline.ts): the estimate it starts with, for "Also send diagnostics".
    runTimeline.beginTimeline({
      runId: deadlineRunStartedAt,
      deadline: spec.deadline,
      carryOn: !!seed,
      estimate: spec.legPlan
        ? {
            seconds: spec.legPlan.seconds,
            ...(spec.legPlan.workers ? { workers: spec.legPlan.workers } : {}),
            legs: spec.legPlan.legs,
            routes: spec.legPlan.routes,
            secondsPerLeg: spec.legPlan.workerSecondsPerLeg,
            source: deadlineWorkerSeconds.value > 0 ? 'machine' : 'board',
          }
        : null,
    });
    // The page before this one died under the run (the black box's open beat): into the timeline,
    // with how this page was opened (Safari reloads a page it lost; the watcher opens a new tab).
    if (seed && crashAtLoad && !crashNoted && crashAtLoad.last.phase === 'deadline search') {
      crashNoted = true;
      const c = crashAtLoad.last;
      runTimeline.noteFault({
        at: c.at,
        kind: 'page',
        workers: c.workers ?? null,
        hidden: c.hidden,
        heapMB: c.heapMB ?? null,
        memo: c.workersMemoEntries ?? null,
        pct: null,
        message: `${(c.detail ?? '').slice(0, 60)}; ${c.pageClosed ? 'closed' : 'died'}; next load ${blackBox.navigationType()}`,
      });
    }
    deadlineAll = [];
    deadlineAllPriced = null;
    deadlineKept = 0;
    // The CSV so far in deltas (search/csvDelta.ts): a carry-on goes on from where its sends got to.
    deadlineDelta = readDeltaState(seed?.csvDelta) ?? freshDeltaState();
    holdRunLock();
    void holdScreenLock();
    // The same hidden-tab tracking the other runs have: without it "When this tab is in the
    // background" never slowed a deadline run, and the screen lock was not taken back on return.
    document.addEventListener('visibilitychange', onVisibilityChange);
    tabHidden.value = document.visibilityState === 'hidden';
    noteRunStart('deadline search', inputs.currentTE, { deadline: spec.deadline, sets: deadlineSets.value });
    let pool: ChainSearchPool | null = null;
    let replayed: ReturnType<typeof replayingEvaluator> | null = null;
    /**
     * The checkpoint, written a PART at a time (search/deadlineStore.ts `appendDeadlineCheckpoint`):
     * each write holds only the routes priced since the last, plus a small header. A carry-on appends
     * to its own checkpoint's parts; a fresh run (or a carry-on from an older, one-record checkpoint)
     * starts its own, and its first write deletes what was there. Writes go one after another, never
     * two at once, and none after `closed` (the result is saved): a write still in flight when the run
     * finished used to be able to land after the clear, leaving a finished run offered as unfinished.
     */
    const writer = checkpointWriter(seed);
    // The end's storage, bounded (spec-stuck3): the result, the last checkpoint and its spill, before deadlineRunning
    // is cleared. One limit for the end, started at its first wait.
    let endLimit: StorageLimit | null = null;
    const atEnd = <T>(p: Promise<T>): Promise<T> => (endLimit ??= runStorageLimit("saving the search's end")).within(p);
    let written: Promise<void> = Promise.resolve();
    let closed = false;
    const checkpoint = (replay: ReturnType<typeof replayingEvaluator>, force = false): Promise<void> => {
      const now = Date.now();
      if (closed || (!force && now - deadlineSavedAt < 30_000)) return written;
      deadlineSavedAt = now;
      const part = replay.drain();
      const bytes = deadlineCheckpointSize.bytes + partBytes(part);
      const header = {
        spec,
        inputsKey: key,
        planStart: inputs.planStart,
        te: inputs.currentTE,
        count: replay.count(),
        carryOns: deadlineRunCarryOns,
        bytes,
        updatedAt: now,
        elapsedSeconds:
          priorSeconds + Math.max(0, (now - deadlineStartedAt.value) / 1000 - (pool?.suspendedSeconds ?? 0)),
        account: account as DeadlineAccount,
        ...(provisionalRows.value.deadline ? { provisional: { ...provisionalRows.value.deadline } } : {}),
        ...(currentWatchLink() ? { watch: currentWatchLink()! } : {}),
        ...(deadlineSubmitIntent() ? { submit: deadlineSubmitIntent()! } : {}),
        ...(deadlineDelta ? { csvDelta: { ...deadlineDelta } } : {}),
      };
      written = written.then(async () => {
        if (closed) return;
        try {
          // The spill made durable first, so the checkpoint never claims more than is on disk.
          const spillBytes = legSpills.deadline ? await legSpills.deadline.commit() : undefined;
          await appendDeadlineCheckpoint(
            runHash,
            writer,
            spillBytes === undefined ? header : { ...header, spillBytes },
            part
          );
          deadlineCheckpointSize = { routes: header.count, bytes };
          deadlineLastSave = { at: header.updatedAt, routes: header.count };
        } catch (e) {
          // Kept for the next write rather than lost.
          replay.undrain(part);
          console.warn('chain search: could not save the deadline search', e);
        }
      });
      return written;
    };
    try {
      pool = await createChainSearchPool(inputs, { size: workerBudget.value, onFault: f => noteWorkerFault(f, true) });
      deadlinePool = pool;
      if (targetWorkers.value < workerBudget.value) pool.resize(targetWorkers.value);
      // The worker clock (the other runs have had it all along): seconds per leg is recorded at the
      // run's time-weighted worker count, not whatever the slider said at the end.
      deadlineWorkersInPool.value = pool.size;
      startDeadlineWorkerClock();
      // The integrity check, as Fastest's Start has it: By a date relied on Fastest's panel having
      // measured it, so with Fastest never opened a stalled account ran without a word.
      const startingStage = deadlineProgress.value!.stage;
      deadlineProgress.value = { ...deadlineProgress.value!, stage: 'checking this account can build' };
      if ((await gateIntegrity(pool)) === 'block') return void (runEnd = 'stopped');
      deadlineProgress.value = { ...deadlineProgress.value!, stage: startingStage };
      const workers = pool;
      // Who prices which route (search/stickyDealer.ts): evenly, and each set back to the worker that
      // has its early legs in memory. One dealer for the run, so it remembers across rounds.
      const dealer = createStickyDealer();
      // ...and a memo big enough to keep them there from one round to the next, without each route's
      // own last leg, which nothing reads again (deadlineEstimate.ts `deadlineMemoCapacity`). Only how
      // much the workers remember, never what a route comes to.
      const memo = { keepLast: false, capacity: deadlineMemoFor(spec, inputs.currentTE) };
      const replay = replayingEvaluator(
        async (chains, onResult) => {
          // Many sets: dealt evenly and stickily, a few routes at a time per worker, streamed back.
          // A handful, each with several guesses at its last stop (deadline.ts `parallel`): every
          // guess on its own worker, or one worker gets them all and the rest wait.
          const shapes = new Set(chains.map(c => c.slice(0, -1).join(','))).size;
          const dealt = shapes >= workers.size;
          // This batch's routes that came straight back from the checkpoint (a carry-on): in the count
          // now, not only once the whole batch is back. A round is one batch, so a carry-on's bar used to
          // drop to the routes of the rounds before it (13 Nov 2026: "104 of ~1,540" after "done 293").
          const replayedNow = replay.replayed();
          const head = Math.max(0, replayedNow - deadlineReplayed.value);
          deadlineReplayed.value = replayedNow;
          deadlineInBatch.value = head;
          const r = dealt
            ? await workers.evaluate(chains, done => (deadlineInBatch.value = head + done), {
                workerOf: (cs, n) => dealer.deal(cs, n),
                onResult: (c, res) => {
                  onResult?.(c, res);
                  // A checkpoint inside a long batch too (at most every 30 s, as before).
                  void checkpoint(replay);
                },
                onLegs: n => (deadlineLegSims.value += n),
                shouldStop: () => deadlineStop,
                memo,
              })
            : await workers.evaluate(chains, done => (deadlineInBatch.value = head + done), { spreadOut: true, memo });
          if (!dealt) deadlineLegSims.value += r.legSims;
          deadlineInBatch.value = 0;
          return r.results;
        },
        seed?.entries ?? [],
        () => deadlineStop,
        // A parted checkpoint already holds its routes; an older one-record checkpoint's go into this
        // run's first part, which migrates it.
        { parts: seed?.parts, seedSaved: !writer.fresh }
      );
      replayed = replay;
      // The replay holds its own compact copy now: let the loaded checkpoint's go.
      if (seed) {
        seed.entries = [];
        seed.parts = [];
      }
      const out = await runDeadlineSearch(
        {
          currentTE: inputs.currentTE,
          planStart: inputs.planStart,
          deadline: spec.deadline,
          minStops: spec.minStops,
          maxStops: spec.maxStops,
          lastLo: Math.max(Math.floor(inputs.currentTE) + 1, spec.lastLo ?? 0),
          lastHi: spec.lastHi,
          step: spec.step,
          ...(spec.maxShapes ? { maxShapes: spec.maxShapes } : {}),
          seedShapes: spec.seedShapes ?? [],
          parallel: spec.parallel ?? 1,
          ...(spec.extend ? { extend: true } : {}),
          // The no-instant-answer quick scan (search/autoWiden.ts): the coarse pass only.
          ...(spec.refine === false ? { refine: false } : {}),
          ...(spec.bands?.length ? { bands: spec.bands } : {}),
          ...(spec.bandSets?.length ? { bandSets: runBandSets(spec) } : {}),
        },
        {
          evaluate: async (chains, onResult) => {
            const r = await replay.evaluate(chains, onResult);
            // Counted once the batch is back, with the routes priced it reports next.
            deadlineReplayed.value = replay.replayed();
            void checkpoint(replay);
            return r;
          },
          onProgress: p => {
            deadlineProgress.value = p;
            if (legSpills.deadline) {
              legSpills.deadline.flush();
              legSpillInfo.value = legSpillStatus('deadline');
            }
            noteLegSample();
            noteLaterLegs();
          },
          shouldStop: () => deadlineStop,
          // For a progress send's CSV so far: ranked only when one is sent.
          routesSoFar: get => {
            if (deadlineRunCsv) deadlineRunCsv.routes = get;
          },
          // ...and every route priced so far, one summary line each.
          pricedSoFar: all => {
            if (deadlineRunCsv) deadlineRunCsv.all = all;
          },
          // ...and its legs to the spill, for the full download (search/legSpill.ts).
          onPriced: (k, legs) => legSpills.deadline?.put(k, legs),
        }
      );
      // A carry-on's routes replayed from the checkpoint came back with four numbers a leg: the ones
      // anyone reads again (the panel's top, each stop count's best, the board row) are priced again
      // for their peak delivery, starts, shifts and leg-1 rival before anything is saved or sent.
      // A run stopped by hand wants its answer now: its top ten, not fifty.
      if (seedCount) {
        deadlineProgress.value = { ...deadlineProgress.value!, stage: "filling in the best routes' ascensions" };
        const top = out.routes.slice(0, out.stoppedEarly ? 10 : REPRICE_TOP_ROUTES);
        await repriceReplayedRoutes([...top, ...out.byStops.values()], chains =>
          workers.evaluate(chains, undefined, { spreadOut: true, memo }).then(r => {
            deadlineLegSims.value += r.legSims;
            return r.results;
          })
        );
      }
      // What the CSV needs and no more: legs for the routes it writes them for, and the compact list
      // of every route priced. The other sets' best routes (tens of thousands, each with its legs)
      // are let go before the end-of-run send builds anything (the 9 Oct crash).
      deadlineKept = out.routes.length;
      deadlineAll = out.routes.slice(0, DEADLINE_LEG_ROUTES);
      deadlineAllPriced = out.all ?? null;
      if (!out.stoppedEarly && spec.bandSets?.length)
        noteDeadlineRatio(deadlineProgress.value?.learn, spaceShapeKey(spec.bandSets));
      // Its own speed, for the next estimate: the legs this run simulated (replayed routes cost none),
      // over the time it ran less any time the page was suspended, at its time-weighted worker count.
      const endedAt = Date.now();
      bankDeadlineWorkerTime(endedAt);
      // Less the page's own gaps too (search/runTimeline.ts: over 2 minutes without a tick, the
      // computer asleep or the tab frozen), where the pool's watchdog did not see a suspension.
      const timeline = runTimeline.readTimeline();
      const suspended = pool?.suspendedSeconds ?? 0;
      const gaps = runTimeline.gapSecondsSince(timeline, deadlineStartedAt.value);
      const sessionSeconds = Math.max(1, (endedAt - deadlineStartedAt.value) / 1000 - Math.max(suspended, gaps));
      const avgWorkers = timeWeightedWorkers(
        deadlineWorkerMs.value,
        deadlineWorkersChangedAt.value,
        deadlineWorkersInPool.value,
        deadlineStartedAt.value,
        endedAt
      );
      noteDeadlineSpeed(deadlineLegSims.value, sessionSeconds, avgWorkers, runTimeline.hiddenShare(timeline));
      runTimeline.updateTimeline(t =>
        runTimeline.finishTimeline(t, {
          now: endedAt,
          activeSeconds: priorSeconds + sessionSeconds,
          routes: out.priced,
          legs: deadlineLegSims.value,
          how: out.stoppedEarly ? 'stopped' : 'done',
        })
      );
      // The "one more TE" hint's cost, from this run's own routes (search/oneMoreTE.ts).
      const lastTECost = lastTECostFrom(out.all, out.routes[0]);
      deadlineResult.value = {
        routes: out.routes.slice(0, 50),
        byStops: [...out.byStops.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r),
        deadline: spec.deadline,
        planStart: inputs.planStart,
        te: inputs.currentTE,
        step: out.step,
        shapes: out.shapes,
        priced: out.priced,
        stoppedEarly: out.stoppedEarly,
        lastHi: spec.lastHi,
        ceiling: spec.extend ? Math.max(spec.lastHi, MAX_LAST_STOP) : spec.lastHi,
        ...(spec.note ? { note: spec.note } : {}),
        ...(deadlineSettings ? { settings: deadlineSettings } : {}),
        account: account as DeadlineAccount,
        inputsKey: key,
        backupAt: account.backupTime ?? null,
        backupTE: account.backupTE ?? null,
        ...(spec.bandSets?.length ? { bandSets: spec.bandSets } : {}),
        ...(spec.instantSets?.length ? { instantSets: spec.instantSets } : {}),
        ...(spec.simple ? { simple: true } : {}),
        ...(spec.simple && levelOf(spec.level) ? { level: spec.level } : {}),
        legSims: deadlineLegSims.value,
        elapsedSeconds: priorSeconds + Math.max(0, sessionSeconds),
        ...(avgWorkers > 0 ? { workers: Math.max(1, Math.round(avgWorkers)) } : {}),
        ...(priorSeconds > 0 || seedCount ? { carriedOn: true } : {}),
        lastLo: Math.max(Math.floor(inputs.currentTE) + 1, spec.lastLo ?? 0),
        ...(lastTECost ? { lastTECost } : {}),
        ...(spec.fallback ? { fallback: { ...spec.fallback } } : {}),
        ...(searched ? { searched } : {}),
        at: Date.now(),
      };
      deadlineAccount = account;
      deadlineCostKept = {
        at: deadlineResult.value.at,
        cost: deadlineRunCost({
          sessionSeconds: sessionSeconds + Math.max(suspended, gaps),
          suspendedSeconds: Math.max(suspended, gaps),
          priced: out.priced,
          replayed: deadlineReplayed.value,
          workers: avgWorkers,
          cores: typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : null,
        }),
      };
      let saved = false;
      try {
        await atEnd(saveDeadlineResult(runHash, deadlineResult.value));
        saved = true;
      } catch (e) {
        console.warn('chain search: could not save the deadline result', e);
      }
      // The workers are done with: their memory back before anything else (the end-of-run send
      // builds its CSV next, and 19 workers' heaps share the browser's cage with this page).
      pool.terminate();
      // Kept for sending until it is sent or dismissed, payload and CSV and all, so neither a crash
      // nor a reload can lose it (search/pendingSends.ts). A send waits for this, then uses it.
      if (saved && out.routes.length) void keepFinishedResult('deadline', runHash);
      if (out.stoppedEarly) {
        try {
          await atEnd(checkpoint(replay, true));
          runSaves.value = await atEnd(listRunSaves(runHash));
        } catch (e) {
          console.warn('chain search: could not save the deadline search', e);
        }
        deadlineUnfinished.value = {
          spec,
          priced: replay.count(),
          te: inputs.currentTE,
          updatedAt: Date.now(),
          saveKept: !!runSaveFor(key),
          submit: deadlineSubmitIntent(),
        };
        runEnd = saved ? 'stopped' : 'failed';
      } else if (saved) {
        // Finished and saved: no checkpoint write may land after this, and the one left is cleared.
        closed = true;
        await atEnd(written).catch(() => {});
        try {
          await atEnd(clearDeadlineCheckpoint(runHash));
        } catch (e) {
          // `loadDeadlineState` still knows a finished run's leftover checkpoint (`checkpointFinished`).
          console.warn('chain search: could not clear the deadline checkpoint', e);
        }
        runEnd = 'finished';
      } else {
        // Not saved: keep the checkpoint, so a carry-on replays to the same answer and saves it.
        await atEnd(checkpoint(replay, true)).catch(() => {});
      }
    } catch (e) {
      // A crashed worker or a stall: keep what was priced and offer the carry-on now. The error text
      // says anything priced is saved -- true only if this writes it, and the box is what uses it
      // (Start begins afresh).
      pool?.terminate();
      if (replayed && replayed.count()) {
        await atEnd(checkpoint(replayed, true)).catch(() => {});
        try {
          runSaves.value = await atEnd(listRunSaves(runHash));
        } catch {
          // the box still shows; it just can't say whether the save is kept
        }
        deadlineUnfinished.value = {
          spec,
          priced: replayed.count(),
          te: inputs.currentTE,
          updatedAt: Date.now(),
          saveKept: !!runSaveFor(key),
          submit: deadlineSubmitIntent(),
        };
      }
      error.value = describeRunError(e);
      runTimeline.noteFault({
        at: Date.now(),
        kind: 'failed',
        workers: pool?.size ?? null,
        hidden: typeof document !== 'undefined' && document.visibilityState === 'hidden',
        heapMB: lastBeat?.heapMB ?? null,
        memo: lastBeat?.workersMemoEntries ?? null,
        pct: deadlineProgressPercent.value,
        message: e instanceof Error ? e.message : String(e),
      });
    } finally {
      (endLimit as StorageLimit | null)?.done();
      pool?.terminate();
      deadlinePool = null;
      replayed = null;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      dropRunLock();
      dropScreenLock();
      deadlineRunCsv = null;
      deadlineDelta = null;
      // A run that sends its result when it ends: hold the instant answer's workers off (and keep
      // them asleep) until that send is done, rather than let them wake for the moment between.
      if (
        runEnd !== 'failed' &&
        (submitsWhenDone.value || !!bestSoFar.value?.consent || !!provisionalRows.value.deadline)
      )
        beginResultSend();
      deadlineRunning.value = false;
    }
  }

  /**
   * What one LEG of a deadline run costs a worker, in seconds, measured on this machine by the last
   * deadline run that simulated enough legs to tell (remembered in this browser). The panel's
   * estimate starts from it. Counted in legs, not routes: a set's first route simulates its early
   * legs and every later one only its last, so a cost per route measured early in a run was the wrong
   * cost for the rest of it (deadlineEstimate.ts, "Counted in legs"). Recorded at the run's
   * time-weighted worker count (the slider stays live), from the time it ran less any suspension.
   * The old per-route figure (`aap.deadlineWorkerSeconds`) is not read: it is a different unit.
   */
  const DEADLINE_SPEED_KEY = 'aap.deadlineWorkerSecondsPerLeg';
  const deadlineWorkerSeconds = ref(
    (() => {
      try {
        const n = Number(localStorage.getItem(DEADLINE_SPEED_KEY));
        return Number.isFinite(n) && n > 0 ? n : 0;
      } catch {
        return 0;
      }
    })()
  );
  function noteDeadlineSpeed(legs: number, seconds: number, workers: number, hidden: number | null = null): void {
    if (legs < 50 || !(seconds > 0) || !(workers > 0)) return;
    const measured = (seconds * workers) / contention(workers) / legs;
    // Blended in by legs simulated, and not at all from a run spent mostly hidden (deadlineEstimate.ts
    // `nextWorkerSecondsPerLeg`): a 7-minute run used to set the speed a 42-hour run was estimated at.
    const ws = nextWorkerSecondsPerLeg({ previous: deadlineWorkerSeconds.value, measured, legs, hidden });
    if (!Number.isFinite(ws) || ws <= 0 || ws === deadlineWorkerSeconds.value) return;
    deadlineWorkerSeconds.value = ws;
    try {
      localStorage.setItem(DEADLINE_SPEED_KEY, String(ws));
    } catch {
      // a nicety
    }
  }

  /** When the current deadline run started, and routes finished inside the batch in flight. */
  const deadlineStartedAt = ref(0);
  /** The panel's estimate of routes to price (spec.estimate), for progress shown off its screen. */
  const deadlineEstimate = ref(0);
  const deadlineInBatch = ref(0);
  /** Legs the workers have simulated this session (pool `legSims`; replayed routes cost none). */
  const deadlineLegSims = ref(0);
  /** The run's own plan in legs (spec.legPlan), null for a run started without one. */
  const deadlineLegPlan = ref<import('@/search/deadlineStore').DeadlineLegPlan | null>(null);
  /** Sets of early stops in the run, for counting its legs when it has no plan. */
  const deadlineSets = ref(0);
  /** `[unix ms, real legs simulated this session]`, at most one every 5 s, for the live rate
   *  (deadlineEstimate.ts `liveLegRate`, `addLegSample`). Real legs, from the workers: what a route
   *  really costs (the memo, the first round's early legs) is in them, and a carried-on run's replayed
   *  routes are not, so its rate is "measuring…" until the workers have done real work. */
  const deadlineLegSamples = ref<[number, number][]>([]);
  /** Routes this run replayed from a checkpoint (a carry-on): priced, but at no cost. */
  const deadlineReplayed = ref(0);
  /** Real legs and fresh routes since the first round ended, for the legs a later route really costs
   *  (`deadlineLaterPerRoute`). Halved as they grow, so the figure follows the run as sets finish. */
  let deadlineLaterLegs = { legs: 0, routes: 0, lastLegs: 0, lastRoutes: 0 };
  /** Measured real legs per route after the first round; 0 until enough of them. */
  const deadlineLaterPerRoute = ref(0);
  /** The running (or last) date search came from By a date's Simple mode (`DeadlineRunSpec.simple`). */
  const deadlineRunSimple = ref(false);

  /**
   * The memo capacity each worker keeps in a By a date run, for a pool of `workers`: the run's sets
   * and the first round's legs with sharing (deadlineEstimate.ts `deadlineMemoCapacity`). Worked out
   * once per worker count (the slider stays live).
   */
  function deadlineMemoFor(spec: DeadlineRunSpec, currentTE: number): (workers: number) => number {
    const bandSets = runBandSets(spec);
    const sets = bandSets?.length
      ? spaceSets(
          bandSets.map(b => ({ asc: b.length + 1, bands: b })),
          currentTE,
          spec.lastHi
        )
      : null;
    const count = sets ? sets.length : (spec.legPlan?.sets ?? spec.sets ?? 0);
    const byWorkers = new Map<number, number>();
    return workers => {
      let n = byWorkers.get(workers);
      if (n === undefined) {
        const firstLegs = sets ? firstRouteLegs(sets, workers) : (spec.legPlan?.firstLegs ?? 2 * count);
        n = deadlineMemoCapacity({ sets: count, firstLegs, workers });
        byWorkers.set(workers, n);
      }
      return n;
    };
  }

  /**
   * The estimate now: the first guess until enough sets have been tried, then worked out from where
   * each set's search stands (deadlineEstimate.ts). Counted on the routes priced as of the search's
   * last report, which is when its sets were counted; never below priced + in flight + a route for
   * every set still open.
   */
  const deadlineEstimateNow = computed(() =>
    estimateRoutes(deadlineProgress.value?.priced ?? 0, deadlineEstimate.value, deadlineProgress.value?.learn)
  );
  /**
   * ONE route total for the run, for the panel's count and bar, the cross-tab bar and the time left,
   * so the three cannot disagree. 0 when there is no estimate. Never below the routes already done,
   * and, before the search reports its sets, a route for every set still open on top.
   */
  const deadlineRoutesTotal = computed(() => {
    const p = deadlineProgress.value;
    const est = deadlineEstimateNow.value.total;
    if (!est) return 0;
    const done = (p?.priced ?? 0) + deadlineInBatch.value;
    return Math.max(est, done + (p?.learn ? 0 : Math.max(0, p?.open ?? 0)));
  });
  /** The run's sets and first-round legs: its plan's, else one leg a route (a run with no plan). */
  function legShape(): { sets: number; firstLegs: number } {
    const plan = deadlineLegPlan.value;
    if (plan && plan.sets > 0) return { sets: plan.sets, firstLegs: plan.firstLegs };
    const sets = deadlineProgress.value?.learn?.sets || deadlineSets.value || 1;
    return { sets, firstLegs: sets };
  }
  function noteLegSample(): void {
    const next = addLegSample(deadlineLegSamples.value, Date.now(), deadlineLegSims.value);
    if (next !== deadlineLegSamples.value) deadlineLegSamples.value = next;
  }
  /** Fresh routes (not replayed) priced so far this session. */
  function freshRoutes(): number {
    return Math.max(0, (deadlineProgress.value?.priced ?? 0) + deadlineInBatch.value - deadlineReplayed.value);
  }
  /** Count real legs against fresh routes once every set has had its first route (after round 1). */
  function noteLaterLegs(): void {
    const c = deadlineLaterLegs;
    const legs = deadlineLegSims.value;
    const routes = freshRoutes();
    const dl = legs - c.lastLegs;
    const dr = routes - c.lastRoutes;
    c.lastLegs = legs;
    c.lastRoutes = routes;
    const l = deadlineProgress.value?.learn;
    if (!l || !((l.round ?? 0) >= 1) || (l.untouched ?? 1) > 0 || dl < 0 || dr <= 0) return;
    c.legs += dl;
    c.routes += dr;
    if (c.routes > 8000) {
      c.legs /= 2;
      c.routes /= 2;
    }
    if (c.routes >= 200) deadlineLaterPerRoute.value = Math.max(1, c.legs / c.routes);
  }
  /**
   * ONE estimate of time, for the panel's box, its progress line, the cross-tab bar and the command
   * line, in REAL legs (what the workers simulate, the steady unit): the routes left of the shared
   * total (`deadlineRoutesTotal`), a set's first route at the first round's legs and every later one
   * at the legs a later route has really cost this run (the plan's figure until it has measured it),
   * over the real legs a second of the last 12 minutes (deadlineEstimate.ts `liveLegRate`: the planned
   * rate, `measuring`, until the workers have done real work; then blended toward the measured one
   * over its first 2 minutes). `firstGuess` is the run's own estimate at its start.
   */
  const deadlineTimeLeft = computed<{
    seconds: number;
    legsLeft: number;
    firstGuess: number | null;
    /** The workers the first guess was for (the panel's budget then), and the workers running now:
     *  a run hidden onto fewer workers took 3x its first guess (Safari, 10 Oct). */
    firstGuessWorkers: number | null;
    workersNow: number;
    measuring: boolean;
  } | null>(() => {
    if (!deadlineRunning.value) return null;
    const total = deadlineRoutesTotal.value;
    if (!total) return null;
    const p = deadlineProgress.value;
    const done = (p?.priced ?? 0) + deadlineInBatch.value;
    const { sets, firstLegs } = legShape();
    const plan = deadlineLegPlan.value;
    // Sets with no route priced yet: from the search once it reports them (less the routes of the batch
    // in flight, which in the first round are those sets' first ones), else every set past those done.
    const untouched =
      p?.learn?.untouched !== undefined
        ? Math.max(0, p.learn.untouched - deadlineInBatch.value)
        : Math.max(0, sets - done);
    const laterLegs =
      deadlineLaterPerRoute.value ||
      plan?.laterLegs ||
      laterRouteLegs({ sets, firstLegs, workers: Math.max(1, deadlineWorkersInPool.value) });
    const left = legsLeft({ routesLeft: total - done, untouched, sets, firstLegs, laterLegs });
    const samples = deadlineLegSamples.value;
    const at = samples.length ? samples[samples.length - 1][0] : Date.now();
    const w = Math.max(1, deadlineWorkersInPool.value);
    const planned = plan && plan.workerSecondsPerLeg > 0 ? w / (plan.workerSecondsPerLeg * contention(w)) : null;
    const { rate, measuring } = liveLegRate(samples, at, planned);
    if (!rate) return null;
    return {
      seconds: left / rate,
      legsLeft: left,
      firstGuess: plan ? plan.seconds : null,
      firstGuessWorkers: plan?.workers ?? null,
      workersNow: w,
      measuring,
    };
  });
  /** The run's progress, 0-100, for the panel's bar and the cross-tab bar (deadlineEstimate.ts
   *  `deadlinePercent`): never full while there is real time left. Null without a total. */
  const deadlineProgressPercent = computed<number | null>(() => {
    const total = deadlineRoutesTotal.value;
    if (!total) return null;
    const p = deadlineProgress.value;
    return deadlinePercent((p?.priced ?? 0) + deadlineInBatch.value, total, deadlineTimeLeft.value?.seconds ?? null);
  });
  /**
   * Routes per set the last finished space run needed, remembered per SPACE SHAPE (ascension counts,
   * each box's width and step: deadlineEstimate.ts `spaceShapeKey`) for the next run on a space like
   * it. It used to be one figure for every space, so a run on wide boxes set the guess for narrow ones.
   */
  const DEADLINE_RATIO_KEY = 'aap.deadlineRoutesPerSetByShape';
  const deadlineRoutesPerSetByShape = ref<Record<string, number>>(
    (() => {
      // Garbage falls back to none and keeps a `.bad` copy (safeStorage.ts).
      const raw = readStoredJson(DEADLINE_RATIO_KEY, () => ({}), isPlainRecord);
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(raw)) if (usableRatio(v)) out[k] = usableRatio(v);
      return out;
    })()
  );
  /** The remembered routes per set for a space of this shape, or 0. */
  function deadlineRoutesPerSet(bandSets: number[][][]): number {
    return deadlineRoutesPerSetByShape.value[spaceShapeKey(bandSets)] ?? 0;
  }
  function noteDeadlineRatio(learn: SetsLearned | undefined, shapeKey: string): void {
    if (!learn || learn.sets < 200 || learn.finishedSets < learn.sets) return;
    const r = usableRatio(learn.finishedRoutes / learn.sets);
    if (!r) return;
    // The latest 20 shapes.
    const next = { ...deadlineRoutesPerSetByShape.value };
    delete next[shapeKey];
    next[shapeKey] = r;
    const keys = Object.keys(next);
    for (const k of keys.slice(0, Math.max(0, keys.length - 20))) delete next[k];
    deadlineRoutesPerSetByShape.value = next;
    try {
      localStorage.setItem(DEADLINE_RATIO_KEY, JSON.stringify(next));
    } catch {
      // a nicety
    }
  }
  /** The routes the last run's CSV writes legs for (each set's best, top `DEADLINE_LEG_ROUTES`).
   *  Not persisted: large. */
  let deadlineAll: DeadlineRoute[] = [];
  /** How many sets' best routes the last run kept, before the trim to `deadlineAll`. */
  let deadlineKept = 0;
  /** Every route the last run priced, compactly, for the CSV's summary lines. Not persisted. */
  let deadlineAllPriced: PricedRoutes | null = null;

  /** The last deadline run as CSV text. Tests and small files only: a send or a download streams it
   *  (`deadlineCsvChunksNow`), never one big string. */
  function deadlineCsv(opts: { diagnostics?: boolean } = {}): string {
    return [...deadlineCsvChunksNow(opts)].join('');
  }

  /**
   * The last deadline run's CSV a chunk at a time: legs for its top routes, then one summary line for
   * every route it priced (search/csv.ts). A saved result opened later has only its top 50 routes and
   * no list of the rest, so its file is those routes, as before. `legRoutes` lowers the leg cap (a
   * send whose file came out over the board's limit tries again with fewer).
   */
  function deadlineCsvChunksNow(
    opts: { diagnostics?: boolean; legRoutes?: number; note?: string } = {}
  ): Generator<string> {
    const r = deadlineResult.value;
    if (!r) return (function* () {})();
    const own = deadlineAll.length > 0;
    const routes = own ? deadlineAll : r.routes;
    return deadlineCsvChunks(
      routes,
      {
        ...deadlineCsvMeta(opts.note === undefined ? r : { ...r, note: opts.note }, r.ceiling ?? r.lastHi),
        ...(opts.diagnostics ? { diagnostics: diagnosticsLine() } : {}),
      },
      {
        deadline: r.deadline,
        priced: r.priced,
        stoppedEarly: r.stoppedEarly,
        ascendNeeded: r.ascendNeeded,
        all: own ? deadlineAllPriced : null,
        ...(own && deadlineKept ? { kept: deadlineKept } : {}),
      },
      opts.legRoutes ?? DEADLINE_LEG_ROUTES
    );
  }

  /** The run's worker count over its life for the CSV header, from its timeline (Q1, 18 Oct 2026). */
  function workersMeta(deadline: number | undefined): { workers?: string } {
    const tz = planTimezone();
    const line = runTimeline.workersSummaryFor(deadlineRunStartedAt, deadline, t => formatInZone(t, tz));
    return line ? { workers: line } : {};
  }
  /**
   * The By a date CSV's metadata: the same as the chain-search CSV's, read off the settings the run
   * started with (a saved result carries them), falling back to the current ones for results saved
   * before they were. `r` is a finished result, or the run going now (a progress send's CSV so far).
   */
  function deadlineCsvMeta(
    r: DeadlineSendBase,
    final: number,
    partial?: CsvMeta['partial']
  ): CsvMeta {
    const raw = (deadlineBackup ?? getSimulationContext().rawBackup ?? null) as
      | ReturnType<typeof getSimulationContext>['rawBackup']
      | null;
    const equipped = raw ? getArtifactLoadoutFromBackup(raw) : null;
    const st = r.settings;
    return {
      ...(partial ? { partial } : {}),
      planStart: r.planStart,
      timezone: planTimezone(),
      currentTE: r.te,
      final,
      // By a date's own mode, as its submission says it (`effort: 'deadline'`, `mode`): Fastest's
      // effort setting played no part in the run, and the CSV printed it ("effort quick").
      effort: 'deadline',
      mode: r.simple ? 'simple' : 'advanced',
      firstAscension: readFirstAscension(st ?? usedSettings()),
      availability: st ? st.availability : usedSettings().availability,
      timeOff: usableTimeOff(st ? st.timeOff : usedSettings().timeOff),
      seedChain: [],
      runNote: r.note,
      ...workersMeta(r.deadline),
      searched: deadlineSearchedOf(r),
      inventory: raw ? describeVirtueInventory(raw) : undefined,
      loadouts: [
        { label: 'equipped in the backup', loadout: equipped },
        { label: 'best earnings set available', loadout: raw ? getOptimalEarningsSet(raw) : null },
      ],
    };
  }

  // ------------------------------------------------------------------ the black box (search/blackBox.ts)

  /** What the previous page was doing when it stopped without finishing, read once at load. */
  const lastCrash = ref(typeof window !== 'undefined' ? blackBox.readUnfinished() : null);
  // Another tab with a run going holds the run lock, and its beat is in the shared box: that run is
  // alive, not crashed. Without this, opening a second tab said the browser had killed the first.
  /** The second-tab watcher opened this page (lib/blackBoxDiag.ts `watcherReopenPath`): for the black
   *  box's page-load and carry-on entries. Null when it did not, or no unfinished beat was found. */
  let loadReopen: ReturnType<typeof blackBoxDiag.watcherReopenPath> = null;
  /** This page found an unfinished beat that no other tab's live run explains: into the box's history,
   *  with how the page was opened and how long after that beat (13 Nov 2026: a reload read as a stall). */
  function notePageLoad(found: blackBox.Beat): void {
    try {
      const loadedAt =
        typeof performance !== 'undefined' && performance.timeOrigin > 0 ? Math.round(performance.timeOrigin) : Date.now();
      loadReopen = blackBoxDiag.watcherReopenPath(readRunMark(), loadedAt);
      blackBoxDiag.notePageLoad(found, loadReopen ?? {}, loadedAt);
    } catch {
      // the recorder is a nicety
    }
  }
  if (lastCrash.value && typeof navigator !== 'undefined') {
    const found = lastCrash.value.last;
    const locks = (navigator as Navigator & { locks?: LockManager }).locks;
    if (!locks?.query) notePageLoad(found);
    else
      void locks
        .query()
        .then(state => {
          if (state.held?.some(l => l.name === 'ascension-planner:chain-search')) lastCrash.value = null;
          else notePageLoad(found);
        })
        .catch(() => notePageLoad(found));
  } else if (lastCrash.value) notePageLoad(lastCrash.value.last);
  function dismissCrash(): void {
    blackBox.clearUnfinished();
    lastCrash.value = null;
  }
  /** The running pool's worker memory for a beat; nothing when no pool is up. Never throws. */
  function workerMemory(p: ChainSearchPool | null): Partial<
    ReturnType<typeof blackBox.summarizeWorkerHeaps> & {
      workersMemoEntries: number | null;
      workersMemoCapacity: number | null;
    }
  > {
    try {
      return p
        ? {
            ...blackBox.summarizeWorkerHeaps(p.workerHeaps()),
            workersMemoEntries: blackBox.sumMemoEntries(p.workerMemoEntries()),
            workersMemoCapacity: blackBox.sumMemoEntries(p.workerMemoCapacities?.() ?? []),
          }
        : {};
    } catch {
      return {};
    }
  }
  /** The last black-box beat of a run, for a fault's "memory then" (`noteWorkerFault`). */
  let lastBeat: blackBox.Beat | null = null;
  /** The previous page's crash went into this run's timeline already (once per load). */
  let crashNoted = false;
  /**
   * A worker failed (search/pool.ts `onFault`): into the black box's history for every run, and for
   * a By a date run into its timeline too (search/runTimeline.ts `noteFault`): which worker, the
   * browser's words, the workers then, hidden or not, the last memory reading and how far it got.
   */
  function noteWorkerFault(f: PoolFault, deadline: boolean): void {
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const what = `${f.kind === 'crash' ? 'worker crashed' : 'worker went silent'}: #${f.worker}${f.message ? ` (${f.message.slice(0, 80)})` : ' (no message)'}`;
    blackBox.note(`${what}, ${f.pending} in hand, ${hidden ? 'hidden' : 'visible'}`);
    runLog.value.push(`--- ${what}`);
    if (!deadline) return;
    const stage = deadlineProgress.value?.stage ?? '';
    runTimeline.noteFault({
      at: Date.now(),
      kind: f.kind,
      worker: f.worker,
      workers: deadlinePool?.size ?? null,
      hidden,
      heapMB: lastBeat?.heapMB ?? null,
      memo: lastBeat?.workersMemoEntries ?? null,
      pct: deadlineProgressPercent.value,
      message: `${f.message || 'no message'}; ${stage.slice(0, 50)}`,
    });
  }
  function blackBoxBeat(): void {
    // "Watch this run from your phone": a heartbeat when one is due (composables/useWatchLink.ts). First, so
    // nothing below can keep it from going; the run's progress events carry it too (`watchLinkNoteProgress`).
    watchLinkTick();
    let b: blackBox.Beat | null = null;
    // What the run is really using: the live pool's size, or before the pool exists the count it is about
    // to be built at (`workersInPool` still holds the last run's, or the machine's default, until then,
    // which made a carried-on run's first beat read the full count it was about to be started without).
    let workers = pool?.size ?? workerBudget.value;
    if (deadlineRunning.value) {
      const p = deadlineProgress.value;
      workers = deadlinePool?.size ?? workerBudget.value;
      // The last save's fields are lib/blackBoxDiag.ts's (`DiagBeat`): `beat` spreads what it is given, so
      // they are stored with the rest, and search/blackBox.ts (hashed) need not know them.
      const fields: Omit<blackBoxDiag.DiagBeat, 'at' | 'hidden' | 'heapMB' | 'heapLimitMB' | 'uaMemoryMB'> = {
        phase: 'deadline search',
        detail: p?.stage,
        done: (p?.priced ?? 0) + deadlineInBatch.value,
        workers,
        lastSaveAt: deadlineLastSave?.at ?? null,
        lastSaveRoutes: deadlineLastSave?.routes ?? null,
        ...workerMemory(deadlinePool),
        ...(deadlineNote ? { runNote: deadlineNote } : {}),
      };
      b = blackBox.beat(fields);
      const beatNow = b;
      runTimeline.updateTimeline(t =>
        runTimeline.tickTimeline(t, {
          now: beatNow.at,
          routes: freshRoutes(),
          legs: deadlineLegSims.value,
          workers,
          hidden: beatNow.hidden,
          online: typeof navigator === 'undefined' || navigator.onLine !== false,
          memo: beatNow.workersMemoEntries ?? null,
          pct: deadlineProgressPercent.value,
          secondsLeft: deadlineTimeLeft.value?.seconds ?? null,
          pool: deadlinePool?.stats?.() ?? null,
        })
      );
    } else if (isRunning.value) {
      b = blackBox.beat({
        phase: 'search',
        detail: stage.value,
        // Priced so far, counting what a carry-on replayed: the same count the panel shows.
        done: chainsDone.value + chainsReplayed.value,
        total: chainsEstimated.value,
        workers,
        entries: liveCache.length,
        ...workerMemory(pool),
        ...(runNoteUsed.value ? { runNote: runNoteUsed.value } : {}),
      });
    }
    if (b) lastBeat = b;
    if (b && typeof b.workersMemoCapacity === 'number' && b.workers)
      memoPerWorker = Math.round(b.workersMemoCapacity / b.workers);
    // The "Stepping away?" heartbeat and fewer-workers rule (composables/useStepAway.ts).
    if (b)
      stepAwayBeat({
        done: b.done ?? 0,
        workers,
        heapMB: b.heapMB,
        heapLimitMB: b.heapLimitMB,
        workersHeapMB: b.workersHeapMB,
      });
  }
  /**
   * Each kind of run that is going in ANOTHER tab or window of this browser right now
   * (search/stepAway.ts `runAliveElsewhere`): its panel then says so instead of offering to carry it
   * on, which would run the same search twice. Read from the run mark and the run lock: again every
   * 15 s, whenever another tab writes the mark (the `storage` event, so a beat or an end there shows
   * here at once), and when a panel looks for an unfinished run.
   */
  const runElsewhere = ref<Record<RunKind, boolean>>({ smart: false, sweep: false, deadline: false });
  let elsewhereAccount = '';
  async function refreshRunElsewhere(): Promise<void> {
    if (typeof window === 'undefined') return;
    let lockHeld = false;
    let locksKnown = false;
    try {
      const locks = (navigator as Navigator & { locks?: LockManager }).locks;
      const state = await locks?.query();
      locksKnown = !!state;
      lockHeld = !!state?.held?.some(l => l.name === 'ascension-planner:chain-search');
    } catch {
      // no Web Locks here: the heartbeat alone decides
    }
    try {
      elsewhereAccount = currentPlayerId ? await hashID(currentPlayerId) : '';
    } catch {
      elsewhereAccount = '';
    }
    const mark = readRunMark();
    const now = Date.now();
    const runningHere = isRunning.value || deadlineRunning.value || preparing.value;
    const at = (kind: RunKind) =>
      runAliveElsewhere({ mark, kind, account: elsewhereAccount, now, lockHeld, runningHere, locksKnown });
    const next = { smart: at('smart'), sweep: at('sweep'), deadline: at('deadline') };
    const was = runElsewhere.value;
    if (next.smart !== was.smart || next.sweep !== was.sweep || next.deadline !== was.deadline)
      runElsewhere.value = next;
  }
  if (typeof window !== 'undefined') {
    setInterval(() => void refreshRunElsewhere(), 15_000);
    window.addEventListener('storage', e => {
      if (e.key === RUN_KEY) void refreshRunElsewhere();
    });
    void refreshRunElsewhere();
  }
  watch(
    () => isRunning.value || deadlineRunning.value,
    () => void refreshRunElsewhere()
  );

  installStepAway({
    workerBudget,
    machineThreads,
    account: async () => (currentPlayerId ? hashID(currentPlayerId) : ''),
    log: line => {
      if (isRunning.value) runLog.value.push(line);
    },
    // Granted to this page: no other run is alive. Requested but not granted: another page holds it.
    runLock: async () => {
      const locks = (navigator as Navigator & { locks?: LockManager }).locks;
      if (!locks) return 'unknown';
      // The grant is asynchronous: give it a moment (a page with the lock free gets it at once).
      for (let i = 0; i < 10 && !releaseRunLock; i++) await new Promise(r => setTimeout(r, 50));
      if (releaseRunLock) return 'ours';
      const state = await locks.query();
      return state.held?.some(l => l.name === 'ascension-planner:chain-search') ? 'other' : 'unknown';
    },
  });
  installWatchLink({
    collector: () => submitUrl.replace(/\/submit\/?$/, '').replace(/\/$/, '') || null,
    buildCollector: () =>
      ((import.meta.env.VITE_SUBMIT_URL as string | undefined) ?? '')
        .trim()
        .replace(/\/submit\/?$/, '')
        .replace(/\/$/, '') || null,
    progress: () => {
      const p = runProgress.value;
      return p && p.kind !== 'start-times' ? p : null;
    },
    workers: () =>
      deadlineRunning.value ? (deadlinePool?.size ?? workerBudget.value) : (pool?.size ?? workerBudget.value),
    deadline: () => (deadlineRunning.value ? (deadlineRun?.deadline ?? null) : null),
    running: () =>
      deadlineRunning.value ? 'deadline' : isRunning.value ? (searchSpace.value ? 'sweep' : 'smart') : null,
  });
  let blackBoxTimer: ReturnType<typeof setInterval> | null = null;
  watch(
    () => isRunning.value || deadlineRunning.value,
    running => {
      if (blackBoxTimer) clearInterval(blackBoxTimer);
      blackBoxTimer = null;
      if (running) {
        startAbandoned = false;
        lastRunKind = deadlineRunning.value ? 'by-date' : searchSpace.value ? 'full' : 'smart';
        void stepAwayRunStarted(deadlineRunning.value ? 'deadline' : searchSpace.value ? 'sweep' : 'smart').then(
          blackBoxBeat
        );
        // The phone link: the carried-on run's own, a Full sweep queue's for its later chains, or new.
        watchLinkRunStarted(
          deadlineRunning.value ? 'deadline' : searchSpace.value ? 'sweep' : 'smart',
          runWatch,
          !deadlineRunning.value && !!searchSpace.value && sweepQueue.value.at > 0
        );
        runWatch = null;
        blackBoxBeat();
        blackBoxTimer = setInterval(blackBoxBeat, 15_000);
        runBeaconRunStarted(submitUrl); // the long-run alert (lib/runBeacon.ts): never waits, never throws
      } else {
        // A progress send still building its CSV so far gives way to the run's final send.
        supersedeProgressSend();
        // A start whose storage did not answer (abandonRunStart) never ran (review 7 Nov 2026, finding 9): not the
        // player's Stop, and not a crash to carry on. The long-run alert hears 'failed' (its start may already have
        // gone); the phone hears it ended quietly ('stopped' sends no warning: Jordan, 8 Nov 2026); the step-away mark
        // is removed, not ended; the black box closes.
        const abandoned = startAbandoned;
        startAbandoned = false;
        // Stop pressed reads stopped whatever came after; otherwise as the run itself said (`runEnd`).
        const how = abandoned ? 'failed' : stoppedEarly.value || deadlineStop ? 'stopped' : runEnd;
        lastRunFailed = how === 'failed' && !abandoned;
        if (abandoned) stepAwayRunNeverStarted("the run's storage did not answer at its start");
        else stepAwayRunEnded(how);
        watchLinkRunEnded(abandoned ? 'stopped' : how);
        // A failed run keeps its open beat: the black box then reads it as the crash it is, and the
        // next page (the watcher's reopen) carries it on.
        if (how !== 'failed' || abandoned) {
          blackBox.end('search');
          blackBox.end('deadline search');
        }
        runBeaconRunEnded(how);
      }
    }
  );
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      blackBox.pageClosing();
      stepAwayPageClosing();
      watchLinkPageClosing();
      runBeaconPageClosing();
    });
    window.addEventListener('pageshow', e => {
      if (e.persisted) blackBox.pageShown();
    });
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!isRunning.value && !deadlineRunning.value) return;
      blackBox.note(document.visibilityState === 'hidden' ? 'tab hidden' : 'tab visible');
      blackBoxBeat();
    });
  }
  /** For the panels' own risky steps (building and sending a submission). */
  function blackBoxMark(phase: string, detail?: string): void {
    blackBox.beat({
      phase,
      detail,
      entries: liveCache.length,
      workers: pool?.size ?? workerBudget.value,
      ...workerMemory(pool ?? deadlinePool),
    });
  }
  function blackBoxEnd(phase: string): void {
    blackBox.end(phase);
  }
  /** Everything worth sending in a bug report, as JSON text. */
  function blackBoxReport(): string {
    return JSON.stringify(
      {
        note: 'ascension-planner black box: what the page was doing when it stopped',
        // The previous page's unfinished beat, as THIS page found it at load (what the notice says).
        unfinished: lastCrash.value,
        // The box as it is now: this page's own beats too, a carry-on and its run included.
        live: blackBoxDiag.readLive(),
        ...(runNoteUsed.value ? { runNote: runNoteUsed.value } : {}),
        userAgent: navigator.userAgent,
        cores: machineThreads,
        workers: workerBudget.value,
        at: new Date().toISOString(),
      },
      null,
      2
    );
  }

  function stopDeadline(): void {
    deadlineStop = true;
    deadlinePool?.hurry?.();
    stepAwayStopPressed();
  }

  /**
   * Put an earlier By a date answer back on screen (and in its saved slot): an automatic widening round
   * stopped by hand before it caught up with the round before (search/autoWiden.ts `betterRoute`).
   * Stop & keep best keeps the best route found so far, not the stopped round's.
   */
  async function restoreDeadlineResult(r: SavedDeadlineResult): Promise<void> {
    if (deadlineRunning.value) return;
    deadlineResult.value = r;
    try {
      if (partitionHash) await saveDeadlineResult(partitionHash, r);
    } catch (e) {
      console.warn('chain search: could not save the deadline result', e);
    }
  }

  async function benchmarkMachine(playerId: string, spec: ExhaustiveSpec): Promise<void> {
    if (isRunning.value || benchmarking.value) return;

    benchmarking.value = true;
    benchmarkError.value = null;
    let bench: ChainSearchPool | null = null;
    try {
      const chunkSize = Math.max(clampPoolSize(workerBudget.value) * 2, 32);
      const built = buildChainsForSpec(spec, chunkSize);
      if (built.error) {
        benchmarkError.value = built.error;
        return;
      }

      bench = await createChainSearchPool(collectInputs(), { size: workerBudget.value });
      const probeStartedAt = performance.now();
      const { results } = await bench.evaluate(built.chains);
      const elapsedSeconds = (performance.now() - probeStartedAt) / 1000;

      if (!results.length) {
        benchmarkError.value = 'No routes in this batch could be evaluated, so there is nothing to benchmark.';
        return;
      }

      secondsPerChain.value = elapsedSeconds / results.length;
      rateWorkers.value = bench.size;
      rateSource.value = 'benchmark';
      benchmarkedAt.value = Date.now();
      benchmarkChainCount.value = results.length;
      saveChainBenchmark(playerId, {
        secondsPerChain: secondsPerChain.value,
        source: 'benchmark',
        at: benchmarkedAt.value,
        chainCount: results.length,
        workers: workerBudget.value,
        currentTE: currentTE.value,
        finalTE: finalTE.value,
      });
    } catch (e) {
      benchmarkError.value = describeRunError(e);
    } finally {
      bench?.terminate();
      benchmarking.value = false;
    }
  }

  /**
   * Restores a rate measured in an earlier session, so the estimate does not fall back to the 15 s
   * assumption on every reload. Only ever applied on top of "nothing measured yet" — a rate this
   * session has already established, live or benchmarked, is never overwritten by a stale one.
   */
  function restoreBenchmark(playerId: string): void {
    if (!isRunning.value) typicalShares.value = loadTypicalShares(playerId);
    if (isRunning.value || secondsPerChain.value) return;
    const cached = loadChainBenchmark(playerId);
    if (!cached) return;
    secondsPerChain.value = cached.secondsPerChain;
    rateWorkers.value = cached.workers || workerBudget.value;
    rateSource.value = cached.source;
    benchmarkedAt.value = cached.at;
    benchmarkChainCount.value = cached.chainCount;
  }

  /**
   * Keep the browser from freezing this tab while a run is in flight.
   *
   * Chromium's freezing policy has an explicit opt-out list, and one entry on it is a page "holding
   * a Web Lock or an IndexedDB transaction". So a lock held for the life of the run is not a
   * workaround -- it is the documented way to say "this tab is doing something". Without it, a
   * backgrounded tab that has been hidden and silent for five minutes is a candidate for freezing,
   * which is why a run left overnight can be found stopped in the morning with nothing in the log.
   *
   * WHAT THIS DOES NOT DO, and there is no API that does: it cannot prevent DISCARDING. Memory
   * Saver kills a background tab outright under memory pressure, there is no event before it, and
   * the page only learns about it afterwards via `document.wasDiscarded` on the reload. The
   * defences against that are the checkpoint and the memory budget, not this.
   *
   * Best-effort throughout. `navigator.locks` is absent in older browsers and the request can be
   * refused; a run that cannot take a lock still runs.
   */
  let releaseRunLock: (() => void) | null = null;
  /** The request still queued behind another tab's lock: withdrawn when the run ends (code review 22 Nov 2026,
   *  rel-chainsearch-2-5). Without it the lock was granted after the run had ended, and then held for good. */
  let runLockAbort: AbortController | null = null;

  function holdRunLock(): void {
    if (releaseRunLock || runLockAbort) return;
    const locks = (navigator as Navigator & { locks?: LockManager }).locks;
    if (!locks) return;
    const ac = new AbortController();
    runLockAbort = ac;
    try {
      // Resolved with a promise the lock is held until: `request` keeps the lock for as long as the
      // callback's promise is pending, so the release function is the resolver.
      void locks
        .request('ascension-planner:chain-search', { signal: ac.signal }, () =>
          new Promise<void>(resolve => {
            // A grant that raced the run's end: let it go at once.
            if (ac.signal.aborted) resolve();
            else releaseRunLock = resolve;
          })
        )
        // Withdrawn (AbortError) or refused: the run goes on without it.
        .catch(() => {})
        .finally(() => {
          if (runLockAbort === ac) runLockAbort = null;
        });
    } catch {
      /* A run without a lock is a run that might get frozen, not a run that cannot start. */
      runLockAbort = null;
    }
  }

  function dropRunLock(): void {
    runLockAbort?.abort();
    runLockAbort = null;
    releaseRunLock?.();
    releaseRunLock = null;
    releaseSaveLock?.();
    releaseSaveLock = null;
  }

  /**
   * Tell every tab which stored save this tab's run is using (runSaves.ts `holdRunSave`), so a prune
   * in another tab keeps it even before this run's first checkpoint names it. Taken before the save
   * is stored, held until the run ends (`dropRunLock`); one per tab, the latest run's.
   */
  let releaseSaveLock: (() => void) | null = null;

  function holdSaveLock(hash: string, key: string): void {
    releaseSaveLock?.();
    releaseSaveLock = holdRunSave(hash, key);
  }

  /**
   * Keep the SCREEN awake while a run is visible.
   *
   * A different problem from the Web Lock above, with a different owner. The lock argues with the
   * browser about freezing a backgrounded tab; this argues with the operating system about dimming
   * and locking the display, which on a desktop is usually the step before the machine suspends --
   * and a suspended machine stops everything, workers included. It is the difference between a run
   * that is slower in the morning and a run that did nothing for six hours.
   *
   * ONLY WORKS WHILE THE TAB IS VISIBLE, by design of the API: the lock is released automatically
   * when the tab is hidden or the window minimised, and cannot be taken again until it is back. So
   * it is re-requested on `visibilitychange` rather than taken once, and a run left with the tab in
   * the background genuinely has no screen lock -- there is no API that does.
   *
   * IT DOES NOT STOP THE MACHINE SLEEPING ON ITS OWN TERMS. A sleep timer that fires regardless of
   * display state, a lid close, or a manual sleep will still suspend everything; the run resumes
   * where it left off from the checkpoint, and `onSuspend` reports the gap rather than pretending it
   * did not happen. The README says which OS setting actually covers that.
   */
  let screenLock: WakeLockSentinel | null = null;

  async function holdScreenLock(): Promise<void> {
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLock }).wakeLock;
    if (!keepAwake.value || !wakeLock || screenLock || document.visibilityState !== 'visible') return;
    try {
      screenLock = await wakeLock.request('screen');
      // The browser releases it on its own when the tab hides; drop our handle so the
      // visibilitychange path knows to ask again rather than believing it still holds one.
      screenLock.addEventListener('release', () => {
        screenLock = null;
      });
    } catch {
      /* Refused, unsupported, or the tab lost visibility mid-request. Not worth failing a run for. */
    }
  }

  function dropScreenLock(): void {
    void screenLock?.release().catch(() => {});
    screenLock = null;
  }

  /** Flipping the toggle mid-run takes effect immediately, rather than waiting for the next
   *  visibility change to notice. */
  watch(keepAwake, on => {
    if (!isRunning.value) return;
    if (on) void holdScreenLock();
    else dropScreenLock();
  });

  /**
   * Checkpoint when the tab is hidden, not only on the timer.
   *
   * `visibilitychange` is the last event a page is guaranteed to get: `beforeunload` and `unload`
   * do not fire when a tab is discarded, so anything that waits for them loses the run. Going
   * hidden is also the moment the tab becomes eligible for everything that can kill it, which makes
   * it the one point where a save is worth paying for off-schedule.
   */
  function onVisibilityChange(): void {
    // Read by `targetWorkers`, so the background setting slows a deadline run as well as the others.
    tabHidden.value = document.visibilityState === 'hidden';
    // Hidden, a phone may freeze the page: the sample this falls in is not the routes' speed.
    if (tabHidden.value) markRatePaused();
    if (!isRunning.value && !deadlineRunning.value) return;
    if (document.visibilityState === 'hidden') {
      if (isRunning.value) void persist(liveCache, true);
    }
    // Coming back into view is the only moment a screen lock can be taken again.
    else void holdScreenLock();
  }

  /** `options.recheck`: as in `startExhaustive` -- the run will send itself when it finishes. */
  async function start(playerId: string, options: { resume?: boolean; recheck?: boolean } = {}): Promise<void> {
    if (isRunning.value || preparing.value || recheckingLatest.value) return;
    if (singleAscensionAsked.value && !options.resume) return;
    if (refuseUnsettledSave()) return;
    currentPlayerId = playerId;
    // Captured NOW: loading a stored save moves the TE, a panel watcher re-reads the checkpoint, and
    // `resumable` is briefly null while it does -- which made a resume quietly start from scratch.
    const resumeFrom = options.resume ? resumable.value : null;
    // The last run's background work first, before anything here resets what it reads (`settleBackground`).
    if (backgroundBusy()) {
      preparing.value = true;
      try {
        await settleBackground();
      } finally {
        preparing.value = false;
      }
      if (isRunning.value || preparing.value || recheckingLatest.value) return;
    }
    // Before anything reads `planStart`: the checkpoint only matches under its own clock -- and,
    // when it kept its save, only on that save.
    let own: SearchInputs | undefined;
    if (resumeFrom) {
      preparing.value = true;
      let got: SearchInputs | 'current' | null;
      try {
        got = await prepareToCarryOn(playerId, resumeFrom);
      } finally {
        preparing.value = false;
      }
      if (!got) return;
      if (got !== 'current') own = got;
      // Its own limits back (they would otherwise follow the instant answer as it reads now): a carry-on
      // of a run is that run's search. Older records have none and carry on under the current ones.
      const kept = checkpointLimits(resumeFrom);
      if (kept) setLimits(kept.min, kept.max);
    }
    recheckPriced = new Map();
    recheckFetch = null;
    // A carry-on keeps its run's best so far on the board to replace; a fresh run has none.
    setProvisional('fastest', takeCarriedProvisional());
    takeCarriedWatch();

    error.value = null;
    errorBeforeStart.value = false;
    stopRequested.value = false;
    stoppedEarly.value = false;
    runEnd = 'failed';
    isRunning.value = true;
    startedAt.value = Date.now();
    chainsDone.value = 0;
    chainsReplayed.value = 0;
    runLog.value = [];
    // A staged run proves nothing over a stated space, and must not inherit the last one's.
    searchSpace.value = null;
    runKindUsed.value = 'smart';
    runSweepTag = null;
    runNoteUsed.value = cleanNote(runNote.value);
    secondsPerChain.value = 0;
    rateSource.value = null;
    sweepChainSamples.value = [];
    typicalShares.value = loadTypicalShares(playerId);
    runTypicalShares = typicalShares.value[effort.value];
    runKindLevel = effort.value;
    // A fresh run's export must not carry the previous run's rows: the settings that give every
    // duration its meaning (route start, excluded hours, final target) may all have changed.
    liveCache = [];
    coarseCache = [];
    resetChartData();
    openedRun.value = null;
    csvRows.value = 0;
    shortlist.value = [];
    lastShortlistAt = 0;
    batchDone.value = 0;
    batchTotal.value = 0;
    suspendedSeconds.value = 0;
    longestStallSeconds.value = 0;
    runStartedAt.value = Date.now();
    tagChainResult(playerId);
    runEndedAt.value = 0;
    lastCheckpointAt = 0;
    lastRateAt = Date.now();
    lastRateChains = 0;

    planStartUsed.value = planStart.value;
    const startInputs = own ?? collectInputs();
    // The first ascension as the workers' inputs price it (a carry-on's stored ones keep their own).
    runSettingsUsed.value = { ...snapshotSettings(), firstAscension: readFirstAscension(startInputs) };
    runTEUsed = startInputs.currentTE;
    accountUsed = accountFields(startInputs.currentTE);
    runBackupUsed = getSimulationContext().rawBackup ?? null;
    chainRunSaveAt.value = backupSecondsOf(runBackupUsed);
    // A carry-on starts from its own run's seed, not whatever the instant answer suggests by now:
    // the replayed chains are that seed's search, and another seed is another search.
    const kept = resumeFrom?.seedChain;
    const chain =
      !findSeedFirst.value && kept?.length && kept[kept.length - 1] === finalTE.value ? [...kept] : seedChain.value;
    runSeedUsed = [...chain];
    runCounts.value = { counts: [chain.length], min: minPrestiges.value, max: maxPrestiges.value };
    runLimits = { min: minPrestiges.value, max: maxPrestiges.value };
    chainsEstimated.value = estimateChains(
      Math.max(1, chain.length - 1),
      EFFORT[effort.value],
      EFFORT[effort.value].otherCounts ? plannedCountsFor(chain.length) : []
    );
    bestChain.value = [...chain];
    bestDays.value = 0;
    bestLegs.value = [];
    stage.value = 'starting workers';
    detail.value = '';

    if (!own) resultsFromOlderSave.value = pickedOlderSave(planStart.value);
    latestRecheck.value = null;
    const startKey = runSaveKey(startInputs);
    let restoredCache: CacheEntry[] | undefined;
    let cacheAtEnd: CacheEntry[] = [];
    // Chains already priced before the driver starts, so its own 0-based counter does not
    // make the progress bar jump backwards after the coarse scan.
    let chainsBase = 0;
    const startLimit = runStorageLimit('reading the last run');
    try {
      partitionHash = await startLimit.within(hashID(playerId));
      fastestRunHash = partitionHash;
      runFingerprint = fingerprint(playerId);
      // Checked again AFTER the await: anything that moved the inputs meanwhile (a backup landing
      // and rewriting the start boxes) would otherwise save old durations under a new fingerprint.
      if (
        resumeFrom &&
        resumeFrom.fingerprint === runFingerprint &&
        (!resumeFrom.inputsKey || resumeFrom.inputsKey === startKey)
      ) {
        restoredCache = restoreEntries(resumeFrom);
        bestChain.value = [...resumeFrom.bestChain];
        bestDays.value = resumeFrom.bestSeconds / 86400;
        bestLegs.value = resumeFrom.bestLegs;
        chainsReplayed.value = restoredCache.length;
        detail.value = `resumed with ${restoredCache.length.toLocaleString()} routes already priced`;
        // Seed the export with what we replayed, so a CSV taken before the first batch reports the
        // replayed chains (durations only - a checkpoint keeps legs for the best chain alone).
        liveCache = [...restoredCache];
        csvRows.value = liveCache.length;
        await startLimit.within(restoreLegSpill('fastest', resumeFrom.spillBytes));
        refreshShortlist(true);
      } else await startLimit.within(restoreLegSpill('fastest', 0));
    } catch (e) {
      if (e instanceof StorageTimeout) {
        startLimit.done();
        return abandonRunStart('fastest');
      }
      console.warn('chain search: could not prepare storage', e);
    }

    // REFUSE rather than warn. A run started against a half-loaded save produces a complete,
    // confident, wrong answer after hours of CPU, and the operator cannot tell from the result --
    // which is how this was found in the first place, from a CSV rather than from the app.
    const review = reviewRunInputs(startInputs);
    runNotes.value = review.filter(i => i.level === 'warning').map(i => i.message);
    if (saveAgeNote.value?.level === 'warning') runNotes.value.push(saveAgeNote.value.text);
    const staleSave = saveRunNote();
    if (staleSave) runNotes.value.push(staleSave);
    const blocking = review.filter(i => i.level === 'error');
    if (blocking.length) {
      error.value = blocking[0].message;
      errorBeforeStart.value = true;
      isRunning.value = false;
      stage.value = 'idle';
      startLimit.done();
      return;
    }
    try {
      await startLimit.within(storeRunSave(startInputs, startKey));
    } catch {
      return abandonRunStart('fastest');
    } finally {
      startLimit.done();
    }

    holdRunLock();
    void holdScreenLock();
    document.addEventListener('visibilitychange', onVisibilityChange);
    tabHidden.value = document.visibilityState === 'hidden';
    noteRunStart('fastest staged', startInputs.currentTE);
    try {
      pool = await createChainSearchPool(startInputs, {
        size: workerBudget.value,
        onFault: f => noteWorkerFault(f, false),
        onSuspend: gap => {
          suspendedSeconds.value += gap;
          markRatePaused();
          longestStallSeconds.value = Math.max(longestStallSeconds.value, gap);
          runLog.value.push(
            `--- the browser suspended this tab for ${Math.round(gap / 60)} minutes; nothing ran in that time`
          );
        },
      });
      workersInPool.value = pool.size;
      // The workers the first sweep (the last checkpoint's 25 values and the seed) will use start
      // while worker 0 checks the account, rather than all at once when that sweep is dealt.
      pool.warm(workersForBatch(FIRST_SWEEP_CHAINS, pool.size));
      startWorkerClock();
      if (!(await checkIntegrity(pool))) return void (runEnd = 'stopped');
      stage.value = 'running';

      // Stages 2-3. One wide batch, so it is also the stage that parallelises best.
      let seed = chain;
      /** The coarse scan's best route at each count, when it ran: more starts for Fast's stage 4c. */
      let coarseCountSeeds: number[][] = [];
      if (findSeedFirst.value) {
        stage.value = 'coarse scan';
        coarseLog.value = [];
        const coarse = await findStartingChain({
          currentTE: startInputs.currentTE,
          final: finalTE.value,
          minPrestiges: minPrestiges.value,
          maxPrestiges: maxPrestiges.value,
          evaluateBatch: chains => pool!.evaluate(chains, noteBatch),
          shouldStop: () => stopRequested.value,
          onProgress: (done, total, d) => {
            chainsDone.value = done;
            chainsEstimated.value =
              total +
              estimateChains(
                Math.max(1, chain.length - 1),
                EFFORT[effort.value],
                EFFORT[effort.value].otherCounts ? plannedCountsFor(chain.length) : []
              );
            detail.value = d;
            noteRate(done);
          },
          onResults: results => {
            for (const r of results) coarseCache.push({ key: r.chain.join(','), seconds: r.seconds, legs: r.legs });
            csvRows.value = coarseCache.length;
          },
        });
        coarseLog.value = coarse.log;
        seed = coarse.seed;
        runSeedUsed = [...seed];
        coarseCountSeeds = coarse.byCount.map(c => [...c.chain]);
        runCounts.value = { counts: [seed.length], min: minPrestiges.value, max: maxPrestiges.value };
        bestChain.value = [...seed];
        bestDays.value = (coarse.byCount.find(c => c.chain.length === seed.length)?.seconds ?? 0) / 86400;
        chainsEstimated.value =
          coarse.chainsEvaluated +
          estimateChains(
            Math.max(1, seed.length - 1),
            EFFORT[effort.value],
            EFFORT[effort.value].otherCounts ? plannedCountsFor(seed.length, coarseCountSeeds) : []
          );
        chainsBase = coarse.chainsEvaluated;
        noteRate(chainsBase, true);
      }

      stage.value = 'running';
      // The rate is measured from here: start-up (workers, the integrity check) is behind us and is
      // not what the rest of the run costs per chain. The first sample used to include it.
      noteRate(chainsBase, true);
      // The time left's samples too (`smartLeft`), as a Full sweep's start from its first batch.
      sweepChainSamples.value = [];
      noteSweepSample();
      // Chains the driver has had priced, batch by batch, so the count moves WITHIN a batch (the
      // workers' heartbeats) instead of only when the driver next reports: the bar sat on "1 of
      // ~606" through the whole first sweep (9 Oct). Driver-relative, like `p.chainsDone`.
      let pricedBefore = 0;
      const evaluateLive = async (chains: number[][]) => {
        noteBatch(0, chains.length);
        try {
          return await pool!.evaluate(chains, (done, total) => {
            noteBatch(done, total);
            chainsDone.value = Math.max(chainsDone.value, pricedBefore + done);
          });
        } finally {
          pricedBefore += chains.length;
          // A rate sample per batch, so the first time estimate is the first real batch's pace
          // (every worker going) rather than whatever the driver's first report happened to cover.
          noteRate(chainsBase + pricedBefore);
        }
      };
      const outcome = await runChainSearch({
        seedChain: seed,
        final: finalTE.value,
        currentTE: startInputs.currentTE,
        effort: effort.value,
        pin: clampPin(pin.value, seed.length),
        // Normally the driver's own default (`defaultMaxLast`). Exposed so the cap can be tested
        // rather than assumed: it was measured against 490 targets, and this repo's own f1-f4
        // corpus contains a 320-target optimum whose last checkpoint sits at `final - 43`, which
        // the default would put out of reach. Null leaves the driver's behaviour untouched.
        ...(maxLastOverride.value !== null ? { maxLast: maxLastOverride.value } : {}),
        // Without these the probe defaulted to "one either side of the seed", which quietly
        // overrode whatever the user asked for in the range above.
        minCheckpoints: minPrestiges.value,
        maxCheckpoints: maxPrestiges.value,
        // Fast's check of the other counts starts each from the instant answer's route at that count
        // (then the coarse scan's, when it ran). A carry-on takes them as they are now: at worst it
        // prices a few chains its first run did not.
        countSeeds: [...instantCountSeeds.value, ...coarseCountSeeds],
        evaluateBatch: evaluateLive,
        restoredCache,
        shouldStop: () => stopRequested.value,
        onProgress: p => {
          // The log and the black box keep the driver's own stage names; the page says them in plain words (stageWords).
          if (stageWords(p.stage) !== stage.value) runLog.value.push(`--- ${p.stage}`);
          if (p.detail && p.detail !== detail.value) {
            runLog.value.push(p.detail);
            if (runLog.value.length > 2000) runLog.value.splice(0, runLog.value.length - 2000);
          }
          stage.value = stageWords(p.stage);
          detail.value = p.detail;
          chainsDone.value = p.chainsDone;
          chainsEstimated.value = Math.max(p.chainsEstimated, p.chainsDone);
          bestChain.value = p.bestChain;
          bestDays.value = p.bestDays;
          // Keep whatever we had if this progress tick has not priced the leader yet,
          // so the table does not flicker empty between stages.
          if (p.bestLegs.length) bestLegs.value = p.bestLegs;
          if (p.countsProbed && runCounts.value) runCounts.value = { ...runCounts.value, counts: [...p.countsProbed] };
          noteRate(chainsBase + p.chainsDone);
        },
        onCache: entries => {
          cacheAtEnd = entries;
          liveCache = entries;
          csvRows.value = coarseCache.length + entries.length;
          refreshShortlist();
          void persist(entries);
        },
      });

      bestChain.value = outcome.chain;
      bestDays.value = outcome.seconds / 86400;
      bestLegs.value = outcome.legs;
      lastCompletedStage.value = completedStageWords(outcome.lastCompletedStage);
      stoppedEarly.value = outcome.stoppedEarly;
      if (runCounts.value) runCounts.value = { ...runCounts.value, counts: [...outcome.countsProbed] };
      chainsDone.value = outcome.chainsEvaluated;
      // What it really priced against its bound, kept for the next How long and time left (lib/fastTypical.ts):
      // a finished run only, and one that replayed nothing (its count would leave out what it replayed).
      if (!outcome.stoppedEarly && !chainsReplayed.value && !findSeedFirst.value)
        typicalShares.value = noteTypicalShare(
          playerId,
          typicalShares.value,
          effort.value,
          outcome.chainsEvaluated,
          chainsEstimated.value
        );
      // A run that evaluated nothing did not fail - it replayed a checkpoint that already
      // covered its whole trajectory, which is exactly what the resume banner promises. Saying
      // plain "done" next to "0 / ~404 chains" reads as a crash, so say what happened.
      secondsPerChain.value = 0;
      rateSource.value = null;
      // Force a final write marked complete, so the panel stops offering a finished run as
      // something to resume - which is what made it look like Resume had done nothing.
      //
      // AWAITED, not fire-and-forget. `finally` re-reads the checkpoint to refresh the
      // banner, and an un-awaited write lost that race every time: the banner kept showing
      // the pre-run record - "468 chains were already priced (1h ago)" next to a DONE line
      // reading 483 - so a finished run still advertised itself as unfinished.
      runEnd = (await persistAtEnd(cacheAtEnd, !outcome.stoppedEarly))
        ? outcome.stoppedEarly
          ? 'stopped'
          : 'finished'
        : 'failed';
      refreshShortlist(true);
      stage.value = outcome.stoppedEarly
        ? 'stopped'
        : outcome.chainsEvaluated === 0
          ? 'done - every route it needed was already priced'
          : 'done';
      if (options.recheck && !outcome.stoppedEarly && bestDays.value > 0 && pool) {
        const finalStage = stage.value;
        stage.value = 're-checking your earlier routes for the Leaderboard';
        await recheckBeforeTheEnd(pool);
        stage.value = finalStage;
      }
    } catch (e) {
      if (!(await endOnLostWorker(e))) {
        error.value = describeRunError(e);
        stage.value = 'failed';
      }
    } finally {
      runEndedAt.value = Date.now();
      chainResultAt.value = runEndedAt.value;
      pool?.terminate();
      pool = null;
      // The answer (finished, or stopped with one) kept for sending until sent or dismissed, built now
      // the workers are gone and before any send, which waits for it (search/pendingSends.ts).
      if (runEnd !== 'failed' && bestDays.value > 0) void keepFinishedResult('fastest', fastestRunHash);
      isRunning.value = false;
      stopRequested.value = false;
      batchDone.value = 0;
      batchTotal.value = 0;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      dropRunLock();
      dropScreenLock();
      await checkResumable(playerId);
    }
  }

  /** Ask the run to stop at the next batch boundary. Because the stages are nested, whatever is on
   *  screen at that moment is already a usable answer — that is the property the UI advertises. */
  function stop(): void {
    stopRequested.value = true;
    // Never wait on a worker that is gone: one silent for 45 s is let go (pool.ts `hurry`).
    pool?.hurry?.();
    stepAwayStopPressed();
    stage.value = 'stopping after the current batch...';
    // A queued Full sweep stops after this chain whichever Stop was pressed (the panel's, or the
    // progress bar's on another tab, where the panel isn't there to hear it).
    if (sweepQueue.value.at >= 0) sweepQueue.value.cancelled = true;
  }

  /**
   * Send a chain to the Auto Planner as the plan to generate.
   *
   * Until now the only route from a finished search to an actual plan was reading the winning
   * chain off the screen and retyping it into the Target TE box in a different card. That is a
   * transcription step between a three-hour computation and the thing it was computed for, and
   * `195 219 248 277 286 327` is exactly the kind of string a person fat-fingers.
   *
   * The WHOLE chain goes across, final target included. An earlier version stripped it here on the
   * assumption that the Auto Planner appends the goal itself — it does not. `getTargets()` in
   * useAscensionGenerator is a bare whitespace split of this field, so dropping 490 produced a plan
   * that stopped at 332: six ascensions instead of seven, and 158 truth eggs short of the goal the
   * search had just spent an hour optimising for.
   */
  /**
   * Bumped by `applyChain` when the caller wants the plan built too.
   *
   * A counter rather than a boolean because two applies in a row must both fire, and a signal
   * rather than a direct call because `useAscensionGenerator` is a COMPOSABLE: calling it from
   * here would create a second instance with its own `isGenerating`/`generateProgress`, so the
   * Auto Planner's own progress UI would sit idle while the work happened invisibly. AutomaticPlanner
   * watches this and calls the instance it already owns.
   */
  const generateRequested = ref(0);

  /**
   * `opts`, for a route that did not come from this store's last run (the instant answer's "Open this
   * plan"): `start`, the route start it was priced from (instead of `planStartUsed`, the last run's),
   * and `legs`, its simulated ascensions (for time off), since it is in none of this run's caches.
   * `firstAscension`: the setting the route was priced under (a saved By a date answer's own), which
   * then decides Classic's A1 pick (`classicFirstPick`) instead of Your setup's setting now. `firstKey`: the build
   * the route's A1 took, when it has no `legs` (the instant answer's routes).
   */
  function applyChain(
    chain: number[],
    alsoGenerate = false,
    opts?: { start?: number; legs?: LegSummary[]; firstAscension?: FirstAscension; firstKey?: VariantKey }
  ): void {
    const planner = useAutoPlannerStore();
    // Results priced on a run's own older save, with the latest save loaded since ("Load my latest
    // save"): the old run's start is from before this save existed, and its time-off instants belong
    // to that start. The plan is built on the save that is loaded, from its own start, and says so.
    const olderResults = !opts?.start && !!resultsFromOlderSave.value && !useUIStore().runSaveLoaded;
    // Pin the planner to the start this answer was computed against. Without it the plan can be
    // built from a different instant entirely (see `planStartUsed`), and every date in it would be
    // answering a question the search never asked.
    const pinTo = opts?.start || planStartUsed.value;
    if (pinTo && !olderResults) {
      const tz = planner.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
      const [d, t] = formatInZone(pinTo, tz).split(' ');
      if (d && t) {
        planner.startDate = d;
        planner.startTime = t;
        handedOffBoxes = { date: d, time: t };
      }
    }
    // TIME OFF. The search priced this route with each stretch of time off cutting the ascension in
    // progress short and a rebuild after it (chain.ts `priceStep`), but the plan builder only knew
    // the chain -- so "Apply" produced a plan that farmed straight through the days off, with dates
    // that matched nothing the search had said. Now the plan gets the ascensions the search
    // actually simulated: the cut one ending when the time off starts, the next starting after it.
    const key = chain.join(',');
    const legs =
      opts?.legs ??
      (bestChain.value.join(',') === key && bestLegs.value.length
        ? bestLegs.value
        : ([...liveCache, ...coarseCache].find(e => e.key === key)?.legs ?? []));
    applyNote.value = '';
    olderSaveNote.value = null;
    if (olderResults) {
      planner.targetTE = key.split(',').join(' ');
      planner.timeOffCuts = null;
      olderSaveNote.value = { targets: planner.targetTE, text: '' };
      applyNote.value = `This route was priced on your older save (TE ${resultsFromOlderSave.value?.te}), and your latest save is loaded now, so the route is built on the latest save from its own start: its dates can differ from the search's${legs.some(l => l.timeOff) ? ", and your time off isn't worked in" : ''}. Re-check on the latest save, or run again, for dates that match.`;
      olderSaveNote.value.text = applyNote.value;
    } else if (legs.some(l => l.timeOff)) {
      const targets = legs.map(l => l.endTE);
      const ends: Record<number, number> = {};
      const starts: Record<number, number> = {};
      legs.forEach((l, i) => {
        if (l.timeOff === 'stopped') ends[i] = l.endTime;
        if ((l.timeOff === 'restarted' || l.afterTimeOff) && l.startTime) starts[i] = l.startTime;
      });
      planner.targetTE = targets.join(' ');
      planner.timeOffCuts = {
        targets: targets.join(' '),
        ends,
        starts,
        ...(planner.startDate && planner.startTime ? { start: `${planner.startDate} ${planner.startTime}` } : {}),
      };
      const tz = planner.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
      const stops = Object.keys(ends).map(i => `A${+i + 1} ends ${showDateTime(ends[+i], tz)} at ${legs[+i].endTE} TE`);
      applyNote.value = `The route includes your time off: ${stops.join('; ')}, and the ascension after each starts when the time off is over.`;
    } else {
      planner.targetTE = key.split(',').join(' ');
      planner.timeOffCuts = null;
      if (usableTimeOff(timeOff.value).length && !legs.length) {
        applyNote.value =
          "This route's ascension detail isn't kept (only the fastest routes keep it), so the route can't show where your time off cuts it. Use one of the top routes, or re-run to price it again.";
      }
    }
    // NO PRESTIGE ON THESE DAYS (search/noPrestige.ts): the search held these prestiges; the plan builder does not
    // hold them yet, so say so rather than show dates that run ahead of the search's.
    const heldForDays = olderResults ? 0 : legs.filter(l => (l.noPrestigeWaitSeconds ?? 0) > 0).length;
    if (heldForDays) {
      applyNote.value = `${applyNote.value ? `${applyNote.value} ` : ''}The search held ${heldForDays === 1 ? 'a prestige' : `${heldForDays} prestiges`} for your no-prestige days; this route prestiges as soon as each stop is reached, so its dates can run ahead of the search's.`;
    }
    // The seed box keeps the checkpoints WITHOUT the final target: `seedChain` appends `finalTE`
    // itself, so leaving it in would ask for it twice.
    seedOverride.value = chain.filter(v => v !== finalTE.value).join(' ');
    // The build the search took for A1, for Classic's pick under Prestige now (`classicFirstPick`).
    // `firstKey`: the instant answer's A1, for a route with no legs here (search/simulateRoute.ts `instantSimulate`).
    const firstKey = legs[0]?.key ?? opts?.firstKey;
    appliedFirstLeg = firstKey
      ? {
          targets: (planner.targetTE || '').trim().split(/\s+/).join(' '),
          key: firstKey,
          mode: opts?.firstAscension ?? usedSettings().firstAscension,
          ...(opts?.firstAscension ? { own: true } : {}),
        }
      : null;
    patchAutoPlannerSchedule({
      targetTE: planner.targetTE,
      timeOffCuts: planner.timeOffCuts ? JSON.parse(JSON.stringify(planner.timeOffCuts)) : null,
      ...(pinTo ? { startDate: planner.startDate, startTime: planner.startTime } : {}),
    });
    if (alsoGenerate) generateRequested.value++;
  }

  /** What Apply did beyond copying the chain -- time off worked into the plan -- for the panels. */
  const applyNote = ref('');
  /** Apply's warning that it built on the latest save from results priced on an older one, for the
   *  Auto Planner (Insane's Build goes straight there), while its Target TE is still that chain. */
  const olderSaveNote = ref<{ targets: string; text: string } | null>(null);
  /** Set by Insane mode's "Build this plan": the Auto Planner is not on the page yet, so it builds
   *  the plan when it mounts rather than on the `generateRequested` signal it would miss. */
  const generateWhenPlannerOpens = ref(false);

  /**
   * Price `chain` from start times across the next `days` days, every `stepMinutes`, as fresh
   * ascensions (starting virtue), skipping hours outside the player's awake schedule. The results
   * are finish INSTANTS, which is what compares across start times.
   */
  async function findBestStart(chain: number[], opts: { days?: number; stepMinutes?: number } = {}): Promise<void> {
    if (busy.value || !chain.length) return;
    error.value = null;
    const inputs = collectInputs();
    const blocking = reviewRunInputs(inputs).filter(i => i.level === 'error');
    if (blocking.length) {
      error.value = blocking[0].message;
      return;
    }
    if (integrityBlocked.value) {
      error.value = integrityNotice.value?.text ?? "This account can't be planned yet.";
      return;
    }
    const step = Math.max(15, Math.floor(opts.stepMinutes ?? 60)) * 60;
    const days = Math.max(1, Math.min(14, opts.days ?? 7));
    const schedule = isConstrained(inputs.availability) ? inputs.availability : null;
    const first = Math.ceil(inputs.planStart / step) * step;
    const starts: number[] = [];
    for (let t = first; t < first + days * 86400; t += step) {
      // You can't start a run while you're asleep, so those hours aren't worth pricing.
      if (!schedule || nextAvailable(t, schedule) === t) starts.push(t);
    }
    startSweepRunning.value = true;
    startSweep.value = {
      chain: [...chain],
      step,
      done: 0,
      total: starts.length,
      results: [],
      stoppedEarly: false,
      at: Date.now(),
    };
    try {
      startSweepPool = await createChainSearchPool(inputs, { size: workerBudget.value });
      // Code review 22 Nov 2026, rel-search-4: Stop pressed while the pool was starting had no pool to stop, and every
      // start was then priced anyway. The finally below lets the new pool go.
      if (startSweepStopped) {
        if (startSweep.value) startSweep.value = { ...startSweep.value, stoppedEarly: true };
        return;
      }
      const secs = await startSweepPool.evaluateStarts(chain, starts, { fresh: true }, (done, total) => {
        if (startSweep.value) startSweep.value = { ...startSweep.value, done, total };
      });
      startSweep.value = {
        ...startSweep.value,
        done: starts.length,
        results: starts.map((s, i) => ({ start: s, finish: secs[i] === null ? null : s + (secs[i] as number) })),
      };
    } catch (e) {
      if (startSweep.value && !startSweepStopped) error.value = describeRunError(e);
      if (startSweep.value) startSweep.value = { ...startSweep.value, stoppedEarly: true };
    } finally {
      startSweepPool?.terminate();
      startSweepPool = null;
      startSweepStopped = false;
      startSweepRunning.value = false;
    }
  }
  let startSweepStopped = false;
  function stopStartSweep(): void {
    startSweepStopped = true;
    startSweepPool?.terminate();
  }

  /** Recompute the runners-up now — for the panel, when a run is not writing batches. */
  /** Switch view and rebuild immediately -- this reads the cache the run already has, so it is
   *  instant and costs no simulation. */
  function setShortlistView(view: ViewId): void {
    shortlistView.value = view;
    refreshShortlist(true);
  }

  function rebuildShortlist(): void {
    refreshShortlist(true);
  }

  async function discardCheckpoint(): Promise<void> {
    if (!partitionHash) return;
    await clearCheckpoint(partitionHash);
    resumable.value = null;
    blockedCheckpoint.value = null;
    await pruneSaves(null);
  }

  /**
   * One reading of whatever search is running, the same shape for all four kinds, for the progress
   * bar that follows the player across tabs (RunProgressBar.vue). They already shared this store,
   * the worker pool and the simulator; what differed was where each kept its count: Smart search and
   * the Full sweep in chainsDone/chainsEstimated (the sweep also counts the chunk in flight), a date
   * search in deadlineProgress with its estimate in its panel, and a start-time sweep in startSweep.
   * Time left is only here for the chain searches (a measured s/chain); the bar works the others out
   * from how fast they've gone so far. Null when nothing is running.
   */
  const runProgress = computed<RunProgress | null>(() => {
    if (startSweepRunning.value && startSweep.value) {
      const sw = startSweep.value;
      return {
        kind: 'start-times',
        stage: `trying ${sw.chain.join(' ')} from each start`,
        done: sw.done,
        total: sw.total || null,
        unit: 'start times',
        secondsLeft: null,
        startedAt: sw.at,
        stopping: false,
        best: null,
      };
    }
    if (deadlineRunning.value) {
      const p = deadlineProgress.value;
      const done = (p?.priced ?? 0) + deadlineInBatch.value;
      const best = p?.best ?? null;
      return {
        kind: 'by-date',
        stage: p?.stage ?? '',
        done,
        total: deadlineRoutesTotal.value || null,
        percent: deadlineProgressPercent.value,
        unit: 'routes',
        // The panel's own figure (legs left over the recent rate), not the bar's routes-so-far guess.
        secondsLeft: deadlineTimeLeft.value?.seconds ?? null,
        measuring: !!deadlineTimeLeft.value?.measuring,
        startedAt: deadlineStartedAt.value,
        stopping: false,
        best: best ? { chain: [...best.chain], te: best.chain[best.chain.length - 1], at: best.reachAt } : null,
      };
    }
    if (isRunning.value) {
      const full = !!searchSpace.value;
      const done = chainsDone.value + (full ? batchDone.value : 0);
      return {
        kind: full ? 'full' : 'smart',
        // Smart search: how far into this step's batch, so a long step (the first sweep, a wide
        // slice) visibly moves: "stage 4a: solving the last checkpoint · 12 of 26".
        stage:
          !full && batchTotal.value > 1 ? `${stage.value} · ${batchDone.value} of ${batchTotal.value}` : stage.value,
        done,
        total: chainsEstimated.value ? Math.max(chainsEstimated.value, done) : null,
        unit: 'routes',
        // A Full sweep: the one time left its panel shows too, the whole queue's, over fresh chains
        // only (`sweepLeft`); the count stays the chain running's, with "chain 1 of 3" beside it.
        // A Smart search's 0 is real (it has reached what it typically prices here): no time shown, not the bar's
        // own guess from the bound.
        secondsLeft: full
          ? (sweepLeft.value?.seconds ?? null)
          : smartLeft.value && !smartLeft.value.measuring
            ? smartLeft.value.seconds
            : null,
        // No rate until real work is back: say so rather than guess from the first chains,
        // which carry each worker's start (its shared early legs) and read hours too long.
        measuring: full ? !!sweepLeft.value?.measuring : smartLeft.value?.measuring !== false,
        chain: full ? (sweepLeft.value?.chain ?? null) : null,
        queueTotal: full && sweepLeft.value?.chain ? (sweepLeft.value.chainsTotal ?? null) : null,
        startedAt: startedAt.value,
        stopping: stopRequested.value,
        best:
          bestDays.value > 0
            ? { chain: [...bestChain.value], te: finalTE.value, at: (planStartUsed.value || planStart.value) + bestDays.value * 86400 }
            : null,
      };
    }
    return null;
  });

  /**
   * IS THE RESULT ON SCREEN FROM A RUN IN THIS VISIT, ON THESE SETTINGS? (the user, egg-beta review
   * 11 Oct). A run's progress ("DONE · 61 / ~61 chains, 61 replayed") stays only while both hold; a
   * result from an earlier visit, or one the settings have since moved away from, keeps its card,
   * labelled "Your last run" with when it was found (`chainResultAt`, `deadlineResult.at`), and the
   * progress goes back to idle. `settingsKey` is the run fingerprint's settings without the player.
   */
  const settingsKey = computed(() =>
    fingerprintRun({
      playerId: '',
      planStart: planStart.value,
      currentTE: currentTE.value,
      final: finalTE.value,
      firstAscension: firstAscensionFor(),
      availability: availability.value,
      milestones: activeMilestones.value,
      deferShifts: deferShifts.value,
      siloTrick: siloTrick.value,
      humilityStay: humilityStay.value,
      ...humilityShips.value,
      timeOff: timeOffWindows(timeOff.value, planTimezone()),
      noPrestige: timeOffWindows(noPrestige.value, planTimezone()),
    })
  );
  const chainLiveKey = ref('');
  const dateLiveKey = ref('');
  // At the start and again at the end: anything a run moves itself (a pinned route start, the save's
  // TE) doesn't count as the player changing the settings.
  watch(isRunning, () => (chainLiveKey.value = settingsKey.value));
  watch(deadlineRunning, () => (dateLiveKey.value = settingsKey.value));
  const chainRunLive = computed(
    () => isRunning.value || (!!chainLiveKey.value && chainLiveKey.value === settingsKey.value)
  );
  const dateRunLive = computed(
    () => deadlineRunning.value || (!!dateLiveKey.value && dateLiveKey.value === settingsKey.value)
  );

  /**
   * Which Fastest panel the chain-search state on the store (stage, counts, best, CSV, charts) belongs
   * to: a Full sweep states its space (`searchSpace`), a Smart search clears it. The two panels share
   * these fields, so each shows them only when they are its own: a finished Full sweep's "done" and
   * answer used to show on Simple as if Simple had found them, and the other way round.
   */
  const chainRunKind = computed<'smart' | 'full'>(() => (searchSpace.value ? 'full' : 'smart'));

  // Keep the run's latest figures for the phone: they are gone from `runProgress` by the time the
  // run's last word is built. A progress change also sends the phone's beat when one is due, so a hidden
  // tab whose timers are throttled still reports while its workers work.
  watch(runProgress, p => watchLinkNoteProgress(p && p.kind !== 'start-times' ? p : null), { flush: 'sync' });

  /** Stop whatever is running, keeping its best so far: one Stop for the bar, whichever kind it is. */
  function stopRun(): void {
    if (startSweepRunning.value) stopStartSweep();
    else if (deadlineRunning.value) stopDeadline();
    else if (isRunning.value) stop();
  }

  // A run that isn't part of a Full sweep queue replaces the queue's table (the panel used to do this,
  // but only while it was on screen).
  watch(isRunning, running => {
    if (running && sweepQueue.value.at < 0) sweepQueue.value.results = [];
  });

  /**
   * The Limits box follows the instant answer (Jordan, 14 Oct: Allan's Fast ran inside 5-8 while the
   * instant answer's best was 4): the fields the player has not set read 3 to one more than its count
   * (`limitsCount`: the route its box leads with under Prefer fewer, else the fastest, `suggestedCount`,
   * which InstantRoute sets fastest first, by the exact check once in, under its ascensions range ("From … to …");
   * Jordan, 22 Oct 2026, it was two either side). Only while nothing runs or is being carried on: a run keeps the
   * limits it started with, and the next idle moment catches up.
   */
  // At the end of the store: `busy` reads refs declared after `suggestedCount`.
  watch(
    [limitsCount, busy, limitsTouched],
    () => {
      const now = { min: minPrestiges.value, max: maxPrestiges.value };
      const next = followLimits(now, limitsCount.value, limitsTouched.value, !busy.value);
      if (next.min !== now.min) minPrestiges.value = next.min;
      if (next.max !== now.max) maxPrestiges.value = next.max;
    },
    { immediate: true }
  );

  return {
    /** The chain search's own settings (its hours and time off among them), null before one ran or was
     *  loaded: the result says what it was priced with (lib/pricedWith.ts), never the live setup. */
    runSettingsUsed,
    /** The coarse scan's chain count at the current limits (shown beside "Find a starting chain"). */
    coarseChains,
    lastAutoSend,
    errorIsIntegrityNotice,
    runProgress,
    chainRunKind,
    chainRunLive,
    dateRunLive,
    chainResultAt,
    chainRunSaveAt,
    chainResultOwner,
    stopRun,
    provisionalRows,
    runElsewhere,
    refreshRunElsewhere,
    bestSoFar,
    shareWithdrawn,
    withdrawShareConsent,
    owedRow,
    carriedYesHolds,
    bestSoFarSending,
    bestSoFarStatus,
    bestSoFarWait,
    bestSoFarAutoLine,
    /** What the last progress send carried (read by the tests and the status line). */
    bestSoFarAuto,
    autoTick,
    beginBestSoFar,
    endBestSoFar,
    agreeBestSoFar,
    askBestSoFar,
    bestSoFarSettled,
    sendBestSoFar,
    sweepQueue,
    persistQueue,
    crashedQueue,
    suggestedCount,
    rangeCount,
    limitsCount,
    suggestedRoute,
    instantRoutes,
    pricedCounts,
    instantSeed,
    otherCountsPlan,
    runCounts,
    submitsWhenDone,
    deadlineEstimate,
    deadlineEstimateNow,
    deadlineRoutesTotal,
    deadlineProgressPercent,
    deadlineRoutesPerSet,
    deadlineTimeLeft,
    deadlineRunSimple,
    deadlineLegSims,
    // settings
    effort,
    finalTE,
    commitFinalTE,
    firstAscension,
    firstAscensionChoice,
    firstAscensionFromClassic,
    setFirstAscension,
    firstAscensionFor,
    continueStartRule,
    firstAscensionState,
    restoreFirstAscension,
    classicFirstPick,
    classicFirstPickChanged,
    forceContinue,
    sweepTag,
    runNote,
    timeOff,
    noPrestige,
    errorBeforeStart,
    runNotes,
    pin,
    pinUsed,
    minPrestiges,
    limitsTouched,
    followInstantLimits,
    limitsFollowing,
    markLimitTouched,
    setLimits,
    maxLastOverride,
    maxPrestiges,
    scheduleEnabled,
    availableFrom,
    availableTo,
    availableDays,
    blockedHours,
    weekBlocked,
    availability,
    availabilityLabel,
    deferShifts,
    siloTrick,
    humilityStay,
    humilityShips,
    humilityShipsOn,
    planStartUsed,
    resultsPlanStart,
    scheduleIsEmpty,
    milestones,
    activeMilestones,
    droppedMilestones,
    bestMissed,
    noFeasibleChain,
    // live state
    isRunning,
    stopRequested,
    error,
    stage,
    detail,
    chainsDone,
    chainsReplayed,
    batchDone,
    batchTotal,
    suspendedSeconds,
    runMinutes,
    runCost,
    alreadySubmitted,
    sentRecord,
    mineRows,
    loadMineRows,
    fastestOnBoard,
    deadlineOnBoard,
    pendingOnBoard,
    nameToClaim,
    claimableName,
    chainsEstimated,
    bestChain,
    bestDays,
    bestLegs,
    lastCompletedStage,
    stoppedEarly,
    workersInPool,
    secondsPerChain,
    rateWorkers,
    rateSource,
    benchmarking,
    benchmarkError,
    benchmarkedAt,
    benchmarkChainCount,
    resumable,
    keepAwake,
    backgroundWorkers,
    tabHidden,
    // derived
    progressFraction,
    secondsRemaining,
    sweepLeft,
    currentTE,
    planStart,
    planStartIsNow,
    startWait,
    startProvenanceNow,
    planStartRestoreNote,
    settingsRestoreNote,
    setupLoaded,
    setupRemembered,
    setupIsRemembered,
    loadSetupFor,
    applyOnlineSetup,
    setupNow,
    applySetup,
    resetSetupToDefaults,
    muteSetupMemory,
    setupMuted,
    pinPlanStart,
    resumeInputsKey,
    blockedCheckpoint,
    preparing,
    busy,
    settleBackground,
    interrupted,
    runSaves,
    runSaveFor,
    promoteInterrupted,
    discardInterruptedRun,
    lastCrash,
    dismissCrash,
    blackBoxMark,
    blackBoxEnd,
    blackBoxReport,
    deadlineRunning,
    deadlineProgress,
    deadlineRunDeadline,
    deadlineRunPlan,
    deadlineResult,
    deadlineResultOwner,
    savedAnswers,
    refreshSavedAnswers,
    saveCurrentAnswer,
    currentAnswerSaved,
    openSavedAnswer,
    removeSavedAnswer,
    keptSaves,
    entrySaveState,
    useEntrySave,
    entrySaveFile,
    loadSaveFile,
    olderSaveError,
    deadlineUnfinished,
    deadlineStartedAt,
    deadlineInBatch,
    deadlineCsv,
    deadlineCsvChunksNow,
    sendDeadlineAnswer,
    beginLight,
    buildLightSubmission,
    lightCsvChunks,
    lightSent,
    sendLightResult,
    pendingSends,
    sendPending,
    dropPending,
    dropDeadlineSends,
    refreshPendingSends,
    pendingKeyFor,
    resultSending,
    keepingResult,
    endResultSend,
    runNoteUsed,
    workersByHand,
    setWorkersByHand,
    longRunWorkers,
    longRunNote,
    useLongRunWorkers,
    fitWorkersToRun,
    diagnosticsLine,
    loadDeadlineState,
    startDeadline,
    resumeDeadline,
    discardDeadlineRun,
    stopDeadline,
    restoreDeadlineResult,
    resultsFromOlderSave,
    olderSaveNote,
    recheckingLatest,
    latestRecheck,
    recheckOnLatestSave,
    resetPlanStartTo,
    finishedCleanly,
    seedChain,
    seedIssue,
    seedTidyNote,
    fitSeedToLimitsNow,
    savedRuns,
    refreshSavedRuns,
    saveCurrentRun,
    currentRunSaved,
    openSavedRun,
    deleteSavedRun,
    seedOverride,
    estimateForCurrentSettings,
    smartEstimate,
    findSeedFirst,
    coarseLog,
    runLog,
    csvRows,
    shortlist,
    topPricedRoutes,
    pricedChains,
    pricedCount,
    chartsWanted,
    chartShown,
    setChartShown,
    chartOnScreen,
    chartMounted,
    refreshChartData,
    drawCharts,
    releaseCharts,
    heat,
    shortlistView,
    setShortlistView,
    // actions
    start,
    startExhaustive,
    benchmarkMachine,
    restoreBenchmark,
    stop,
    checkResumable,
    discardCheckpoint,
    runStartedAt,
    searchSpace,
    runKindUsed,
    buildRunDiagnostics,
    setupIssues,
    saveAgeNote,
    saveClock,
    setupFacts,
    backupTE,
    plannerTE,
    saveNotReady,
    resultIssues,
    resultContradictions,
    continueWarning,
    buildUpClause,
    integrityWait,
    integrityLowTe,
    singleAscensionAsked,
    integrityChecking,
    integrityNotice,
    integrityBlocked,
    staleBackupAccepted,
    staleBackupBlocked,
    probeIntegrity,
    buildUpTails,
    liveFreshBuilds,
    openedRun,
    crashedRun,
    resumeCrashedRun,
    canResumeOpenedRun,
    resumeBlocker,
    resumeOpenedRun,
    workerBudget,
    /** Safari started below the player's worker count (lib/safariWorkers.ts): Setup's note, or null. */
    safariStart,
    machineThreads,
    legDetailBudget,
    legsHeld,
    legDetailBytes,
    exportCsv,
    exportCsvChunks,
    streamFullCsv,
    fastestUploadCsv,
    deadlineUploadGz,
    sendFullCsv,
    setBigCsvPlatform,
    bigCsvState,
    withRechecks,
    setLegSpill,
    setLegSpillOpener,
    legSpillStatus,
    csvHasEveryRoute,
    xlsxOffered,
    legSpillInfo,
    buildRunSubmission,
    buildDeadlineSubmission,
    startSweep,
    startSweepRunning,
    findBestStart,
    stopStartSweep,
    cteParts,
    accountPartition,
    saveAccountKey,
    otherAccountKeys,
    deadlineWorkerSeconds,
    sendSubmission,
    safeResultKey,
    claimName,
    prepareRechecks,
    pendingTable,
    retryTable,
    submitUrl,
    sendUrl,
    boardSendSeparate,
    leaderboardUrl,
    // The search's inputs as they stand: the precompute tool (scripts/precompute.ts) builds its
    // table from exactly what a search here would be given.
    collectInputs,
    submissionFilename,
    readInventory,
    progression,
    csvFilename,
    applyChain,
    generateRequested,
    applyNote,
    generateWhenPlannerOpens,
    rebuildShortlist,
  };
});
