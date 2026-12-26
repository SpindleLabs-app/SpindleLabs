#!/usr/bin/env bash
# Helpers for kernel-ci.yml, which runs the private kernel repo's checks
# (SpindleLabs-app/kernel) on this public repo's runners.
#
#   kernel_ci.sh status CONTEXT STATE DESCRIPTION [URL]
#       sets a commit status on the kernel commit $HEAD_SHA (KERNEL_READ key:
#       contents read-only, commit statuses read and write)
#   kernel_ci.sh save JOB DIR
#       pushes DIR to the private kernel-results repo under
#       ci/$LABEL/$HEAD_SHA/$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT/JOB/
#       (RESULTS_WRITE key) and prints nothing but the folder's name; with
#       RESULTS_PATH set, under $RESULTS_PATH/JOB/ instead (random testing's
#       and fuzzing's jobs: their collect job reads them from there); files
#       over 50 MB stay behind, and a failed push says why in words only
#       (RESULTS_REPO: another repo to push to, for the tests)
#   kernel_ci.sh run NAME LOGDIR COMMAND...
#       runs COMMAND with all its output in LOGDIR/NAME.log and prints only
#       RESULT NAME PASS|FAIL <seconds>; exits with COMMAND's exit code. No
#       key or token (KERNEL_READ, RESULTS_WRITE, GH_TOKEN, ...) reaches COMMAND,
#       nor the job's files a step can write to (GITHUB_STEP_SUMMARY, the
#       public run page; GITHUB_OUTPUT, GITHUB_ENV, GITHUB_PATH, GITHUB_STATE,
#       which change later steps)
#   kernel_ci.sh quiet NAME LOGDIR COMMAND...
#       as run, but GH_TOKEN and CODE_TOKEN do reach COMMAND (every other key
#       and the job's files still don't): for the random-testing and fuzzing
#       collect jobs' own scripts (collect-results.sh, collect-fuzz.sh), which
#       run no kernel code but print kernel test names, and must file the
#       night's issues in kernel-results with gh. Under run, file_issues.py
#       had no token, and nothing was filed from 13 Nov to 15 Dec 2026.
#   kernel_ci.sh bare COMMAND...
#       runs COMMAND with its output untouched, without the same keys and
#       files: for the kernel's ci scripts that print their own RESULT lines
#       (checks.sh, mutants.sh, parts.sh), whose output goes on to filter
#   kernel_ci.sh checkout DIR REF [ALSO]
#       fetches the kernel commit or branch REF (and commit ALSO, e.g. the
#       mutants' base) into DIR with its history (no other branch or
#       tag), and checks REF out, printing
#       nothing: actions/checkout prints the commit's subject and, with
#       fetch-depth 0, every kernel branch and tag name. KERNEL_READ goes
#       in a header for the fetch only, never into DIR/.git; SPARSE (paths,
#       or "oracle": its folder and the files its checkout.txt lists)
#       limits the checkout; with HEAD_SHA set, fails unless HEAD_SHA is
#       REF or REF's second parent (REF a pull request's merge commit);
#       KERNEL_SOURCE: another repo, for the tests
#   kernel_ci.sh describe RESULTS OUTCOME
#       the status description for kernel-ci/checks: "Failed: " and the first
#       five failing checks' names in RESULTS (RESULT lines), or else OUTCOME
#   kernel_ci.sh filter
#       copies to stdout only the lines the kernel's ci scripts may print in
#       public: RESULT, count, shards and missed lines; drops everything else
#
#   kernel_ci.sh save-sealed ROOT PRIVATE.pem OUT
#       opens every downloaded sealed-NAME artifact and saves it as NAME
#   kernel_ci.sh open-sealed ROOT PRIVATE.pem OUT
#       the same, opening each into OUT/NAME without saving it
#   kernel_ci.sh fetch FOLDER OUT
#       copies a folder of kernel-results into OUT (RESULTS_WRITE key)
#   kernel_ci.sh results-clone DIR
#       clones kernel-results' test-results branch into DIR for the collect
#       jobs (RESULTS_WRITE key): its tip only, file contents fetched as
#       checked out, and without the old failure folders (failures/,
#       fuzz/failures/: most of its 11+ GB), so the collect scripts add with
#       `git add -A --sparse`. The full clone took most of the fuzz collect's
#       15 minutes and timed it out (16 Dec 2026), filing nothing.
#   kernel_ci.sh keygen DIR | seal DIR OUT PUBLIC.pem | unseal IN OUT PRIVATE.pem
#       a keyless job seals the files it made so only the keyed job opens
#       them (seal.py: openssl hybrid encryption, safe extraction)
#
# Anything this log shows is public, so the full output of every check only
# ever goes to kernel-results. Tested in test_kernel_ci.py.
set -euo pipefail

