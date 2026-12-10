#!/usr/bin/env bash
# Port the beta's site changes to a checkout of the legacy site (gzjwyg/Rat-webs) and run the
# legacy checks. What each step means, and what to do when one stops: README.md next to this file.
#
#   sync.sh check LEGACY                 run the legacy checks once
#   sync.sh apply LEGACY [FIRST [LAST]]  apply patches FIRST..LAST (by number; default: all) in
#                                        order, running the checks after each one
#
# LEGACY is the path of the Rat-webs checkout, on a new branch (not its default branch).
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
PATCHES=$HERE/patches
STEPS=("check:content" "check:content -- --with-examples" "typecheck" "check:boundaries" "test" "build:demo")

die() {
  echo
  echo "STOP: $*" >&2
  exit 1
}

checks() {
  local site=$1/site log step
  [ -f "$site/package.json" ] || die "$1 has no site/package.json: is it a Rat-webs checkout?"
  if [ ! -d "$site/node_modules" ]; then
    echo "  installing dependencies (npm ci)"
    (cd "$site" && npm ci --no-audit --no-fund >/dev/null)
  fi
  log=$(mktemp)
  for step in "${STEPS[@]}"; do
    printf '  %-44s' "npm run $step"
    # shellcheck disable=SC2086 # the step's words are meant to split
    if (cd "$site" && npm run $step) >"$log" 2>&1; then
      echo ok
    else
      echo FAILED
      tail -n 40 "$log"
      rm -f "$log"
      return 1
    fi
  done
  rm -f "$log"
}

apply() {
  local repo=$1 first=${2:-1} last=${3:-9999} branch default p n
  [ -d "$repo/.git" ] || die "$repo is not a git checkout"
  [ ! -d "$repo/.git/rebase-apply" ] || die "an earlier 'git am' is unfinished in $repo. Finish it (README, step 4) or undo it with: git -C $repo am --abort"
  git -C "$repo" diff --quiet && git -C "$repo" diff --cached --quiet || die "$repo has uncommitted changes. Commit or stash them first."
  branch=$(git -C "$repo" rev-parse --abbrev-ref HEAD)
  default=$(git -C "$repo" symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null || true)
  case $branch in "${default#origin/}" | main | master | HEAD) die "$repo is on '$branch'. Create a new branch first (README, step 3)." ;; esac
  git -C "$repo" config user.email >/dev/null || die "git has no user.email in $repo. Set user.name and user.email first (README, step 2)."

  local found=0
  for p in "$PATCHES"/[0-9][0-9][0-9][0-9]-*.patch; do
    n=$((10#$(basename "$p" | cut -c1-4)))
    ((n < first || n > last)) && continue
    found=1
    echo "== $(basename "$p")"
    git -C "$repo" am --3way "$p" || die "patch $n did not apply. Follow README step 4 ('A patch does not apply'), then continue with: $0 apply $repo $((n + 1)) $last"
    checks "$repo" || die "the checks failed after patch $n. Follow README step 4 ('The checks fail')."
  done
  ((found)) || die "no patch numbered $first..$last in $PATCHES"
  echo
  ((last == 9999)) && last=$n
  echo "Done: patches $first..$last are committed on '$branch' and every check passed."
}

case ${1:-} in
  check)
    [ $# -eq 2 ] || die "usage: $0 check LEGACY"
    checks "$2" || die "a check failed (output above)."
    echo "All checks passed."
    ;;
  apply)
    [ $# -ge 2 ] && [ $# -le 4 ] || die "usage: $0 apply LEGACY [FIRST [LAST]]"
    apply "$2" "${3:-1}" "${4:-9999}"
    ;;
  *) die "usage: $0 check LEGACY | $0 apply LEGACY [FIRST [LAST]]" ;;
esac
