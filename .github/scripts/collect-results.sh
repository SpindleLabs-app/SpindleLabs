#!/usr/bin/env bash
# Adds one "Random testing" run to the test-results branch: every round's line
# to log.csv, failure folders to failures/<seed>/, the nightly mutation run to
# mutants/, then rewrites summary.txt, files one issue per kind of problem
# (file_issues.py, which must sit next to this script) and opens one for new
# mutation survivors. Called by the collect job in .github/workflows/nightly.yml,
# from a checkout of the repository with full history.
#
# Runs on different branches can finish at the same moment, so the push may be
# refused: then it starts again from the branch as it now is and re-applies
# this run (the inputs are all in $IN, so applying twice gives the same result).
#
# Environment:
#   IN              downloaded artifacts: endless-*/ (endless.sh results),
#                   mutants-*/ (one mutation rotation job each: plan.txt,
#                   baseline.txt, units/<k>/ and exit-code.txt), golden/ (the golden models' night:
#                   report.txt, measured.json, baseline.txt and, if a model
#                   failed, seed-golden-<seed>/golden-report.txt), monkey/
#                   (monkey_night.py: report.txt and seed-monkey-<seed>/),
#                   journeys/
#                   ts-mutants-*/ and plants-*/ (the weekly planted bugs: plants.txt); an endless job's markers.txt is its
#                   state coverage counts (coverage_issue.py files never-
#                   reached states)
#   MUTANT_SHARDS   how many mutation rotation jobs the run started (0 or unset: none)
#   JOBS            the workflow's `toJSON(needs)`: a job that went red with
#                   nothing more specific to report files an issue too
#   RUN_URL, COMMIT, BRANCH   what this run tested, written next to every row
#   GH_TOKEN        for `gh` (without it no issue is filed; file_issues.py prints
#                   what it would have done)
#   GH_REPO         the private tracker issues go to (file_issues.py refuses any other)
#   RESULTS_REPO    the repository whose test-results branch issues link to (default GH_REPO)
set -uo pipefail
: "${IN:?}" "${RUN_URL:?}" "${COMMIT:?}" "${BRANCH:?}"
MUTANT_SHARDS="${MUTANT_SHARDS:-0}"
short=$(echo "$COMMIT" | cut -c1-7)
today=$(date -u '+%Y-%m-%d %H:%M')