# What kernel code never sees: the keys and tokens, and the files a step
# writes its summary, outputs, environment and path to (test audit CI-5).
KEEP_OUT=(-u KERNEL_READ -u RESULTS_WRITE -u GH_TOKEN -u GITHUB_TOKEN -u CODE_TOKEN -u APP_PR -u APP_DISPATCH -u MERGE_QUEUE_TOKEN
  -u GITHUB_STEP_SUMMARY -u GITHUB_OUTPUT -u GITHUB_ENV -u GITHUB_PATH -u GITHUB_STATE)

# What the collect scripts may hold (quiet): gh's token for the private
# tracker, and the kernel's read token to see when an issue was closed
# (file_issues.py). Nothing else is let back in.
QUIET_OUT=()
for ((i = 0; i < ${#KEEP_OUT[@]}; i += 2)); do
  case ${KEEP_OUT[i+1]} in GH_TOKEN|CODE_TOKEN) ;; *) QUIET_OUT+=(-u "${KEEP_OUT[i+1]}") ;; esac
done

# The names the workflows give their sealed-NAME artifacts: a lower-case letter
# or digit first, then those, - and _ (sealed-fuzz-kernel-brep_cache).
plain_name() {
  local LC_ALL=C
  [[ $1 =~ ^[a-z0-9][a-z0-9_-]*$ ]]
}

results_url() {
  echo "https://github.com/SpindleLabs-app/kernel-results/tree/main/ci/$LABEL/$HEAD_SHA/$GITHUB_RUN_ID-${GITHUB_RUN_ATTEMPT:-1}"
}

case ${1:-} in
status)
  context=$2 state=$3 description=$4 url=${5:-$(results_url)}
  body=$(python3 -I -c 'import json,sys; print(json.dumps({"state": sys.argv[1], "context": sys.argv[2], "description": sys.argv[3][:140], "target_url": sys.argv[4]}))' \
    "$state" "$context" "$description" "$url")
  curl -sS --fail -o /dev/null -X POST \
    -H "Authorization: Bearer $KERNEL_READ" -H "Accept: application/vnd.github+json" \
    "https://api.github.com/repos/SpindleLabs-app/kernel/statuses/$HEAD_SHA" -d "$body"
  ;;
