#!/bin/zsh
# zsh sim.sh start | stop | status | reset | phone      Everything listens on this Mac only, except the phone link (paired devices on the home network).
H=${0:A:h}; L=$H/data/logs; mkdir -p $L; cd $H
typeset -A J=(link link/serve.mjs game server/sim.mjs collector collector/serve.mjs site site/serve.mjs) PORT=(game 4601 collector 4603 site 4602)
up() { curl -s -o /dev/null --max-time 2 http://127.0.0.1:$PORT[$1]/ }
stop() { for n in link site collector game; do [[ -f data/$n.pid ]] && { p=$(<data/$n.pid); [[ "$(ps -o command= -p $p 2>/dev/null)" == *$J[$n]* ]] && kill $p; rm -f data/$n.pid; }; done; }
case ${1:-status} in
  start) for n in game collector site; do up $n && { echo "$n: already running"; continue; }; nohup nice -n 5 node $J[$n] >> $L/$n.log 2>&1 & echo $! > data/$n.pid; for i in {1..40}; do up $n && break; sleep 0.25; done; up $n && echo "$n: running" || { echo "$n: did not start, see $L/$n.log"; exit 1; }; done
    echo "Game:  http://127.0.0.1:4601/"; echo "Site:  http://127.0.0.1:4602/ascension-planner/   player ID EI1234567890123456" ;;
  stop) stop; echo stopped ;;
  reset) stop; sleep 1; rm -rf data/state.json data/collector.sqlite*; echo "farm and collector emptied (checkpoints kept)" ;;
  phone) # its own program, so the Mac's firewall can allow this one and nothing else
    [[ -x bin/farm-link ]] || { mkdir -p bin; cp "$(node -p process.execPath)" bin/farm-link; codesign --force --identifier farm-link -s - bin/farm-link; } # signed on this Mac: the firewall ignores its own list for an unsigned program
    [[ -f data/link.pid && "$(ps -o command= -p $(<data/link.pid) 2>/dev/null)" == *link/serve.mjs* ]] && { echo "phone link: already running"; exit 0; }
    nohup nice -n 5 bin/farm-link link/serve.mjs >> $L/link.log 2>&1 & echo $! > data/link.pid; sleep 2; tail -1 $L/link.log ;;
  status) for n in game collector site; do up $n && echo "$n: running" || echo "$n: stopped"; done ;;
  *) echo "start | stop | status | reset"; exit 2 ;;
esac
