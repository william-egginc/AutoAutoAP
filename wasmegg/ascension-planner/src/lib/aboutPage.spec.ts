/**
 * public/about.html (About and privacy) says things that must stay true of the code: no player ID in it,
 * the counters named while they load, the retention times the collector uses, the relay storing nothing,
 * and the removal wording. If one of these fails, change the page and the code together.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCRIPT_ORIGINS, securityTxt } from './securityHeaders';
import { AUTO_FOLLOW_FIRST } from './followPolicy';

const root = new URL('../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const about = read('public/about.html');
const text = about.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('About and privacy page', () => {
  it('has no player ID and no real name in it', () => {
    expect(about).not.toMatch(/EI\d{16}/);
    expect(about).not.toMatch(/William(?!the5thc)/);
  });

  it('names both counters while they are allowed to load, and says no cookies only while none are set', () => {
    expect(/goatcounter/i.test(read('index.html'))).toBe(true);
    expect(about).toContain('GoatCounter');
    expect(SCRIPT_ORIGINS.some(o => o.includes('static.cloudflareinsights.com'))).toBe(true);
    expect(about).toContain('Cloudflare Web');
    expect(about).toContain('No cookies');
    expect(read('src/main.ts') + read('src/App.vue')).not.toContain('document.cookie');
    expect(read('collector/worker.js')).not.toMatch(/set-cookie/i);
  });

  it('says an online save is removed after 180 days without use, what counts, what stays, and what is kept for it (6 Dec 2026, Jordan OK option B)', () => {
    const tight = text.replace(/ ([,.)])/g, '$1');
    // Option B (Jordan, 6 Dec 2026): the calendar plan and saved link are named, inside a calendar-feed pair.
    expect(tight).toContain('What is removed: your followed routes and your starting TE, tracker ticks and plan, calendar plan and saved calendar link, after 180 days without use.');
    expect(text).toContain('What counts as use: the planner reading or saving your online data, in any browser. One day is enough to start the 180 days again.');
    expect(tight).toContain('What is not removed: Setup and sharing choices, saved instant answers, and everything for an account with a calendar link in use. A link is in use until a calendar app has gone 90 days without checking it (7 days if it never did).');
    expect(text).toContain('Your own copy in a browser is never touched. After a removal you start fresh the next time you save.');
    expect(text).toContain('For this the planner keeps only your scrambled account code and the time you last used it, never your player ID.');
    // Held until the live date is known (orchestrator, 6 Dec 2026).
    expect(text).not.toContain('Nothing is removed in the first 180 days');
  });

  it('gives the retention the collector uses', () => {
    const worker = read('collector/worker.js');
    expect(worker).toMatch(/EXTRA_TTL_SECONDS = 180 \* 24 \* 60 \* 60/);
    expect(worker).toMatch(/INSTANT_TTL_SECONDS = 180 \* 24 \* 60 \* 60/);
    expect(read('collector/watch.js')).toMatch(/not updated in 7 days/);
    expect(about).toContain('180 days');
    expect(about).toContain('7 days after the last update');
  });

  it('says the relay stores and logs nothing only while its code has no storage, bindings or logging', () => {
    expect(text).toContain('It stores nothing, logs nothing, and only talks to the game');
    const relay = read('../_proxy/index.js');
    expect(relay).not.toMatch(/console\.|\benv\b|caches\.|\bKV\b|\bD1\b|\bR2\b/);
    // The only places it forwards to: the game's own hosts.
    const origins = [...relay.matchAll(/proxiedOrigin !== '([^']+)'/g)].map(m => m[1]);
    expect(origins.length).toBeGreaterThan(0);
    expect(origins.every(o => /auxbrain/.test(o))).toBe(true);
  });

  it('has the removal wording: hide from the public, show again, and the Discord contact', () => {
    expect(text).toContain('Hide from the public');
    expect(text).toContain('Show again');
    expect(text).toContain('stops other people downloading their CSV');
    expect(text).not.toMatch(/no delete button/i);
    expect(read('collector/worker.js')).toContain('Contact Williamthe5thc on Discord');
    expect(about).toContain('Williamthe5thc');
  });

  it('says the CSV needs the agreement first, and links security.txt that points to GitHub issues', () => {
    expect(text).toContain('Nothing is sent until you tick the agreement');
    expect(text).toContain('"Send my CSV too" starts ticked');
    expect(about).toContain('/.well-known/security.txt');
    expect(securityTxt()).toMatch(/Contact: https:\/\/github\.com\/.+\/issues/);
  });

  it('says what goes without the leaderboard tick or without a press: a sweep upload, auto-follow, the version (25 Oct 2026)', () => {
    expect(text).not.toContain('only when you press a button');
    expect(text).toContain(
      'One exception: Science › Submit a sweep sends a public row and its CSV when you press Submit this sweep'
    );
    expect(text).toContain('Submit this sweep , without that tick.');
    // Science › Submit a sweep (explorer/SweepUpload.vue): the row to /submit, then its CSV, with no consent in between.
    const upload = read('src/explorer/SweepUpload.vue');
    expect(upload).toContain('res = await fetch(`${props.base}/submit`, {');
    expect(upload).not.toMatch(/useConsent|consentAgreed/);
    if (AUTO_FOLLOW_FIRST)
      expect(text).toContain(
        'Some things are sent without a press. The route you follow can be saved online by itself: the first answer for Fastest to 490 TE and for Egg Day 2027, when you follow nothing for that goal'
      );
    else expect(text).not.toContain('The route you follow can be saved online by itself');
    expect(text).toContain(
      'And each open copy of the page sends its version, at most once a day, unless your browser sends Global Privacy Control or Do Not Track'
    );
  });

  it('names the study record and what it holds, and says it is never sent (22 Oct 2026)', () => {
    expect(text).toContain(
      'This browser keeps your answer in a record called aap.study . It holds the answer (yes, no thanks or withdrawn), when you answered, the ticks, whether you chose a name or to stay anonymous, and a scrambled tag for each account that answered, made in this browser so it never shows the player ID. It holds no player ID and no name, and it is never sent.'
    );
    // What it says must stay true: the record's own fields (lib/study.ts storedStudy).
    const study = read('src/lib/study.ts');
    expect(study).toContain('answer: rec.answer,');
    expect(study).toContain('accounts: { ...rec.accounts },');
    expect(study).toContain("export const STUDY_KEY = 'aap.study';");
  });

  it('says a public row has the hours, the time off and the start weekday, as the collector keeps them', () => {
    expect(text).toContain(
      'If you set them, the row also has your awake hours (the times of day you said you are awake, shown in the Schedule column) and the days you marked as time off. It always has the weekday your plan starts on. Rows are public.'
    );
    expect(text).toContain('Last updated Nov 29, 2026.');
    // The fields behind those words: sent by the planner, and kept on the public row by the collector.
    const sub = read('src/search/submission.ts');
    expect(sub).toContain('window: isConstrained(i.availability) ? describeAvailability(i.availability) : null,');
    expect(sub).toContain('...(i.timeOff?.length ? { timeOff: i.timeOff.map(w => ({ ...w })) } : {}),');
    expect(sub).toContain('startWeekday: weekdayIn(i.planStart, tz),');
    const worker = read('collector/worker.js');
    const pick = worker.slice(worker.indexOf('function pickSubmission('));
    for (const f of ['window:', 'startWeekday:', 'timeOff: timeOffList(s.timeOff)']) expect(pick).toContain(f);
  });
  it('says a row and a shared check say where the plan started from, as the planner and the collector keep it (22 Oct 2026)', () => {
    expect(text).toContain(
      "A row also says where the plan started from: whether the planner used a save it had just fetched, the save kept in this browser, a save file, a saved Manual plan or an account switch; the Truth Eggs your save has claimed and the ones still pending for each egg, kept apart; your save's time and a short code made from that time and your eggs, never from your player ID; the eggs delivered for each egg at the start; whether the plan starts now, at a time you set, or at a time handed over from a search; and how long the page had been open and how old the planner's version was."
    );
    expect(text).toContain('with the same note as a row on where it started from');
    // The fields behind those words.
    const prov = read('src/search/startProvenance.ts');
    expect(prov).toContain("export const START_SOURCES = ['fresh', 'stored', 'file', 'draft', 'switch'] as const;");
    expect(prov).toContain("export const PLAN_START_SOURCES = ['now', 'override', 'handoff'] as const;");
    expect(read('src/search/submission.ts')).toContain('...(start ? { start } : {}),');
    const worker = read('collector/worker.js');
    expect(worker.slice(worker.indexOf('function pickSubmission('))).toContain('start: startBlock(s.start),');
    expect(worker).toContain("const START_SOURCES = ['fresh', 'stored', 'file', 'draft', 'switch'];");
  });

  it('says what the instant answer and the private search results send (23 Oct 2026)', () => {
    expect(text).toContain(
      'If you tick "Share my Instant Answer with my runs" (on My Runs), a row you send also has your instant answer for that run: the route (the stops), the finish date, the TE, and when it was worked out. It is shown on your public run so others can compare. Without that tick it is not sent.'
    );
    expect(read('src/stores/chainSearch.ts')).toContain("if (payload.baseline || !consentAgreed('shareBaseline')) return payload;");
    expect(text).toContain(
      "the best result of a Fast, Exact or Custom search on your account for the same goal (it is in the record's exact field, which before Oct 23, 2026 held the price of the instant answer's own route)"
    );
    expect(text).toContain('They are anonymous, sent only with that consent, and never shown publicly.');
    expect(text).toContain('Last updated Nov 29, 2026.');
    expect(text).not.toContain('Keep sharing my checks');
  });

  it('says each open page sends only its version, at most once a day, kept as a count for 30 days (24 Oct 2026)', () => {
    expect(text).toContain(
      'Each open copy of the planner tells our server which version it is, at most once a day: just the version, nothing else. We keep only a count per version per day, for 30 days, so we know when old versions are still in use. If your browser sends Global Privacy Control or Do Not Track, nothing is sent.'
    );
    expect(text).toContain('Version counts 30 days, then deleted.');
    // What it says must stay true: the page sends the build id alone, once a day, not with GPC or DNT ...
    const page = read('src/lib/buildCount.ts');
    expect(page).toContain('body: build,');
    expect(page).toContain("referrerPolicy: 'no-referrer',");
    expect(page).toContain('if (store && sentOn(raw, build!, day)) return stop();');
    expect(page).toContain('if (nav.globalPrivacyControl === true) return true;');
    // ... and the collector keeps a count per day and build, 30 days, nothing else.
    expect(read('collector/migrations/0003_buildcount.sql').replace(/--.*\n/g, '').replace(/\s+/g, ' ').trim()).toBe(
      'CREATE TABLE IF NOT EXISTS build_counts ( day TEXT NOT NULL, build TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, build) ) WITHOUT ROWID;'
    );
    expect(read('collector/buildcount.js')).toContain('export const BUILD_KEEP_DAYS = 30;');
    const setup = read('src/components/auto/YourSetup.vue').replace(/\s+/g, ' ');
    expect(setup).toContain(
      'is sent to the planner\'s server at most once a day: just the version, nothing else, so the maintainer knows when old versions are still in use. Global Privacy Control or Do Not Track turns it off.'
    );
  });

  it('says the route you follow is saved online under a code made from the ID, what is stored and how to restore (23 Oct 2026)', () => {
    expect(text).toContain(
      'the route you follow for that goal is saved online, under a code made from your player ID. That is so another device shows your route when you enter your ID there'
    );
    expect(text).toContain('Anyone who knows your player ID can make the same code, so they can see the route you follow, and change it.');
    expect(text).toContain(
      "If it couldn't be saved when you pressed it (you were offline, say), it is saved once the next time your account is loaded, unless a newer one is saved online by then."
    );
    expect(text).toContain(
      "If it still isn't saved, My Runs, Right now, says so under the route, with Save it online"
    );
    expect(text).toContain(
      'when a page loads, a route you follow in this browser that is newer than the one saved online for that goal is saved too, once, so the newest route you followed wins on every device. Nothing else saves it.'
    );
    // The first answer becoming the follow (lib/followPolicy.ts, 24 Oct 2026): there exactly while the constant is on.
    const auto =
      'The first answer for Fastest to 490 TE and for Egg Day 2027 becomes the route you follow and is saved online, unless you already follow one.';
    if (AUTO_FOLLOW_FIRST) {
      expect(text).toContain(auto);
      expect(text).toContain(
        'That is the instant answer as its box shows it, or a Fast, Exact or Custom run that becomes your route on My Runs, Right now, whichever comes first.'
      );
      expect(text).toContain('Every other goal (another Highest TE by a date, a Fastest to N TE target of your own) is saved when you press Follow this route');
      expect(text).toContain('so a route you follow on another device is never replaced. After that, a better answer only asks you');
    } else expect(text).not.toContain('The first answer for Fastest to 490 TE');
    expect(text).not.toContain('When you are not following another route for a goal');
    const setup = read('src/components/auto/YourSetup.vue');
    expect(setup).toContain('It is saved when you press Follow this route,');
    expect(setup).toContain('v-if="AUTO_FOLLOW_FIRST"');
    expect(setup.replace(/\s+/g, ' ')).toContain(
      'The first answer for {{ fastestName(store.finalTE) }} and for Egg Day {{ CLOUD_EGG_DAY_YEAR }} becomes the route you follow and is saved online, unless you already follow one; other goals are saved when you press Follow. After that, a better answer only asks you.'
    );
    expect(text).not.toContain('not loading your account');
    expect(text).toContain(
      'What is stored: the route (the stops), the goal, when you set it, where it came from (the instant answer, a Fast, Exact or Custom run, or picked by hand), when the plan starts and when it finishes, its TE and time to spare, the awake hours window you used, the time of your save, and the simulator and planner version. Never your player ID or a name. Your days, time off and no prestige days are not stored.'
    );
    expect(text).toContain('The last 5 versions for each goal are kept. To put an earlier one back, open Earlier versions');
    expect(text).toContain('The routes you follow Removed after 180 days in which you have not used it (see below). The last 5 versions of each goal, for up to 8 goals.');
    expect(text).toContain('Last updated Nov 29, 2026.');
    // What it says must stay true: the key made in the browser from the ID, the value's fields, Follow the only write.
    const cloud = read('src/lib/followCloud.ts');
    expect(cloud).toContain("export const FOLLOW_KEY_PREFIX = 'aaap-follow-v1:';");
    expect(cloud).toContain("const id = (playerId ?? '').trim().toUpperCase();");
    expect(cloud).toContain('export const FOLLOW_VERSIONS = 5;');
    for (const f of ['chain', 'planStart', 'source', 'at', 'finish', 'endTE', 'spareSeconds', 'hours', 'saveTime', 'simVersion', 'build'])
      expect(cloud).toMatch(new RegExp(`\\n  ${f}\\??: `));
    expect(cloud).not.toMatch(/\n  (label|name|playerId|eiUserId)\??: /);
    const store = read('src/stores/follow.ts');
    expect(store.match(/putFollow\(/g)?.length).toBe(1);
    expect(store.indexOf('putFollow(')).toBeGreaterThan(store.indexOf('async function saveOnline('));
    // follow() and Right now's "Save it online" (saveNow, a press): the only two saves of a goal's route besides the
    // next load's one retry.
    expect(store.match(/saveOnline\(goalKey, f\)/g)?.length).toBe(2);
  });
  it('says your choices and Setup are saved online under the follow code, who can read them, and the limits (26 Oct 2026)', () => {
    // The Collector chat's draft (aaap-tools/notes/prefs-about-draft.md).
    expect(text).toContain(
      'Your sharing choices (the Help improve the planner answer, what you agreed to send, and whether you are credited by a name or stay anonymous) and your Setup (awake hours and the days they apply to, time off, no prestige days, your target TE and your time zone) are saved online, under the same code made from your player ID that the route you follow uses.'
    );
    expect(text).toContain('Anyone who knows your player ID can make the same code, so they could read these choices, and change them.');
    expect(text).toContain(
      'What is stored: the answers and ticks, the name you chose to be credited by (only if you chose a name), when you answered, and the Setup values above. Never your player ID. The settings for This computer (workers, memory, the per-ascension detail) and the Stepping away? choices are not stored. The last 5 versions of each are kept, and at most 30 changes an hour are saved.'
    );
    expect(text).toContain('Your choices and Setup are saved online only when you change them, and read whenever you load an account');
    expect(text).toContain('Your choices and Setup No time limit. The last 5 versions of each.');
    const setup = read('src/components/auto/YourSetup.vue').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(setup).toContain(
      'Your choices and Setup are saved online : your consent choices and your Setup (awake hours, time off, no prestige days, target TE and time zone) are saved under the same code as the route you follow, made from your player ID. Anyone who knows your player ID can read and change them. Never the ID itself, and a name only if you chose to be credited by name. The last 5 versions of each are kept, and at most 30 changes an hour are saved.'
    );
    // What it says must stay true: the follow key, the 5 versions, the 30 an hour, no "This computer" settings.
    const cloud = read('src/lib/prefsCloud.ts');
    expect(cloud).toContain('export const prefsKey = followKey;');
    expect(cloud).toContain('export const PREFS_VERSIONS = 5;');
    expect(cloud).toContain('export const PREFS_WRITES_PER_HOUR = 30;');
    expect(cloud).not.toMatch(/\n  (workers|memory|memoryCap|playerId|eiUserId)\??: /);
    expect(cloud).toContain("if (c.credit === 'name' && name) value.nickname = name;");
    // Only the sharing consents go online (not the Stepping away? ones), and Setup has no field for the detail setting.
    expect(cloud).toContain(
      "export const SYNCED_CONSENTS = ['leaderboard', 'sendCsv', 'diagnosticsDefault', 'keepSharingChecks', 'shareBaseline', 'shareTableUse'] as const;"
    );
    const setupShape = cloud.slice(cloud.indexOf('export interface CloudSetup {'), cloud.indexOf('export type CloudPrefValue'));
    expect(setupShape).not.toMatch(/leg|detail|budget|workers/i);
  });

  it('says each instant answer is saved online under the follow code, scrubbed, what it holds, 8 an account (27 Oct 2026)', () => {
    expect(text).toContain('Each instant answer worked out on the page is saved online (see Your instant answers, saved online ).');
    expect(text).toContain('Your newest instant answers are also saved online');
    expect(text).toContain(
      'When an instant answer is kept in this browser (worked out, or shown again from what it kept), it is also saved online, under the same code made from your player ID that the route you follow uses. That is so another device or a private window, which has no answer of its own yet, shows yours at once, marked "From &lt;time&gt;, checking…", while it works the answer out again. My Runs also uses it to price your route meanwhile. Anyone who knows your player ID can make the same code, so they could read these answers, and change them.'
    );
    expect(text).toContain(
      "What is stored: the answer as its box shows it (the route, its stops, times and TE, and the lines worked out with it), which instant answer data it came from (for data made for your account, the gear it was made for), the maxed gear what-if and your last Fast, Exact or Custom result for that goal if there are any, the time of your save and each egg's TE in it, and how it was priced: your starting TE and start time, your first ascensions, and the Setup it was worked out with (awake hours, whether shifts are held, time off, no prestige days, the first ascension, your target TE and your time zone)."
    );
    expect(text).toContain(
      'Before it is packed, the planner replaces anything shaped like a player ID, and an answer that still has one is not sent. Never your player ID, a name or your game save. If it is too big (over 64 KB packed), the pricing and then the extras are left out; if it is still too big, it is not saved.'
    );
    expect(text).toContain(
      "It is saved a few seconds after a new answer is kept, never while a search is running, and not again when the same answer is already online. At most 30 are saved an hour. Up to 8 answers are kept for each account (one for each goal, save and Setup); a ninth replaces the one saved longest ago. They are read only when this browser has no answer for that goal, once per page load. The Save online switch in Setup turns it off. If the planner's server can't be reached, nothing is shown from online, the answer is worked out as before and kept in this browser, and it is not saved online until a later answer is."
    );
    expect(text).toContain('Your instant answers No time limit. Up to 8 for each account; a new one replaces the one saved longest ago.');
    // What it says must stay true: the follow key, the scrub before gzip, the caps, the fields, the one write.
    const cloud = read('src/lib/answersCloud.ts');
    expect(cloud).toContain("import { hasPlayerId } from './followCloud';");
    expect(cloud).toContain("return text.replace(/EI\\d{16}/gi, 'EI-');");
    expect(cloud).toContain('const json = scrubIds(JSON.stringify(t));');
    expect(cloud).toContain('if (hasPlayerId(json)) return null;');
    expect(cloud).toContain('if (!text || hasPlayerId(text)) return null;');
    expect(cloud).toContain('export const ANSWERS_MAX_GZ = 65_536;');
    expect(cloud).toContain('export const ANSWERS_MAX_ENTRIES = 8;');
    expect(cloud).toContain('export const ANSWERS_WRITES_PER_HOUR = 30;');
    expect(cloud).toContain('export const ANSWERS_DEBOUNCE_MS = 5000;');
    expect(cloud).toContain('if (a.pricing) tries.push({ ...a, pricing: null });');
    expect(cloud).toContain("tries.push({ ...a, pricing: null, snap: { ...s, bracket: null, gains: [], whatIf: null, search: null } });");
    expect(cloud).toContain('if (this.synced.get(e) === o.at) {');
    expect(cloud).toContain('if (this.env.busy()) {');
    const store = read('src/stores/answers.ts');
    expect(store).toContain('return useFollowStore().cloudKey;');
    expect(store).not.toMatch(/consent|useConsent/i);
    expect(read('src/stores/follow.ts')).toContain("const k = id ? await followKey(id).catch(() => '') : '';");
    const route = read('src/components/auto/InstantRoute.vue');
    expect(route.match(/answersCloud\.offer\(/g)?.length).toBe(1);
    expect(route).toContain('answersCloud.offer({ goal: m.goal, backupTime: m.backupTime, snapKey, tables: runTables, at: snap.at, snap, pricing: pricingRecordNow() });');
    expect(route.indexOf('offerCloud(snap);')).toBeGreaterThan(route.indexOf('function saveSnapshot('));
    // ", checking" with its moving dots (spec-dots, 1 Nov 2026).
    expect(route).toContain(`From {{ show(staleAt / 1000) }}{{ staleOlder ? ' (older version)' : '' }}<template v-if="status === 'loading'">, checking<AnimatedDots /></template>`);
    // The pricing record and the snapshot's account are hashes, never the ID.
    expect(read('src/search/runSaves.ts')).toContain("return id ? hash53(`account:${id}`) : '';");
  });

  it('says where per-ascension detail is kept on disk, the 10-minute download copy, and what a send carries (26 Oct 2026)', () => {
    expect(text).toContain(
      "A search's per-ascension detail is kept in a file in this browser, so the downloaded CSV can have every route's detail, not only the fastest routes set by Keep per-ascension detail for N fastest routes (Setup › This computer)."
    );
    expect(text).toContain(
      'There is one file for each account and screen, named like aaap-legs/legs-fastest-&lt;code&gt;.spill . The code is made from your player ID, not the ID itself.'
    );
    expect(text).toContain('Download CSV writes the full file through this storage too, and that copy is removed 10 minutes later.');
    expect(text).toContain('Nothing in these files leaves your computer, except what a send includes');
    expect(text).toContain('The command line keeps its own file, legs.spill , on the computer it runs on.');
    expect(text).toContain(
      'The CSV of the routes the search priced, with each route\'s total time. It has the per-ascension times for the top 20,000 routes only (5,000, or none, if the file would be too big to send), not the full file that Download CSV saves.'
    );
    expect(text).not.toContain('The CSV of every route the search priced');
    // What it says must stay true: the file names, the 10 minutes, and the 20,000 / 5,000 / none of a send.
    expect(read('src/workers/legSpill.protocol.ts')).toContain("export const LEG_SPILL_DIR = 'aaap-legs';");
    expect(read('src/lib/legSpillOpfs.ts')).toContain('return `legs-${kind}-${partitionHash.slice(0, 32)}.spill`;');
    expect(read('src/lib/legSpillText.ts')).toContain('export const DOWNLOAD_FILE_TTL_MS = 10 * 60_000;');
    expect(read('src/search/csv.ts')).toContain('export const DEADLINE_LEG_ROUTES = 20000;');
    const store = read('src/stores/chainSearch.ts');
    expect(store.match(/for \(const legRoutes of \[DEADLINE_LEG_ROUTES, Math\.floor\(DEADLINE_LEG_ROUTES \/ 4\), 0\]\)/g)?.length).toBe(2);
    expect(read('scripts/siteRun.ts')).toContain('legs.spill');
  });

  it("says what My Runs' quiet save check sends: the same request as loading a save, through the relay (26 Oct 2026)", () => {
    expect(text).toContain(
      "My Runs also checks, quietly, whether the game's server has a newer save than the one loaded. It makes the same request as loading your save: your player ID goes through the same relay to the game's server, and your save comes back. The planner keeps only the save's time, and only until you close or reload the page."
    );
    expect(text).toContain(
      'It checks once per page load for each account, and not when you are offline or your save is under 10 minutes old. Nothing goes to the planner\'s own server.'
    );
    // What it says must stay true: Load's own request, only the time kept, the 10 minutes.
    const check = read('src/lib/serverSave.ts');
    expect(check).toContain('const { backup } = await requestSave(playerId, o.request ? { request: o.request } : {});');
    expect(check).toContain('known.set(hash, { checkedAt: Math.floor(o.nowSeconds), serverBackupTime: t });');
    expect(check).toContain('export const QUIET_CHECK_MIN_AGE_S = 10 * 60;');
    expect(check).toContain("export const NEWER_ON_SERVER = 'A newer save is on the server · Load it';");
    expect(text).toContain('unless you press A newer save is on the server · Load it');
  });

  it("says My Runs reads your own run's CSV back by the row's id, never the player ID (26 Oct 2026)", () => {
    expect(text).toContain(
      "If the route you follow comes from a Fast, Exact or Custom run you sent from another browser, My Runs reads that run's CSV back from the planner's server, once per page load, to get its exact per-ascension times. It asks by the run's row ID on the Leaderboard, never by your player ID."
    );
    expect(text).toContain("If the run has no CSV, or it can't be read, My Runs shows the estimate instead.");
    // What it says must stay true: the fetch takes a row id only.
    expect(read('src/composables/useBoardRunLegs.ts')).toContain('fetchCsv(row.id)');
    expect(read('src/explorer/collector.ts')).toContain('const res = await fetch(`${base}/csv?id=${encodeURIComponent(id)}`, { signal });');
  });
  it("pins what the About page says about the collector's /answers: 8 an account, 30 writes an hour, no time limit, never the player ID (27 Oct 2026)", () => {
    expect(text).toContain('Up to 8 answers are kept for each account');
    expect(text).toContain('At most 30 are saved an hour.');
    expect(text).toContain('No time limit. Up to 8 for each account; a new one replaces the one saved longest ago.');
    const answers = read('collector/answers.js');
    // The limits: 64 KB gzipped, 8 an account, 20,000 in all, and the same 30 writes an hour as the follow route.
    expect(answers).toContain('export const ANSWER_MAX_BYTES = 65_536;');
    expect(answers).toContain('export const ANSWER_MAX_ENTRIES = 8;');
    expect(answers).toContain('export const ANSWER_MAX_TOTAL = 20_000;');
    expect(answers).toContain('FOLLOW_WRITES_PER_HOUR');
    expect(read('collector/follow.js')).toContain('export const FOLLOW_WRITES_PER_HOUR = 30;');
    // A ninth entry replaces the one written longest ago (the least recently written goes), and is never refused for room.
    expect(answers).toContain('DELETE FROM answers WHERE key = ? AND e NOT IN (SELECT e FROM answers WHERE key = ? ORDER BY updated DESC, e LIMIT ?)');
    // No time limit: the only deletes are that eviction and the app's explicit DELETE; no cron or other file removes answers.
    expect(answers.match(/DELETE FROM answers/g)).toHaveLength(2);
    expect(read('collector/worker.js')).not.toMatch(/DELETE FROM answers/);
    expect(read('collector/prefs.js')).not.toMatch(/DELETE FROM answers/);
    // The player ID is refused anywhere in the query, and only the key (64 hex characters) is accepted.
    expect(answers).toContain('if (PLAYER_ID.test(url.search)) return bad([');
    expect(answers).toContain('k must be 64 lowercase hex characters');
    // The body is gzip and is not inflated by the collector: the app scrubs before it compresses.
    expect(answers).toContain('body[0] !== 0x1f || body[1] !== 0x8b');
    expect(answers).toContain('the app scrubs before it compresses');
  });

  it('says what a downloaded save holds, what the Excel download holds, that saving again keeps one entry, the update banner and the recalc (Release 7, Nov 5, 2026)', () => {
    expect(text).toContain('Saving the same run or answer again updates the one already in the list, so each is listed once.');
    expect(text).toContain(
      'Downloads are made in your browser and saved to your computer. Nothing is sent. Download this save (under Saved runs and Saved answers) writes the parts of your game save the planner reads to a file, with your player ID swapped for a stand-in. Nothing else from your save goes in it: no other players, co-op codes, device IDs or purchase records. Your in-game name is in it, so share it with care. Load a save file puts it back under the account on screen.'
    );
    expect(text).toContain(
      "Download for Excel (.xlsx) , beside Download CSV , has the same routes as the CSV, with each ascension's times for the top routes only. Every column is wide enough, the header row stays in view, and the CSV's notes are on a second sheet. It is offered for a finished result of up to 200,000 rows."
    );
    expect(text).toContain(
      "It also has a short code made from the planner's own code, not from you, so a newer version of the page knows to work the answer out again."
    );
    expect(text).toContain(
      "When a newer version is live, a banner lists what changed: only the notes your open copy doesn't have yet, newest first, at most 3. If there is nothing new to tell you, no banner shows, unless the new version asks open copies to reload."
    );
    expect(text).toContain(
      "After an update, answers that an older version worked out and kept in this browser are worked out again: instant answers, the times My Runs works out for the route you follow, and the Build-up tracker's plan. Meanwhile an instant answer is marked \"From &lt;time&gt; (older version), checking…\". Saved runs and saved answers are kept as they are."
    );
    // What it says must stay true: the save download keeps only what the planner reads (lib/saveKeep.ts, its fields
    // and their readers listed there; chainSearch.saveScrubP5b.spec.ts checks every leaf), scrubs IDs, a file loads under the
    // account on screen, the .xlsx cap and sheets, saving again replaces, the banner's cap and no-new-note rule, the stamp.
    const scrub = read('src/lib/saveScrub.ts');
    expect(scrub).toContain("export const DEVICE_ID_FIELDS = ['deviceId', 'gameServicesId', 'gameServicesIdScoped', 'pushUserId'] as const;");
    expect(scrub).toContain('export function idFromScreen(');
    expect(read('src/stores/chainSearch.ts')).toContain('const kept = plannerFieldsOnly(raw);');
    expect(read('src/stores/chainSearch.ts')).toContain('text: scrubPlayerIds(backupText(blankLinkingIds(blankDeviceIds(kept))))');
    expect(read('src/lib/saveKeep.ts')).toContain('export function plannerFieldsOnly<T>(raw: T): T {');
    expect(read('src/utils/xlsxRows.ts')).toContain('export const XLSX_ROW_CAP = 200_000;');
    const xlsx = read('src/utils/xlsxWriter.ts');
    expect(xlsx).toContain("export const DATA_SHEET = 'Routes';");
    expect(xlsx).toContain("export const NOTES_SHEET = 'Notes';");
    expect(read('src/components/auto/csvButton.ts')).toContain("export const XLSX_BUTTON = 'Download for Excel (.xlsx) ↓';");
    expect(read('src/search/runLibrary.ts')).toContain('export function runIdentity(');
    expect(read('src/lib/savedAnswerIdentity.ts')).toContain('export function answerIdentity(');
    expect(read('src/lib/updateNotes.ts')).toContain('export const MAX_SHOWN = 3;');
    expect(read('src/composables/useNewVersion.ts')).toContain('if (!key) return null;');
    expect(read('src/components/auto/InstantRoute.vue')).toContain('rc: resultCode(),');
  });
  it('says what goes online and what the code made from the ID is (6 Nov 2026)', () => {
    expect(text).toContain('What goes online, and the code made from your ID');
    expect(text).toContain(
      'Saved online while Save online in Setup is on (it is on to start), under a code made from your player ID: the route you follow, your Setup and sharing choices (with the name you are credited as), your starting TE and Build-up tracker ticks and plan, and your newest instant answers. The same code on another device shows them.'
    );
    expect(text).toContain(
      'The code is a hash of your ID. It is scrambled, not anonymous: anyone who knows an ID can work out its code, and read or change what is saved under it. A PIN, when it is available, will lock that (see The optional PIN ). The planner’s server stores the code under a secret salt, so a copy of the server’s database can’t be matched to an ID by its codes. The code itself still travels to the server each time you sync.'
    );
    expect(text).toContain("Never leaves your browser: your full save, with your ID.");
  });
  it('says long searches are reported to the maintainer, what is sent and not, how long it is kept, the banner and the off switch (7 Nov 2026)', () => {
    expect(text).toContain('Long searches tell the maintainer they are running');
    expect(text).toContain('When you start a search that is expected to take 2 hours or more, your page tells the planner\'s server when it starts and when it stops. If an update of the site is being prepared, the maintainer is told to wait for your search. There is no switch for this. It stays on while the maintainer is updating the site, and will be switched off later.');
    expect(text).toContain('The page shows a banner only if the maintainer plans an update of the site while your long search is still running. It says when, and asks you to message Williamthe5thc on Discord so the update waits for it. You can close the banner.');
    expect(text).toContain('a random code made for this one search (not linked to your player ID, an account code, a name or any other record)');
    expect(text).toContain('your player ID, your save, your route, your name, your Setup or any account code.');
    expect(text).toContain('no address is stored.');
    expect(text).toContain('deleted about 3 days after the search ends.');
    expect(text).toContain('it does not check whether the page is still open. If you close the tab, the page tries to say so.');
    expect(text).toContain('No switch: this is on for every long search for as long as the maintainer is updating the site. Nothing about you or your account is sent.');
  });
  it('the storage table lists synced records, the calendar link and long-search records, and its IP row agrees with the long-search section (review W3, 15 Nov 2026)', () => {
    expect(text).toContain('Your starting TE, tracker ticks and plan Removed after 180 days in which you have not used it (see below). You can also delete them any time (see Delete it above).');
    expect(text).toContain('Your calendar link Removed after 90 days in which no calendar app has checked it, or when you reset or delete. A link that no calendar app has ever fetched is removed after 7 days.');
    expect(text).toContain('Long-search records Deleted about 3 days after the search ends.');
    expect(text).toContain(
      'Your IP address Your address is never saved as it is. It is used only to slow down floods of requests. It is held for 2 minutes in a temporary key. Some limits keep a scrambled code of it instead (a keyed scramble that cannot be turned back into the address): 2 days for the daily limit on instant answers, and about 3 days for the limits on saving your followed route, your choices, your calendar, your runs, long-search announcements and the which-table count. The code is deleted after that.'
    );
    expect(text).not.toContain('No address is stored');
    // R10.4 (29 Nov 2026, Jordan OK): the which-table count in About: the paragraph, the item, the retention row, GPC/DNT, the account-wide tick; the PIN is not on yet.
    expect(text).toContain('It also sends which table answered the instant answer, at most once a day for each answer, on unless you turn it off or your browser sends the same signals (see Which table answered ).');
    expect(about).toContain('<li id="tablepick">');
    expect(text).toContain('If your browser sends Global Privacy Control or Do Not Track, it is not sent. Your tick is saved online with your other choices, so another device you enter your ID on starts with the same answer.');
    expect(text).toContain('Which-table counts No time limit. Daily counts only, with no account code, player ID or address.');
    expect(text).toContain('The PIN is not available yet. It is coming later; until it is on, anyone who knows a player ID can read and change what is saved online for it');

    expect(text).not.toContain('Not stored in any record.');
  });
  it('says what the calendar link shows, who can see it, how old it is, how to reset it and when it expires (14 Nov 2026, Jordan OK via the orchestrator)', () => {
    expect(text).toContain('Your calendar link');
    expect(text).toContain('Once you press Get link in Put my plan in my calendar, the planned times and short titles of your shifts, buys and ascensions are also saved online, under a scrambled key that is not your player ID (see Your calendar link ).');
    expect(text).toContain('Once you press Get link in Put my plan in my calendar, the planned times of your plan are also saved online whenever the plan changes (see Your calendar link ).');
    expect(text).toContain('Put my plan in my calendar is ticked to start with, but nothing is shared until you press Get link. Then the planner makes a private link.');
    expect(text).toContain('It shows no player ID, name or save.');
    // 18 Nov 2026 (Jordan: "Yes that's ok", via the orchestrator): the link is also saved, scrambled, so any browser can show it.
    expect(text).toContain('anyone who has the link, so treat it like a password. We also keep a scrambled copy of it (see Where the link is saved).');
    expect(text).toContain('Where the link is saved: Your calendar link is saved with your account, scrambled on your device first. The server keeps only the scrambled copy, so any of your browsers can show the same link. Anyone who has your player ID could unscramble it, but they could already see your plan. Reset link deletes the saved copy, and so does Delete everything saved online.');
    expect(text).not.toContain('not even the maintainer can see or rebuild your link');
    expect(text).toContain('Google or Apple keeps a copy of the events on its own servers, under its own privacy policy, and keeps the link in your account.');
    expect(text).toContain('the planned times and short titles, under a scrambled key, never your player ID.');
    expect(text).toContain('the maintainer could read them there, but they carry no ID or name.');
    expect(text).toContain('anyone who knows your player ID can make a link for it, as with saved routes and Setup.');
    expect(text).toContain('your calendar may be up to a day behind the planner.');
    expect(text).toContain('Reset link stops every link you made at once.');
    expect(text).toContain('Unticking Put my plan in my calendar stops every link you made, and it stays off.');
    expect(text).toContain('a link is removed after 90 days in which no calendar app has checked it. The 90 days count from the last check, so a calendar that is still subscribed never expires.');
    // The claim "not even the maintainer" is about the link only, never the planned times.
    expect(text).not.toMatch(/not even the maintainer can see (the|your) (planned|times|plan)/);
  });
  it('says what the starting TE, tracker ticks and plan saved online are, who can read them, how long they are kept and how to delete them (7 Nov 2026)', () => {
    expect(text).toContain('Your starting TE, tracker ticks and plan, saved online');
    expect(text).toContain("the lines you ticked in the Build-up tracker; and the tracker's kept plan, which is what to buy and when, worked out from your save.");
    expect(text).toContain('saved online, under the same code as your saved routes and Setup, a code made from your player ID. The ID itself is never sent.');
    expect(text).toContain('The maintainer can see it too. A plan shows what you are planning to buy and when.');
    expect(text).toContain('Not saved online: your save, your player ID, a name or a route.');
    expect(text).toContain('How long it is kept: until you delete it, or until 180 days pass without use (see the storage table).');
    expect(text).toContain('The switch: Save online in Setup covers all of it: your followed routes, Setup and sharing choices, saved answers, starting TE, and Build-up tracker ticks and plan. It is on to start, and it is per device. Off, this browser saves nothing online and shows nothing from online, and what is already saved online stays until you delete it, or, for your routes, starting TE, tracker ticks and plan, until 180 days pass without use (see the storage table).');
    expect(text).toContain('After it, Save online is off on this device.');
    expect(text).toContain('Delete everything saved online for this account deletes everything saved online under your code');
  });
});