add_run() {
  found=0 new_missed=0 new_list=""
  [ -f log.csv ] || echo "finished,seed,cases,harness,oracle_bodies,disagreements,seconds,run,commit,branch" >log.csv
  # Logs from before the commit column was added: widen the header (their old
  # rows just leave the last two columns empty).
  head -1 log.csv | grep -q ',commit,branch$' || sed -i '1s/$/,commit,branch/' log.csv
  for d in "$IN"/endless-*/; do
    [ -d "$d" ] || continue
    [ -f "$d/log.csv" ] && tail -n +2 "$d/log.csv" | sed "s|\$|,$RUN_URL,$short,$BRANCH|" >>log.csv
    for f in "$d"seed-*; do
      [ -d "$f" ] || continue
      mkdir -p failures && cp -r "$f" failures/
      echo "tested commit $COMMIT on branch $BRANCH ($RUN_URL)" >"failures/$(basename "$f")/commit.txt"
      found=$((found + 1))
    done
  done

  # The whole-kernel mutation rotation (mutant_rotation.py, next to this
  # script): the jobs' units into mutants/rotation.json, missed.txt,
  # rotation-log.csv and summary.txt; it prints the new survivors.
  if [ "$MUTANT_SHARDS" -gt 0 ]; then
    rotation=$(python3 -I "$here/mutant_rotation.py" record --dir . --in "$IN" --commit "$COMMIT" --branch "$BRANCH" \
      --run-url "$RUN_URL" --when "$today") || rotation='{"new": []}'
    new_list=$(printf '%s' "$rotation" | python3 -I -c 'import json, sys; print("\n".join(json.load(sys.stdin)["new"]))' 2>/dev/null || true)
    new_missed=$(printf '%s' "$new_list" | grep -c . || true)
  fi

  # The magic-moment journeys against tests/baseline.json: the latest run's
  # lines, and every FLAG line ever in journeys/flags.txt.
  if [ -f "$IN/journeys/report.txt" ]; then
    mkdir -p journeys
    { echo "tested commit $short on $BRANCH, $today UTC ($RUN_URL)"; cat "$IN/journeys/report.txt"; } >journeys/latest.txt
    grep '^FLAG' "$IN/journeys/report.txt" | sed "s|^|$today,$short,$BRANCH,|" >>journeys/flags.txt
  elif [ -d journeys ]; then
    echo "tested commit $short on $BRANCH, $today UTC ($RUN_URL)"$'\n'"no report: the journeys job stopped before the walk" >journeys/latest.txt
  fi

  # The golden models (step 28b): the latest night's lines, every night's
  # first line in golden/log.txt, and a failing night's folder in failures/
  # like a failing round's (file_issues.py files its kinds).
  if [ -f "$IN/golden/report.txt" ]; then
    mkdir -p golden
    { echo "tested commit $short on $BRANCH, $today UTC ($RUN_URL)"; cat "$IN/golden/report.txt"; } >golden/latest.txt
    echo "$today,$short,$BRANCH,$(head -1 "$IN/golden/report.txt")" >>golden/log.txt
  elif [ -d golden ]; then
    echo "tested commit $short on $BRANCH, $today UTC ($RUN_URL)"$'\n'"no report: the golden job stopped before the run" >golden/latest.txt
  fi
  for f in "$IN"/golden/seed-*; do
    [ -d "$f" ] || continue
    mkdir -p failures && cp -r "$f" failures/
    echo "tested commit $COMMIT on branch $BRANCH ($RUN_URL)" >"failures/$(basename "$f")/commit.txt"
    found=$((found + 1))
  done

  # The monkey's long seeded sessions (hunt 3f, monkey_night.py): the same
  # shape as the golden models: latest lines, a log line per night, and a
  # failing seed's folder in failures/ (file_issues.py files its kinds).
  if [ -f "$IN/monkey/report.txt" ]; then
    mkdir -p monkey
    { echo "tested commit $short on $BRANCH, $today UTC ($RUN_URL)"; cat "$IN/monkey/report.txt"; } >monkey/latest.txt
    echo "$today,$short,$BRANCH,$(head -1 "$IN/monkey/report.txt")" >>monkey/log.txt
  elif [ -d monkey ]; then
    echo "tested commit $short on $BRANCH, $today UTC ($RUN_URL)"$'\n'"no report: the monkey job stopped before the sessions" >monkey/latest.txt
  fi
  for f in "$IN"/monkey/seed-*; do
    [ -d "$f" ] || continue
    mkdir -p failures && cp -r "$f" failures/
    echo "tested commit $COMMIT on branch $BRANCH ($RUN_URL)" >"failures/$(basename "$f")/commit.txt"
    found=$((found + 1))
  done

  # State coverage (the kernel's endless jobs' markers.txt: "name count" per state, " rare" after one not expected
  # every night): the jobs' counts added up in markers/latest.txt; coverage_issue.py judges a night on main.
  if compgen -G "$IN/endless-*/markers.txt" >/dev/null; then
    mkdir -p markers
    awk '{ n[$1] += $2; if ($3 == "rare") r[$1] = 1; if (!($1 in seen)) { seen[$1] = 1; order[++k] = $1 } }
      END { for (i = 1; i <= k; i++) print order[i], n[order[i]] (r[order[i]] ? " rare" : "") }' \
      "$IN"/endless-*/markers.txt >"$IN/markers-run.txt"
    { echo "tested commit $short on $BRANCH, $today UTC ($RUN_URL)"; cat "$IN/markers-run.txt"; } >markers/latest.txt
  fi

  # The weekly run of every planted kernel bug (ci/plants.py, one share per
  # job): each share's problem lines and total. A night without it keeps
  # the last one.
  if compgen -G "$IN/plants-*" >/dev/null; then
    mkdir -p plants
    {
      echo "tested commit $short on $BRANCH, $today UTC ($RUN_URL)"
      for d in "$IN"/plants-*/; do
        if [ -s "$d/plants.txt" ]; then grep -v '^caught ' "$d/plants.txt"; else echo "$(basename "$d"): no verdicts (the job stopped before the end)"; fi
      done
    } >plants/latest.txt
  fi

  # TypeScript mutation testing: the latest run's survivor lines, one target per job.
  # A run by hand that didn't ask for them has none, and keeps the last ones.
  if compgen -G "$IN/ts-mutants-*" >/dev/null; then
    mkdir -p ts-mutants
    {
      echo "tested commit $short on $BRANCH, $today UTC ($RUN_URL)"
      for t in core design storage account model svg viewport ai naming combine print solid slice kernel testlab; do
        if [ -s "$IN/ts-mutants-$t/$t.txt" ]; then cat "$IN/ts-mutants-$t/$t.txt"; else echo "$t: no report (the job stopped before the check)"; fi
      done
    } >ts-mutants/latest.txt
  fi

  awk -F, -v now="$today UTC" 'NR > 1 {
      rounds++; cases += $3; fails += ($4 == "FAIL"); bodies += $5; dis += $6; secs += $7
      if ($4 == "FAIL" || $6 > 0) last = $1 " (seed " $2 ($9 ? ", commit " $9 " on " $10 : "") ")"
    } END {
      if (!rounds) {
        # No round in log.csv (this repository'"'"'s branch since the kernel'"'"'s random testing moved to a private one): say
        # so, rather than "0.0 hours, none yet", which reads as nothing found (test audit 2026-12-04 AE-7).
        print "SpindleLabs nightly results (updated " now ")"
        print ""
        print "No random-testing rounds are recorded on this branch: the kernel'"'"'s random testing keeps its"
        print "results privately. The sections below are this repository'"'"'s own nightly checks."
        exit
      }
      print "SpindleLabs random testing, all runs so far (updated " now ")"
      print ""
      printf "hours of testing:                 %.1f\n", secs / 3600
      print  "rounds:                           " rounds
      print  "random operation chains:          " cases
      print  "rounds where the harness failed:  " fails
      print  "bodies compared with OpenCascade: " bodies
      print  "OpenCascade disagreements:        " dis
      print  "last problem found:               " (last ? last : "none yet")
      print ""
      print "Every round is a line in log.csv. Each round that found a problem has a"
      print "folder in failures/ named after its seed: report.txt says what went wrong,"
      print "the .json file is the shortest chain of operations that shows it, and"
      print "failure-dumps/*/index.html is a 3D view with the problem in red."
      print "The commit and branch columns of log.csv (and commit.txt in each"
      print "failures folder) say which code a round tested."
    }' log.csv >summary.txt
  # The fuzzing section (collect-fuzz.sh) stays at the end.
  [ -f fuzz/summary.txt ] && { echo; cat fuzz/summary.txt; } >>summary.txt.fuzz
  if [ -f mutants/summary.txt ]; then
    { echo ""; cat mutants/summary.txt; } >>summary.txt
  fi
  if [ -f journeys/latest.txt ]; then
    { echo ""; echo "Latest magic-moment journeys against tests/baseline.json (FLAG: an extra click, the slowest walk more than 15% over the baseline, or more than 15% slower than main's build on the same runner; past twice the baseline or 30% slower than main it fails):"; sed 's/^/  /' journeys/latest.txt; echo "journeys/flags.txt lists every FLAG line so far."; } >>summary.txt
  fi
  if [ -f golden/latest.txt ]; then
    { echo ""; echo "Latest golden models run (tests/golden rebuilt and checked against their hand-worked answers, timed against tests/baseline.json; a failing model files a random-testing issue):"; sed 's/^/  /' golden/latest.txt; echo "golden/log.txt has one line per night."; } >>summary.txt
  fi
  if [ -f monkey/latest.txt ]; then
    { echo ""; echo "Latest monkey sessions (seeded 2,000-action sessions in the real app, every check after every action; a failing seed files a random-testing issue):"; sed 's/^/  /' monkey/latest.txt; echo "monkey/log.txt has one line per night."; } >>summary.txt
  fi
  if [ -f plants/latest.txt ]; then
    { echo ""; echo "Latest run of every planted kernel bug (ci/plants.json, weekly; each must still be caught by its test):"; sed 's/^/  /' plants/latest.txt; } >>summary.txt
  fi
  if [ -f ts-mutants/latest.txt ]; then
    { echo ""; echo "Latest TypeScript mutation run (packages/testing/stryker, survivors must be killed or explained):"; sed 's/^/  /' ts-mutants/latest.txt; } >>summary.txt
  fi
  if [ -f markers/latest.txt ]; then
    tail -n +2 markers/latest.txt | awk -v head="$(head -1 markers/latest.txt)" '
      { total++; if ($2 > 0) hit++; else if ($3 == "rare") rare = rare " " $1; else miss = miss " " $1 }
      END {
        print ""
        print "Latest state coverage (" head "):"
        print "  " hit + 0 " of " total " states reached"
        print "  never reached:" (miss ? miss : " none")
        if (rare) print "  rare, not reached:" rare
        print "markers/latest.txt has every count; on main a never-reached state is listed in its own issue."
      }' >>summary.txt
  fi
  if [ -f summary.txt.fuzz ]; then cat summary.txt.fuzz >>summary.txt; rm summary.txt.fuzz; fi
  # New failures (35f1d): the kinds of problem this run found that no earlier run did (kinds-seen.txt keeps every
  # kind found so far, as file_issues.py names them), counted in the summary's first line and one line per run in
  # new-failures.csv. A run with none adds to the clean streak public Combine waits on (35f5).
  touch kinds-seen.txt
  new_kinds=$(grep -h . "$kinds_file" | sort -u | comm -23 - <(grep -h . kinds-seen.txt | sort -u))
  new_count=$(printf '%s' "$new_kinds" | grep -c . || true)
  [ -f new-failures.csv ] || echo "finished,new,run,commit,branch" >new-failures.csv
  echo "$today,$new_count,$RUN_URL,$short,$BRANCH" >>new-failures.csv
  { grep -h . "$kinds_file" kinds-seen.txt || true; } | sort -u >kinds-seen.txt.new
  mv kinds-seen.txt.new kinds-seen.txt
  {
    echo "New failures this run (kinds of problem no earlier run found): $new_count"
    [ "$new_count" -gt 0 ] && printf '%s\n' "$new_kinds" | sed 's/^/  - /'
    echo "new-failures.csv has one line per run; kinds-seen.txt lists every kind found so far."
    echo
    cat summary.txt
  } >summary.txt.new
  mv summary.txt.new summary.txt
}

