#!/bin/bash
# Vercel "Ignored Build Step": exit 0 = SKIP build, exit 1 = BUILD.
# cost: skip preview builds for Dependabot branches and for commits that don't touch the app.
# Note: production deploys are triggered by the Vercel GitHub App on push to main.
# Production (main) builds unless the commit touches only non-runtime files
# (tests, module manifests/docs, module tooling, CI, docs) — saves Vercel build quota.
set -u
NON_RUNTIME='^(docs/|scripts/vercel-ignore-build\.sh$|\.github/|\.agents/|plans/|apps/web/tests/|scripts/modules/|modules/)|\.md$|(^|/)module\.json$|(^|/)identity\.json$'
# Compare against the last SUCCESSFUL production deployment (VERCEL_GIT_PREVIOUS_SHA), not just
# HEAD^: when several commits land in one push (e.g. a runtime fix followed by a tests-only commit),
# HEAD^..HEAD alone would skip the build and leave the runtime fix undeployed (seen 2026-12-06:
# 5a72db89 regenerated security-docs.generated.ts, tip 3692a956 was tests-only -> prod stayed stale).
# If the previous SHA is set but not present in Vercel's shallow clone, BUILD (fail safe).
if [ "${VERCEL_ENV:-}" = "production" ]; then
  BASE=""
  if [ -n "${VERCEL_GIT_PREVIOUS_SHA:-}" ]; then
    if git cat-file -e "${VERCEL_GIT_PREVIOUS_SHA}^{commit}" 2>/dev/null; then
      BASE="$VERCEL_GIT_PREVIOUS_SHA"
    else
      echo "Build: previous production SHA not in clone"; exit 1
    fi
  elif git rev-parse HEAD^ >/dev/null 2>&1; then
    BASE="HEAD^"
  fi
  if [ -n "$BASE" ]; then
    CHANGED=$(git diff --name-only "$BASE" HEAD)
    if [ -n "$CHANGED" ] && ! echo "$CHANGED" | grep -qvE "$NON_RUNTIME"; then
      echo "Skip: production commit touches only non-runtime files"; exit 0
    fi
  fi
  exit 1
fi
# cost (Function Storage): every READY deployment keeps its own copy of all function bundles,
# and automatic previews of every feature branch filled the 10 GB Hobby quota (Oct 2026).
# Previews are deliberate only: push to a branch named preview/<name>, or set
# ALLOW_PREVIEW_BUILD=1 on a one-off deployment.
case "${VERCEL_GIT_COMMIT_REF:-}" in
  preview/*) ;;
  *) if [ "${ALLOW_PREVIEW_BUILD:-}" != "1" ]; then echo "Skip: automatic preview (use a preview/* branch)"; exit 0; fi ;;
esac
# Only docs/CI/agent files changed since previous commit → skip.
if git rev-parse HEAD^ >/dev/null 2>&1; then
  CHANGED=$(git diff --name-only HEAD^ HEAD)
  if [ -n "$CHANGED" ] && ! echo "$CHANGED" | grep -qvE '^(docs/|\.github/|\.agents/|plans/|.*\.md$)'; then
    echo "Skip: docs/CI-only change"; exit 0
  fi
fi
exit 1
