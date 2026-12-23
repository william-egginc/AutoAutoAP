/** Where things are. As a folder of the planner's repository (tools/farm-simulator) nothing needs setting; each path can be set in the environment. */
import { existsSync } from 'node:fs'; import { homedir } from 'node:os'; import { resolve } from 'node:path'; import { createRequire } from 'node:module';
const HOME = resolve(new URL('.', import.meta.url).pathname), first = (...l) => l.find(p => p && existsSync(p)) ?? l.at(-1), P = '/wasmegg/ascension-planner';
export const SIM_HOME = HOME + '/';
/** The planner's source: prices, effects, the save format, drop counts. */
export const PLANNER = process.env.PLANNER_ROOT ?? (existsSync(resolve(HOME, '../..') + P) ? resolve(HOME, '../..') : homedir() + '/code/AutoAutoAP-beta2');
/** The collector's code. */
export const COLLECTOR = process.env.COLLECTOR_DIR ?? first(homedir() + '/code/aaap-tools/worktrees/collector-nick' + P + '/collector', PLANNER + P + '/collector');
/** Game saves (JSON) offered in the game's list. Put your own in data/saves; they never leave this computer. */
export const SAVES = (process.env.SIM_SAVES ?? first(homedir() + '/code/aaap-tools/saves', HOME + '/data/saves')).replace(/\/?$/, '/');
/** The instant answer's tables, if you have built or downloaded any. Without them the site falls back to its slower ways. */
export const TABLES = process.env.SIM_TABLES ?? first(homedir() + '/code/AutoAutoAP-beta' + P + '/dist/precompute', PLANNER + P + '/dist/precompute');
/** Playwright, for the browser checks: npm install playwright here, or set PLAYWRIGHT_FROM to a package.json beside one. */
export const playwright = () => createRequire(process.env.PLAYWRIGHT_FROM ?? first(homedir() + '/code/aaap-tools/harness-r7/package.json', HOME + '/package.json'))('playwright');
