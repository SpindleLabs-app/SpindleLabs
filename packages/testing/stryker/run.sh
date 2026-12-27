#!/usr/bin/env bash
# TypeScript mutation testing (testing hunt 3a): StrykerJS changes the code
# one small way at a time and runs the tests; a change no test notices is a
# survivor. Each survivor must be killed by a test or explained (harmless:
# no caller can tell) in explained.json; check.mjs fails on any other.
#
#   packages/testing/stryker/run.sh [core] [design] [storage] [account] [model] [svg] [viewport] [ai] [naming] [combine] [print] [solid] [slice] [kernel] [testlab]   (all by default)
#
# A target with "legs" in its config (design) also runs a part at a time, as design/2: its report only, no check. With
# every leg's report in one folder, `check.mjs --legs <folder> design` checks them as one (legs.mjs says how).
#
# Stryker stays out of the lockfile: it is installed once into
# node_modules/.cache/stryker (STRYKER_VERSION pins it). Takes ~2 min for
# core and ~5 min for design on 4 cores.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
tools="$root/node_modules/.cache/stryker"
version=${STRYKER_VERSION:-9.6.1}
if [ "$(node -p "try{require('$tools/node_modules/@stryker-mutator/core/package.json').version}catch{''}")" != "$version" ]; then
  mkdir -p "$tools" && echo '{"private": true}' > "$tools/package.json"
  npm install --prefix "$tools" --no-save --no-audit --no-fund --no-package-lock "@stryker-mutator/core@$version" >/dev/null
fi
declare -A dirs=([core]=packages/core [design]=workspaces/design [storage]=packages/storage [account]=packages/account [model]=packages/core [svg]=packages/core [viewport]=packages/viewport [ai]=packages/ai [naming]=packages/testing [combine]=workspaces/design [print]=packages/print [solid]=packages/print [slice]=packages/print [kernel]=packages/core [testlab]=workspaces/simulate)
targets=("$@")
[ ${#targets[@]} -gt 0 ] || targets=(core design storage account model svg viewport ai naming combine print solid slice kernel testlab)
checked=()
for asked in "${targets[@]}"; do
  t=${asked%%/*}
  [ -n "${dirs[$t]:-}" ] || { echo "unknown target $t (core, design, storage, account, model, svg, viewport, ai, naming, combine, print, solid, slice, kernel or testlab)"; exit 2; }
  # A target whose tests need a lot of memory caps its own concurrency (its "concurrency" in <target>.json): testlab's
  # take up to 3.5 GB a process, and four at once ran the hosted runner (16 GB) out of memory, so it shut down
  # mid-run with no report (issue #199, 5 to 10 Dec). STRYKER_CONCURRENCY still lowers it further.
  cap=$(node -p "require('$here/$t.json').concurrency ?? ''")
  want=${STRYKER_CONCURRENCY:-4}
  [ -n "$cap" ] && [ "$cap" -lt "$want" ] && want=$cap
  # A target can also stop any one test process that holds more than its "memoryPerProcessMB" (tests.mjs's watch): a
  # mutant that runs away with memory then counts as killed instead of shutting the runner down (bug-reports#13).
  mem=$(node -p "require('$here/$t.json').memoryPerProcessMB ?? ''")
  config="$here/$t.json"
  if [ "$asked" = "$t" ]; then
    checked+=("$t")
  else
    config="$root/node_modules/.cache/stryker/$t-${asked#*/}.config.json"
    node "$here/legs.mjs" "$t" "${asked#*/}" "$root/${dirs[$t]}" "$config"
  fi
  (cd "$root/${dirs[$t]}" && STRYKER_MEMORY_MB="$mem" "$tools/node_modules/.bin/stryker" run "$config" --concurrency "$want" | grep -v '^\s*$' | tail -12)
done
[ ${#checked[@]} -eq 0 ] || node "$here/check.mjs" "${checked[@]}"
