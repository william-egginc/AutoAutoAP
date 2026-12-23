# Virtue farm rules the simulator follows

These are the game's rules as we understand them (23 Dec 2026). Where the planner does something else on purpose or by simplification, "Planner:" says so.

Tags: [J] an experienced player said it, [M] measured (game hands or a real save), [W] game wiki, [C] read in code, [I] inferred, [?] unknown or unsure.
Code paths are in this repository.

## 0. Eggs and what each allows [W][J]
- Egg numbers in the save: 50 Curiosity, 51 Integrity, 52 Humility, 53 Resilience, 54 Kindness. [M]
- Purchases only on their own egg: research on Curiosity, habs on Integrity, silos on Resilience, vehicles and train cars on Kindness, artifacts and ships on Humility. Hatchery, drones and the tank work on any egg. [W][J]
- Purchases carry over between eggs; equipped artifacts stay in effect; artifacts can only be changed on Humility. [W][J]
- No boosts on the Path except the video doubler; SE and Prophecy eggs do nothing for earnings. [W][J]

## 1. Egg shift
- Cost in soul eggs, with s = current SE and n = shifts ALREADY done (save `virtue.shiftCount`, lifetime): [C] lib/earning_bonus.ts:13
  - basis = s × (0.02 × (n/120)^3 + 0.0001)
  - cost = 1e11 + 0.6 × basis + (0.4 × basis)^0.9
  - The wiki's datamined form is the same: f = (s/250000)(n^3/1728 + 5), cost = 1e11 + 3f + (2f)^0.9. [W]
- Shift count goes up by 1 at each shift. Entering the Path is shift 0, so the first paid shift has n = 0. Choosing the first egg of an ascension is free (no shift). [J]
- Each shift is paid from what is left after the last. [C]
- Resets: cash to 0, chickens to 0 (the engine writes 1). [W][C] lib/actions/plannerRules.ts:166
- Kept: research, habs, vehicles, silos, artifacts (still equipped), tank, ships in flight, TE and progress to the next TE. [W]
- Start after a shift: your buildings, 0 cash, no chickens; habs refill at the hatchery rate (section 3). No boosts exist to reset. The video doubler's state is not a shift thing. [?] whether the running-chicken bonus or hatchery stock resets.
- Time: the shift itself takes no time. [C]

## 2. Prestige on the Path
- Resets: research, habs (back to one starter hab), vehicles (one trike), silos (back to 1), cash, chickens. [W][J]
  - Planner: keeps the old silo count (a code gap).
- Kept: artifacts, tank contents and level, ships in flight, TE and progress toward the next TE, SE, shift count, epic research, colleggtibles. [W]
- Starting egg: any of the five, Curiosity by default; the first egg is free. [W] Planner always starts on Curiosity.
- Pending TE becomes claimed TE at the prestige, and only then counts (earnings and hatchery). [W][J]
  - No cooldown or minimum gate is known; a last-second prestige claims. [J]
- Going to the home farm ends the virtue ascension: it IS a prestige. [J]
- A Path RESET (red loop icon on Enlightenment) is different: TE and virtue artifacts lost, SE cost counter reset. [W]
- `eggsLaid` and `totalStepTime` of the virtue farm reset at prestige, not at shift. [M]

