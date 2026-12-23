#!/bin/sh
# SIM_DIST names another output folder (default site-dist), to try a build without replacing the one in use.
# The site, built from the planner's source (read only) into site-dist/, pointed ONLY at the simulator's own servers. PLANNER_ROOT picks the checkout.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="${PLANNER_ROOT:-$(cd "$HERE/../.." && pwd)}"; SHA="$(git -C "$ROOT" rev-parse HEAD)"
# The output folder is always this one's, so the planner's own dist is never touched.
export VITE_EGG_PROXY=http://127.0.0.1:4601 VITE_EGG_AUTH_PROXY=http://127.0.0.1:4601 VITE_SUBMIT_URL=http://127.0.0.1:4603/submit VITE_BOARD_SUBMIT_URL=http://127.0.0.1:4603/submit VITE_CALENDAR_FEED=1 VITE_BUILD_SHA="$SHA" NO_COLOR=1
D="${SIM_DIST:-site-dist}"; case "$D" in */*|"") echo "SIM_DIST is a folder name" >&2; exit 1;; esac
rm -rf "$HERE/$D.new"
cd "$ROOT/wasmegg/ascension-planner"
B="$(shasum dist/index.html 2>/dev/null || true)"
nice -n 10 node_modules/.bin/vite build --outDir "$HERE/$D.new" --emptyOutDir
[ "$B" = "$(shasum dist/index.html 2>/dev/null || true)" ] || { echo "STOP: the planner's own dist changed during this build" >&2; exit 1; }
cd "$HERE"; rm -rf $D.new/precompute
if grep -rlE "ascension-chain-collector|egg-forwarder" $D.new --include='*.js' --include='*.html' | head -3 | grep .; then echo "note: those files still name an outside server. The local site's own headers block every outside address, so it can't be reached."; fi
echo "$SHA" > $D.new/SIM_BUILD.txt; rm -rf $D.old; if [ -d "$D" ]; then mv "$D" "$D.old"; fi; mv "$D.new" "$D"; rm -rf $D.old
echo "site built from $SHA"
