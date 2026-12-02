#!/usr/bin/env bash
# Safe pull: keeps local uncommitted edits in a stash, fast-forwards the branch,
# then restores the edits. If restoring conflicts, the stash is kept and printed.
#
# Usage: bash scripts/safe-pull.sh [branch]   (default branch: main)

set -euo pipefail

BRANCH="${1:-main}"

say() { printf '%s\n' "$*"; }
fail() { printf 'error: %s\n' "$*" >&2; exit 1; }

git rev-parse --is-inside-work-tree >/dev/null 2>&1 || fail "this directory is not a git repository"

CURRENT=$(git rev-parse --abbrev-ref HEAD)
[ "$CURRENT" = "$BRANCH" ] || fail "current branch is '$CURRENT'; switch to '$BRANCH' first (git switch $BRANCH)"

say "fetching origin/$BRANCH ..."
git fetch origin "$BRANCH"

if [ -z "$(git status --porcelain)" ]; then
  if ! git merge --ff-only "origin/$BRANCH" >/dev/null; then
    fail "fast-forward was not possible (local branch has diverged from origin/$BRANCH)."
  fi
  say "done: working tree was clean, fast-forwarded to origin/$BRANCH."
  exit 0
fi

say ""
say "local changes found and will be stashed:"
git status --short

STASH_MSG="safe-pull $(date +%Y-%m-%dT%H:%M:%S)"
git stash push -m "$STASH_MSG" >/dev/null
say ""
say "saved as stash: $STASH_MSG"

if ! git merge --ff-only "origin/$BRANCH"; then
  git stash pop >/dev/null 2>&1 || true
  fail "fast-forward was not possible (local branch has diverged from origin/$BRANCH). Your changes were restored; resolve by hand."
fi

if git stash pop >/dev/null; then
  say "done: branch updated and local changes restored."
  exit 0
fi

say ""
say "conflict while restoring your local changes."
say "The stash was NOT dropped; it is still listed by 'git stash list'."
say "Edit the files below, remove the <<<<<<< markers, then run:"
say "  git add <files> && git stash drop"
say ""
git status --short
exit 1
