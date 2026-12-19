#!/usr/bin/env bash
# Called by .github/workflows/downstream.yml once every table is checked. Reads results/<name>.json and .md.
# On a pull request: one comment, updated on each run. On main or a manual run: opens an issue when a table fails,
# comments on it while it keeps failing, and closes it once every table passes. DRY_RUN=1 prints the report only.
set -euo pipefail
repo="${GITHUB_REPOSITORY:?}"
marker="<!-- downstream-check -->"
total=0; failed=0; sections=""
for name in $(jq -r '.[]' <<<"$TABLES"); do
  total=$((total + 1))
  if [ -f "results/$name.json" ]; then
    [ "$(jq -r .ok "results/$name.json")" = true ] || failed=$((failed + 1))
    sections+="$(cat "results/$name.md")"$'\n\n'
  else
    failed=$((failed + 1))
    sections+="### ❌ $name"$'\n\n'"- ❌ the check stopped before it wrote a result: see the run's log"$'\n\n'
  fi
done
if [ "$failed" -eq 0 ]; then head="✅ All $total downstream tables build and pass with this change"
else head="❌ $failed of $total downstream tables fail with this change"; fi
body="$marker
## $head

Tested ${SHA:0:7} · [run log]($RUN_URL)

$sections"
[ ${#body} -le 60000 ] || body="${body:0:60000}"$'\n\n… cut to fit a comment: the run log has the rest'
echo "$body"
[ -n "${DRY_RUN:-}" ] && exit 0

if [ -n "${PR:-}" ]; then
  id=$(gh api "repos/$repo/issues/$PR/comments?per_page=100" --jq "[.[] | select(.user.login == \"github-actions[bot]\" and (.body | startswith(\"$marker\")))][0].id // empty")
  if [ -n "$id" ]; then gh api -X PATCH "repos/$repo/issues/comments/$id" -f body="$body" >/dev/null
  else gh api "repos/$repo/issues/$PR/comments" -f body="$body" >/dev/null; fi
  exit 0
fi

issue=$(gh api "repos/$repo/issues?state=open&per_page=100" --jq "[.[] | select(.pull_request == null and (.body // \"\" | startswith(\"$marker\")))][0].number // empty")
if [ "$failed" -gt 0 ]; then
  if [ -n "$issue" ]; then gh api "repos/$repo/issues/$issue/comments" -f body="$body" >/dev/null
  else
    n=$(gh api "repos/$repo/issues" -f title="Downstream tables fail on main" -f body="$body" --jq .number)
    gh api -X PATCH "repos/$repo/issues/$n" -f type=Bug >/dev/null 2>&1 || true  # issue types are optional
  fi
elif [ -n "$issue" ]; then
  gh api "repos/$repo/issues/$issue/comments" -f body="$body" >/dev/null
  gh api -X PATCH "repos/$repo/issues/$issue" -f state=closed -f state_reason=completed >/dev/null
fi
