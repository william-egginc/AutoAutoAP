#!/bin/sh
# Bundles the data kit from the planner's source (read only) into build/kit.js.
set -e
export SIM_HOME="$(cd "$(dirname "$0")" && pwd)" PLANNER_ROOT="$(cd "$(dirname "$0")" && node -e "import('./paths.mjs').then(p => console.log(p.PLANNER))")"
export SIM_OUT="$SIM_HOME/build"
cd "$PLANNER_ROOT/wasmegg/ascension-planner"
NO_COLOR=1 nice -n 10 node_modules/.bin/vite build --config "$SIM_HOME/kit/vite.kit.ts"
git -C "$PLANNER_ROOT" rev-parse HEAD > "$SIM_OUT/planner-commit.txt"