## 3. Chickens
- Internal hatchery rate (IHR), chickens per MINUTE for the whole farm [C] lib/planners/calculations/internalHatcheryRate.ts:
  - base = sum of the hatchery research per hab (internal_hatchery1 to 5, neural_linking; values in lib/researches.json)
  - online = base × 4 habs × 1.1^TE × (1 + 0.05 × Epic Int. Hatcheries) × colleggtible IHR × artifact IHR (Chalice, Life stones)
  - away = online × (1 + 0.1 × Internal Hatchery Calm)
  - Floor of 500/min (the planner's stand-in for hand tapping). [C]
  - The code multiplies by 4 habs even on a fresh farm with one hab. [C] [?] whether the game hatches per hab built.
- Away growth is about 3× online at Calm 20: measured 3.0× and 3.05×. [M 8 Dec]
- Growth is linear at IHR until the habs are full, then stops ("chickens stop running"). [W][C]
- Hand tapping and the hatchery stock/refill rate: [?]. Not modelled beyond the 500/min floor. Suggest the simulator treats tapping as 0 above that floor.
- Full habs lose the running-chicken bonus [W]; its size and effect on laying is [?]. Neither planner nor this note models it.
- Above about 100 TE the habs refill in minutes; the planner takes them as full at once after a shift. [J] Your simulator should ramp them: that is a real difference to check (at TE 55 to 65 it is worth about +19% of a run). [C review]
- Silos empty: hatching stops too. [W][M]

## 4. Laying, earnings, silos, events
- Lay per chicken per second = (2/60) × product over lay research of (1 + per level × level) (comfy_nests, hen_house_ac, improved_genetics, time_compress, timeline_diversion, relativity_optimization) × (1 + 0.05 × Epic Comfy Nests) × colleggtible lay × artifact lay. [C] calculations/layRate.ts
- lay = per chicken × chickens. delivered (ELR) = min(lay, shipping capacity). Unshipped eggs are lost. [C][J]
- Online earnings per second = egg value × delivered × 1.1^TE × colleggtible earnings × video doubler (2 if on) × event multiplier. Virtue egg base value 1; research and artifacts raise it. [C] calculations/earnings.ts
- Away earnings per second = online × away colleggtibles × lunar artifacts (totem × lunar stones, all multiplied) × permit (1 Pro, 0.5 Standard). [C][M, matched to 0.3 to 0.7%]
  - One tested account: away colleggtibles are 6× (Chocolate 3× × Wood 2×). [M]
- Under 1 minute away pays online earnings; away earnings start after a full minute. [J]
- Silo limit: silo time = silos × (60 + 6 × Silo Capacity level) minutes. Max 10 silos Pro (30 h at level 20), 2 Standard. When it runs out, earnings, laying AND chicken growth stop. [W][J][M 8 Dec: overnight pay was exactly the silo cap]
  - Planner: does NOT cap catch-up from a stale save by silos , and waits inside a plan are not capped.
- Welcome Back pays the away earnings for min(time away, silo time). The amount is already in the balance; collecting adds nothing. [M] It blocks other taps until collected. [M]
- Events (Pacific time, 9:00 AM to 9:00 AM):
  - Research sale 70% off common research: Friday to Saturday, every week. [W][J]
  - 2× earnings: Monday to Tuesday, weekly ("rarely 3×" [W]). That it follows Pacific local time across daylight saving is [?] (assumed).
  - Hab sale 80% and vehicle sale 75% off: random, Tuesday to Thursday. [W] Not on a schedule; leave off.
  - Video doubler: a flat 2× that also applies to away earnings. [J]
- Event while away: the multiplier active AT CHECK-IN applies to the WHOLE away stretch. Check in during the Monday 2× and all of it is doubled; check in after it ends and none is. [J]
  - Planner: splits the wait at the boundary instead. Your simulator should follow the check-in rule and expect differences (measured effect: median about +1 day on a route if the player never checks in inside the event).
  - A sale changes PRICES at the moment you buy; it does nothing to away pay. [I]
- Purchase prices: research has its sale factor × (1 − 0.05 × Lab Upgrade) × colleggtible × Puzzle Cube; habs × Cheaper Contractors and colleggtible; vehicles × Bust Unions and colleggtible. [W][C] Take the functions' tables from lib/researches.json (`virtue_prices`), lib/habs.ts, lib/vehicles.ts.
- Next silo costs 1e8 × k^(3k + 15) gems, k = silos already owned (the first is free). [C] lib/planners/silos.ts:42; the wiki's 1e8 × (n − 1)^(3n + 12) for silo n is the same. [W]

## 5. Shipping
- Delivered = min(lay, shipping capacity), at every instant. Capacity is the sum over vehicles × shipping research × Transportation Lobbyists × colleggtible × artifacts (Compass, Quantum stones). [C] calculations/shippingCapacity.ts
- Only DELIVERED eggs earn cash and count toward TE, and only for the egg the farm is on. [J][C]
  - The Path wiki page says TE come from laying; it is delivered eggs that count.

## 6. Fuel tank
- Tank sizes by level 0 to 7: 2B, 200B, 10T, 100T, 200T, 300T, 400T, 500T, shared by all five eggs. Standard permit cannot upgrade. [W][C] lib/missions.ts
- Fills only while the farm is on that egg, with tank filling on, from LAYING, at the player's share (10%, 50%, 90% or 100%; save `virtue.afx.flowPercentageArtifacts`), up to that egg's limit (`virtue.afx.tankLimits`, a fraction of capacity) or the tank being full. Then 100% of laying is back to normal. [J][M save]
  - Fill time = room ÷ (lay × share). Room = min(limit × capacity − amount, capacity − all five amounts).
  - While filling, delivered = min(lay × (1 − share), shipping). No loss if lay × (1 − share) ≥ shipping.
- Does filling slow TE? Only through that drop in delivery. If the farm lays enough over shipping, no. [J]
- Humility eggs for a launch come from laying directly, in parallel with the pad; the other eggs come from the tank. [J]
- Pad (tank into ship) per minute by tank level: 0.3B, 12B, 180B, 3T, 4.5T, 6T, 7.5T, 9T. Only the tank eggs count. Level 7 confirmed by one reading (extended Henerprise, 70T, about 7.8 min). [C][J]
- The tank survives shift and prestige. Fuel events (3×) don't change tank output. [W]
- Planner: the auto planner and tables model no fuel at all.

## 7. Ships
- Launch, collect and relaunch only on Humility. Timers run on every egg. A landed ship waits and keeps its slot until collected. [W][J]
  - In the save: landed but uncollected Path ships stay status 10 with negative `secondsRemaining`; collected ones move to the archive. [M]
- Slots: 3 at once with Pro [W]. Standard permit's number [?]. One ship fuels at a time. [W]
- Home-farm ships don't use Path slots and can't be collected while on the Path. [W]
- Cost: gems (farm cash) per launch, fixed per ship [C] lib/missions.ts virtueShipGemCosts:
  Chicken One 9.7e9, Nine 19e12, Heavy 35e15, BCR 60e18, Quintillion (code: MILLENIUM_CHICKEN) 2.4e21, Corvette 600e21, Galeggtica 129e24, Defihent (code: CHICKFIANT) 29e27, Voyegger 39e30, Henerprise 310e33, Henliner (code: ATREGGIES) 419e36.
- Fuel per launch: `virtueMissionFuelsInfo` in lib/missions.ts (copy the table from there). The ones players use:
  - Chicken One/Nine/Heavy: Humility only (5M to 150M).
  - Extended Defihent: 3T each of Humility, Curiosity, Kindness.
  - Extended Henerprise: 25T each of Humility, Curiosity, Kindness, plus 20T Resilience.
- Base durations (seconds), short / long / extended [C] lib/eiafx-config.json:
  - Chicken One 1200 / 3600 / 7200; Nine 1800 / 3600 / 10800; Heavy 2700 / 5400 / 14400; BCR 5400 / 14400 / 28800
  - Quintillion 10800 / 21600 / 43200; Corvette 14400 / 43200 / 86400; Galeggtica 21600 / 57600 / 108000
  - Defihent 28800 / 86400 / 172800; Voyegger 43200 / 129600 / 259200; Henerprise 86400 / 172800 / 345600; Henliner 172800 / 259200 / 345600
- Time: × (1 − 0.01 × FTL level), FTL max 60, only for Quintillion and up. [C] (Event "-75%" cuts exist, rare.)
- Capacity = floor((base + bump × stars) × (1 + 0.05 × Zero-G level)), Zero-G max 10; base and bump per duration in lib/eiafx-config.json. 2× capacity events now and then. [C][W] Whether an event counts at launch or at collection [?].
- Stars: launch points, short 1, long 1.4, extended 1.8; cumulative thresholds from `levelMissionRequirements` (Henerprise 10, 25, 40, 50, 60, 70, 80, 100; Defihent 10, 25, 40, 50, 60). Home launches count, and Path launches add. [C][W]
- "Fuel research": I found no research that reduces fuel amounts. Only FTL (time) and Zero-G (capacity). [C] [?] if a colleggtible does.
- Stars change capacity, not duration. [C]

## 8. TE, its effect, colleggtibles
- Per egg, on lifetime DELIVERED eggs of that egg; max 98 per egg, 490 total. [W][C] wasmegg/ascension-planner/src/lib/truthEggs.ts TE_BREAKPOINTS
  - n = 1 to 16: 5e7, 1e9, 1e10, 7e10, 5e11, 2e12, 7e12, 2e13, 6e13, 1.5e14, 5e14, 1.5e15, 4e15, 1e16, 2.5e16, 5e16
  - n = 17 to 98: 1e17 + 5e15 × (n − 17) × (n − 8) (checked against all 82 entries in the code, 23 Dec)
- Claimed TE (not pending): earnings × 1.1^TE and IHR × 1.1^TE on the Path. No effect on laying or shipping. [W][C]
  - Planner: credits TE mid-ascension in the tail (cash only).
- Starting values from the save: claimed per egg `virtue.eovEarned`, lifetime delivered `virtue.eggsDelivered`; pending = thresholds passed − claimed. [C] Array order to egg: use src/search/teByEgg.ts, don't assume.
- Colleggtibles: permanent, work on the Path; tiers at 10M, 100M, 1B, 10B contract farm size; a tier replaces the one below. Read the multipliers from the save (lib/collegtibles.ts `modifiersFromColleggtibleTiers`): earnings, away earnings, IHR, lay rate, shipping, hab capacity, research, hab and vehicle cost. Don't hard-code them (a new IHR one arrived 21 Dec). [C]

## 9. Launching ships just before a prestige
- Ships in flight and the tank both survive a prestige. [W] Landed uncollected ships are kept too. [I]
- So launching on Humility right before prestiging is safe. The gems are farm cash that the prestige wipes anyway, so the launch costs nothing that would be kept. [I]
- The fuel burned is gone and the tank is not refilled by the prestige.
- Collect only on a later Humility visit (one shift in the new ascension; the first egg of an ascension can be Humility for free [W]).

## 10. Where to distrust this (check these first if the two simulators disagree)
1. Away pay when an event starts or ends (game: check-in rule; planner: split).
2. Hab ramp after a shift (planner: full above 100 TE).
3. Silo caps (planner: none on catch-up or inside a plan).
4. Silos kept across prestige in the planner.
5. Tank filling (planner: none).
6. Unknown: tapping and hatchery stock, running bonus, IHR before all 4 habs exist, Standard permit slots.
