# Farm simulator

A pretend virtue farm for testing the Ascension Planner by playing. Four parts run on your own computer and share one clock that you can pause, speed up or jump:

- **The game**: a plain page with a rough farm drawing. Research, habs, vehicles and trains, silos, artifacts, ships and fuel, egg shifts, prestige, events, and an Edit tab.
- **A pretend game server**: hands the planner the simulated farm as a save, in the game's own format. It can also be slow, down or broken on purpose.
- **A local copy of the planner site**, which can only reach the other parts.
- **A local collector**, running this repository's collector code on simulated time.

It isn't affiliated with Egg, Inc. or Auxbrain, contains none of the game's art, and never talks to the real game server.

## Start
Needs Node 23.4 or newer and zsh. Set the repository up first, as its top README says (`make init` and `make` in `lib`): that installs the packages and generates the save format in `lib/proto`.

    cd tools/farm-simulator
    sh build-kit.sh && node build-loot.mjs     # once, and after the planner's price or drop lists change
    sh build-site.sh                           # the local site, about two minutes
    zsh sim.sh start                           # stop | status | reset

- Game: http://127.0.0.1:4601/ . Load a save under "Saves and sync": upload one, or put JSON files in `data/saves/`. Names and player IDs are swapped for made-up ones as it loads.
- Site: http://127.0.0.1:4602/ascension-planner/ with player ID `EI1234567890123456`.
- Collector: http://127.0.0.1:4603

Everything listens on this computer only.

## On a phone
`zsh sim.sh phone` opens a private link for a phone on the same wifi (port 4610, TLS with a pre-shared key). The game page then shows a pairing code under "Saves and sync"; `link/serve.mjs` says what the phone's side has to do. On a Mac, allow `bin/farm-link` in the firewall once. Without the key nothing can connect, and nothing goes to the internet. The page itself fits a phone; `?app=1` hides its time controls for an app that has its own.

## How the local collector differs from the real one
It runs this repository's collector code with stand-ins for Cloudflare. Same: transactions, expiry, one write a second to a key, the per-minute limits, the edge cache, the timed jobs (after a long jump, the hourly ones of the last week). Different: a write is seen at once (`SIM_KV_LAG=60` delays it for other requests, as Cloudflare can); no R2, so big CSVs and table returns answer "not set up"; the free plan's daily limits are only logged. When the clock goes back, the collector is emptied.

## Play by command
Every button is a command, so a script or an AI assistant can play the same farm:

    curl -X POST -H 'content-type: application/json' http://127.0.0.1:4601/api/act -d '{"do":"buyResearch","id":"comfy_nests","n":"max"}'
    curl -X POST -H 'content-type: application/json' http://127.0.0.1:4601/api/warp -d '{"hours":8}'
    curl http://127.0.0.1:4601/api/state

Farm actions are in `core/farm.js` (`actions`). `warp`, `speed`, `app` (open or close the game), `sync`, `saveNow`, `load` and `checkpoint` are in `server/sim.mjs`.

## Whose rules
`core/farm.js` follows [RULES.md](RULES.md), not the planner's calculation code. Only lists are shared with the planner: prices, effects, ship and drop data (`kit/kit.ts`). So the two can disagree, and a disagreement is worth looking into. In a replay of one real six-day run (every shift and buy taken from the saves), eggs delivered ended within 1% and cash within 0.1%.

Not modelled: hand tapping, running chickens, crafting, contracts, the home farm. Marked [?] in RULES.md: things we aren't sure of.

## Checks
    node test/rules.mjs                        # the rules, one by one
    node test/replay-saves.mjs                 # the rules against your own stored saves, in pairs with nothing bought in between
    node test/collector.mjs                    # the collector's stand-ins (needs one save in data/saves)
    node test/loop.mjs                         # game, site and collector together in headless Chrome (npm install playwright first)
    sh auto/build.sh                           # then auto/make-plan.mjs and auto/run.mjs: play one of the planner's plans, on time, late, or missing a sale

`SIM_BASE=4701` runs a second copy on other ports; give it its own `SIM_DATA` folder. `paths.mjs` lists every path you can set.