here=$(cd "$(dirname "$0")" && pwd)

# Every kind of problem this run found, as file_issues.py names them (for the new-failures line in add_run).
kinds_file=$(mktemp)
python3 -I "$(dirname "$0")/file_issues.py" "$IN" --kinds >"$kinds_file" 2>/dev/null || : >"$kinds_file"

git config user.name "github-actions[bot]"
git config user.email "41898283+github-actions[bot]@users.noreply.github.com"
# A picture of each failure's 3D page beside it (dump_pictures.sh, next to
# this script, with the runner's headless Chrome): best effort,
# one "pictures N of M" line; file_issues.py shows it in the issue.
bash "$(dirname "$0")/dump_pictures.sh" "$IN" 2>/dev/null || true
pushed=0
for attempt in 1 2 3 4 5; do
  git branch -qD test-results 2>/dev/null
  if git fetch -q origin test-results 2>/dev/null; then
    git checkout -qf -B test-results FETCH_HEAD
  else
    git switch -qf --orphan test-results
  fi
  git clean -fdq
  add_run
  # --sparse: the collect jobs' clone leaves the old failure folders out (kernel_ci.sh results-clone), and the new
  # ones go there; files left out are kept as they are, never deleted.
  git add -A --sparse .
  if git diff --cached --quiet; then pushed=1; break; fi
  git commit -qm "Random testing run $(basename "$RUN_URL"): $found round(s) found something, $new_missed new mutation survivor(s)"
  if git push -q origin test-results; then pushed=1; break; fi
  echo "Push refused (attempt $attempt); starting again from the branch as it is now."
  sleep $((2 ** attempt))