save)
  job=$2 dir=$3
  work=$(mktemp -d)
  dest="${RESULTS_PATH:-ci/$LABEL/$HEAD_SHA/$GITHUB_RUN_ID-${GITHUB_RUN_ATTEMPT:-1}}/$job"
  # Only this save's own folder is ever read or written, and kernel-results
  # holds every run's logs, so the clone takes no file contents (the clone was
  # most of the 70 to 115 seconds a save took, 2026-11-11): a blobless, sparse
  # one, with just $dest checked out (a repo or git that cannot filter clones
  # all the same, only slower).
  git clone -q --depth 1 --filter=blob:none --sparse "${RESULTS_REPO:-https://x-access-token:$RESULTS_WRITE@github.com/SpindleLabs-app/kernel-results.git}" "$work/r" 2>/dev/null
  git -C "$work/r" sparse-checkout set "$dest" >/dev/null 2>&1
  mkdir -p "$work/r/$dest"
  # GitHub refuses a push with a file over 100 MB, so files over 50 MB stay
  # behind (the release check's three 1.3 GB answer files made every save
  # of the checks fail, 2026-10-28); the line says how many.
  (cd "$dir" && find . -type f -size +50M) >"$work/big"
  tar -C "$dir" -cf - -X "$work/big" . 2>/dev/null | tar -C "$work/r/$dest" -xf - 2>/dev/null || true
  big=$(wc -l <"$work/big" | tr -d ' ')
  left=""
  [ "$big" = 0 ] || left=" ($big over 50 MB left out)"
  cd "$work/r"
  # The runner has no git identity of its own: every command that makes a
  # commit, the rebase below included, is given one.
  id=(-c user.name=kernel-ci -c user.email=kernel-ci@users.noreply.github.com)
  subject="kernel-ci $dest"
  git "${id[@]}" add -A >/dev/null
  git "${id[@]}" commit -qm "$subject" >/dev/null 2>&1 || { echo "could not save $job (nothing to save)"; exit 1; }
  # Several jobs save at once: rebase onto whatever landed meanwhile. Only a
  # push whose HEAD is still this save's commit counts: a rebase that stopped
  # leaves HEAD on another job's commit, and pushing that is "up to date", a
  # success that saves nothing (the 2026-11-03 nightly lost a folder so).
  # In a busy hour many runs save at once (2026-11-04: two shards lost six
  # races running), so it tries 12 times, waiting a random time up to 2, 4,
  # 8, 16 then 32 s between tries: at most about 5 minutes in all
  # (SAVE_WAIT_SCALE=0, for the tests, never waits).
  for n in 1 2 3 4 5 6 7 8 9 10 11 12; do
    if [ "$(git log -1 --format=%s HEAD)" = "$subject" ]; then
      git push -q origin HEAD:main 2>"$work/push" && { echo "saved $job$left"; exit 0; }
      # Only losing the race to another save is worth another try; a push
      # GitHub refuses for what it holds (a large file, a secret) never lands.
      grep -qE 'fetch first|non-fast-forward|Internal Server Error|cannot lock ref' "$work/push" || break
    else
      echo "rejected: lost, the rebase lost the commit" >"$work/push"
      git rebase --abort >/dev/null 2>&1 || true
    fi
    sleep $(( (RANDOM % (1 << (n < 5 ? n : 5)) + 1) * ${SAVE_WAIT_SCALE:-1} ))
    git "${id[@]}" pull -q --rebase origin main >/dev/null 2>&1 || git rebase --abort >/dev/null 2>&1 || true
  done
  # Why, in words only: the push's own message can name private files. It names the repository's path too, so 403 counts
  # only as git writes it ("The requested URL returned error: 403"), never as digits in a folder's name.
  why=$(grep -oE 'GH001|GH013|exceeds|secrets|rejected|non-fast-forward|fetch first|lost|denied|error: 403|timed out|Could not resolve|Internal Server Error|cannot lock ref' "$work/push" | sed 's/^error: 403$/403/' | sort -u | paste -sd, - || true)
  echo "could not save $job (${why:-no reason given})"; exit 1
  ;;
fetch)
  # fetch FOLDER OUT: copies FOLDER of kernel-results (RESULTS_WRITE key) into
  # OUT, printing nothing: the per-run private key a keyed job unseals with.
  folder=$2 out=$3
  [[ $folder =~ ^[A-Za-z0-9._][A-Za-z0-9._/-]*$ && $folder != *..* ]] || { echo "bad folder"; exit 1; }
  work=$(mktemp -d)
  git clone -q --depth 1 --filter=blob:none --sparse "${RESULTS_REPO:-https://x-access-token:$RESULTS_WRITE@github.com/SpindleLabs-app/kernel-results.git}" "$work/r" >/dev/null 2>&1 &&
    git -C "$work/r" sparse-checkout set "$folder" >/dev/null 2>&1 &&
    [ -d "$work/r/$folder" ] || { echo "could not fetch $folder"; exit 1; }
  mkdir -p "$out" && cp -R "$work/r/$folder/." "$out/"
  rm -rf "$work"
  ;;
