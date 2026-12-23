#!/bin/sh
# Bundles the site's own planning code (read only) into build/plan.js.
set -e
export SIM_HOME="$(cd "$(dirname "$0")/.." && pwd)" PLANNER_ROOT="${PLANNER_ROOT:-$HOME/code/AutoAutoAP-beta}"; export SIM_OUT="$SIM_HOME/build" SIM_ENTRY=plan
printf "import '%s';\n" "$PLANNER_ROOT/wasmegg/ascension-planner/scripts/node-shims" > "$SIM_HOME/auto/shims.ts"
cd "$PLANNER_ROOT/wasmegg/ascension-planner"; NO_COLOR=1 nice -n 10 node_modules/.bin/vite build --config "$SIM_HOME/auto/vite.plan.ts"