done
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && cat summary.txt >>"$GITHUB_STEP_SUMMARY"
[ $pushed = 1 ] || { echo "Could not push to test-results after 5 attempts."; exit 1; }

# One issue per kind of problem, found again and updated rather than piling
# up (file_issues.py, next to this script). Every run, not only one with a
# failure folder: a journey FAIL, an unexplained mutant, a mutants shard
# that stopped or a red job (JOBS) leaves none, and is filed all the same.
# A kind that couldn't be filed turns the job red at the end (the results are on test-results all the same), so a
# night's unfiled kinds are seen on the Actions tab instead of passing quietly (weak-spot hunt 10-29).
filing=0
RUN_URL="$RUN_URL" COMMIT="$short" BRANCH="$BRANCH" python3 -I "$(dirname "$0")/file_issues.py" "$IN" || {
  filing=1
  echo "Filing issues failed; the results are on test-results all the same."
}
# States the kernel's random testing never reached: one rolling issue, nights on main only (coverage_issue.py,
# next to this script). Not a failure kind, so it never breaks the clean streak.
if [ -f "$IN/markers-run.txt" ]; then
  RUN_URL="$RUN_URL" COMMIT="$short" BRANCH="$BRANCH" python3 -I "$(dirname "$0")/coverage_issue.py" "$IN/markers-run.txt" || {
    filing=1
    echo "Updating the state coverage issue failed; the counts are on test-results all the same."
  }
fi
if [ "$new_missed" -gt 0 ]; then
  body="Run: $RUN_URL (commit $short on $BRANCH)"$'\n\n'
  body="$body$new_missed mutant(s) survived in code the mutation rotation had tested before without them (new code, or a test that got weaker):"$'\n'"$(printf '%s\n' "$new_list" | head -50 | sed 's/^/- /')"$'\n\n'"Every survivor is in mutants/missed.txt on the test-results branch."$'\n'
  title="Mutation testing: $new_missed new survivor(s)"
  # Only into the private tracker file_issues.py checked (GH_REPO), never gh's default, this possibly public repository.
  if [ -n "${GH_TOKEN:-}" ] && [ -n "${GH_REPO:-}" ]; then gh issue create --title "$title" --body "$body"
  elif [ -n "${GH_TOKEN:-}" ]; then echo "GH_TOKEN without GH_REPO: the mutation survivors issue was not filed."; filing=1
  else printf '%s\n\n%s' "$title" "$body"; fi
fi
[ "$filing" = 0 ] || { echo "Some kinds were not filed (see above)."; exit 1; }