save-sealed)
  # save-sealed ROOT PRIVATE.pem OUT: every ROOT/sealed-NAME folder (a
  # downloaded artifact) is opened into OUT/NAME and saved to kernel-results
  # as NAME. One that cannot be opened (changed, unsafe) is named, in words,
  # and makes the exit code 1 after the others are done.
  root=$2 key=$3 out=$4 bad=0
  # download-artifact unpacks a pattern matching only one artifact straight
  # into ROOT, without its sealed-NAME folder: files with no such folder are a
  # lost artifact, never "nothing to open" (18 Nov 2026: a night's findings).
  if [ -d "$root" ] && [ -n "$(ls -A "$root")" ] && ! compgen -G "$root/sealed-*/" >/dev/null; then
    echo "found files but no sealed-NAME folder (one artifact downloaded flat?)"; exit 1
  fi
  for d in "$root"/sealed-*/; do
    [ -d "$d" ] || continue
    name=$(basename "$d"); name=${name#sealed-}
    plain_name "$name" || { echo "skipped a folder with an odd name"; bad=1; continue; }
    if python3 -I "$(dirname "${BASH_SOURCE[0]}")/seal.py" unseal "$d" "$out/$name" "$key" 2>/dev/null; then
      "${BASH_SOURCE[0]}" save "$name" "$out/$name" || bad=1
    else
      echo "could not open $name"; bad=1
    fi
  done
  exit $bad
  ;;
open-sealed)
  # open-sealed ROOT PRIVATE.pem OUT: as save-sealed, but only opens each
  # ROOT/sealed-NAME into OUT/NAME, so the caller saves them all in one push
  # (random testing's and fuzzing's collect jobs: twenty folders a run).
  root=$2 key=$3 out=$4 bad=0
  # download-artifact unpacks a pattern matching only one artifact straight
  # into ROOT, without its sealed-NAME folder: files with no such folder are a
  # lost artifact, never "nothing to open" (18 Nov 2026: a night's findings).
  if [ -d "$root" ] && [ -n "$(ls -A "$root")" ] && ! compgen -G "$root/sealed-*/" >/dev/null; then
    echo "found files but no sealed-NAME folder (one artifact downloaded flat?)"; exit 1
  fi
  for d in "$root"/sealed-*/; do
    [ -d "$d" ] || continue
    name=$(basename "$d"); name=${name#sealed-}
    plain_name "$name" || { echo "skipped a folder with an odd name"; bad=1; continue; }
    if python3 -I "$(dirname "${BASH_SOURCE[0]}")/seal.py" unseal "$d" "$out/$name" "$key" 2>/dev/null; then
      echo "opened $name"
    else
      echo "could not open $name"; bad=1
    fi
  done
  exit $bad
  ;;
results-clone)
  dir=$2
  url=${RESULTS_REPO:-https://x-access-token:$RESULTS_WRITE@github.com/SpindleLabs-app/kernel-results.git}
  # No test-results branch yet (a new repo): its default branch, which the collect scripts leave for an orphan.
  git clone -q --single-branch --branch test-results --depth 1 --filter=blob:none --no-checkout "$url" "$dir" >/dev/null 2>&1 ||
    git clone -q --depth 1 --filter=blob:none --no-checkout "$url" "$dir" >/dev/null 2>&1 || { echo "could not clone kernel-results"; exit 1; }
  git -C "$dir" sparse-checkout set --no-cone '/*' '!/failures/' '!/fuzz/failures/' >/dev/null 2>&1 &&
    git -C "$dir" checkout -q >/dev/null 2>&1 || { echo "could not check out kernel-results"; exit 1; }
  ;;
run|quiet)
  how=$1 name=$2 dir=$3
  shift 3
  mkdir -p "$dir"
  start=$SECONDS code=0
  # The kernel's code (and whatever its build pulls in) runs here, and
  # sees every variable it is started with: none of the keys or tokens goes
  # to it, whatever the step's environment held. quiet is for our own
  # collect scripts only (test_kernel_ci.py checks every workflow's use).
  out=("${KEEP_OUT[@]}")
  [ "$how" = quiet ] && out=("${QUIET_OUT[@]}")
  env "${out[@]}" "$@" >"$dir/$name.log" 2>&1 </dev/null || code=$?
  echo "RESULT $name $([ $code = 0 ] && echo PASS || echo FAIL) $((SECONDS - start))"
  exit $code
  ;;
bare)
  shift
  exec env "${KEEP_OUT[@]}" "$@" </dev/null
  ;;
