#!/usr/bin/env bash
# Runs a command as if on a slow, old two-core PC (Ben's grandad's DDR3-era desktop, a cheap school laptop).
#
#   apps/fission/perf/slow-pc.sh node perf/slow-pc-bench.mjs demo
#
# How: the command and everything it starts (the browser, its kernel workers, its software GL) is pinned to two cores
# with `taskset`, and SLOW_BUSY plain busy loops (default 3) are pinned to each of those cores beside it. Linux shares a
# core evenly between runnable threads, so each of the browser's threads gets about 1/(SLOW_BUSY+1) of a core while it
# works: about 4x slower, kernel workers included.
#
# Why not Chrome's own CPU throttling (DevTools / CDP Emulation.setCPUThrottlingRate)? It only slows the page's main
# thread. The kernel runs in a Web Worker, which it leaves at full speed, so solve and Join times come out far too fast
# (demo-helper thread, 12 Dec 2026). Never use it for kernel timings.
#
# SLOW_CORES=0,1   the cores to use (default the first two)
# SLOW_BUSY=3      busy loops per core (0 = just two cores, nothing else running)
set -euo pipefail
cores="${SLOW_CORES:-0,1}"
busy="${SLOW_BUSY:-3}"
if [ "$#" -eq 0 ]; then
  echo "usage: SLOW_CORES=0,1 SLOW_BUSY=3 $0 command [args...]" >&2
  exit 2
fi
pids=()
stop() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; }
trap stop EXIT INT TERM
IFS=, read -ra list <<<"$cores"
for c in "${list[@]}"; do
  for _ in $(seq 1 "$busy"); do
    taskset -c "$c" sh -c 'while :; do :; done' &
    pids+=("$!")
  done
done
export SLOW_PC="cores=$cores busy=$busy"
taskset -c "$cores" "$@"