checkout)
  dir=$2 ref=$3 also=${4:-}
  [[ $ref =~ ^[A-Za-z0-9._][A-Za-z0-9._/-]*$ && ( -z $also || $also =~ ^[0-9a-f]{40}$ ) ]] || { echo "bad kernel ref"; exit 1; }
  # The whole history of REF (and ALSO), and nothing else: the release
  # build numbers itself from main's merge order, which a shallow clone
  # can't give (release-build failed on every run after depth 1, 10-29).
  # Only a SPARSE checkout (the oracle's scripts) takes depth 1.
  depth=""
  [ -n "${SPARSE:-}" ] && depth="--depth 1"
  # SPARSE=oracle: the OpenCascade oracle's folder, and then each other kernel
  # file it reads, as its own prototypes/oracle/checkout.txt lists them (the
  # oracle began reading one of the kernel's constants files on 4 Dec, and every
  # oracle run crashed on import for a week: SL #939, #943). The list is the
  # kernel's, so this public file names none of its files. Exact paths, not a
  # cone: a cone brings every file beside a listed one too.
  sparse=${SPARSE:-}
  [ "$sparse" = oracle ] && sparse="/prototypes/oracle/"
  auth=()
  [ -z "${KERNEL_SOURCE:-}" ] && auth=(-c "http.extraheader=AUTHORIZATION: basic $(printf 'x-access-token:%s' "$KERNEL_READ" | base64 -w0)")
  {
    git init -q "$dir" &&
      git -C "$dir" "${auth[@]}" fetch -q --no-tags $depth "${KERNEL_SOURCE:-https://github.com/SpindleLabs-app/kernel.git}" "$ref" $also &&
      git -C "$dir" update-ref refs/heads/tested "$(git -C "$dir" rev-parse FETCH_HEAD)" &&
      { [ -z "${SPARSE:-}" ] || git -C "$dir" sparse-checkout set --no-cone $sparse; } &&
      git -C "$dir" checkout -q tested
  } >/dev/null 2>&1 || { echo "could not check out the kernel"; exit 1; }
  if [ "${SPARSE:-}" = oracle ] && [ -f "$dir/prototypes/oracle/checkout.txt" ]; then
    # One repository path a line ("#" lines are notes): letters, digits, ".", "_", "-" and "/", no "..".
    more=()
    while IFS= read -r line || [ -n "$line" ]; do
      line=${line%$'\r'}
      [[ -z $line || $line == \#* ]] && continue
      [[ $line =~ ^[A-Za-z0-9_][A-Za-z0-9._/-]*$ && $line != *..* ]] || { echo "bad line in the oracle's checkout list"; exit 1; }
      more+=("/$line")
    done <"$dir/prototypes/oracle/checkout.txt"
    [ ${#more[@]} -eq 0 ] || git -C "$dir" sparse-checkout add "${more[@]}" >/dev/null 2>&1 || { echo "could not check out the oracle's files"; exit 1; }
  fi
  # With HEAD_SHA set (kernel-ci.yml), the statuses' commit must be the one
  # tested: REF itself (main) or the head of the pull request whose merge
  # REF is (its second parent), so a run can't mark an untested commit green.
  if [ -n "${HEAD_SHA:-}" ]; then
    tested=$(git -C "$dir" rev-parse HEAD)
    # The raw commit: a depth-1 fetch hides parents from git log.
    head2=$(git -C "$dir" cat-file -p "$tested" | sed -n 's/^parent //p' | sed -n 2p)
    [ "$HEAD_SHA" = "$tested" ] || [ "$HEAD_SHA" = "$head2" ] || { echo "the statuses' commit is not the one tested"; exit 1; }
  fi
  ;;
describe)
  failing=$({ sed -n 's/^RESULT \([a-z0-9-]*\) FAIL .*/\1/p' "$2" 2>/dev/null || true; } | { grep -v '^all$' || true; } | head -5 | paste -sd, -)
  if [ -n "$failing" ]; then echo "Failed: $failing"; else echo "$3"; fi
  ;;
filter)
  grep -E '^(RESULT [a-z0-9-]+ (PASS|FAIL) [0-9]+|count ([0-9]+|error)|shards \[[0-9,]*\]|missed [0-9]+|crates (none|(kernel|slice|fea|iga)(,(kernel|slice|fea|iga))*))$' || true
  ;;
keygen|seal|seal-tar|unseal)
  exec python3 -I "$(dirname "${BASH_SOURCE[0]}")/seal.py" "$@"
  ;;
*)
  echo "usage: kernel_ci.sh status|save|run|checkout|describe|filter"; exit 2 ;;
esac
