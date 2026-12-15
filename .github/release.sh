#!/usr/bin/env bash
# Called by .github/workflows/release.yml. DRY_RUN=1 prints what it would do.
set -euo pipefail
repo="${GITHUB_REPOSITORY:-ddonnelly19/html-data-table}"
run() { if [ -n "${DRY_RUN:-}" ]; then echo "would run: $*"; else "$@"; fi; }

# 1. Tag the current version at the commit that set it in package.json.
version=$(node -p "require('./package.json').version")
tag="v$version"
if ! git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then
  commit=$(git log -1 --format=%H -S"\"version\": \"$version\"" -- package.json)
  [ -n "$commit" ] || { echo "No commit sets version $version"; exit 1; }
  echo "Tagging $tag at $commit"
  run gh api "repos/$repo/git/refs" -f ref="refs/tags/$tag" -f sha="$commit" >/dev/null
  run git tag "$tag" "$commit"
fi

# 2. Publish a release for every version tag that has none.
released=$(gh api "repos/$repo/releases?per_page=100" --jq '.[].tag_name')
newest=$(git tag -l 'v[0-9]*' --sort=-v:refname | head -1)
for t in $(git tag -l 'v[0-9]*' --sort=v:refname); do
  grep -qxF "$t" <<<"$released" && continue
  v=${t#v}
  notes=$(git show "$t:CHANGELOG.md" | awk -v v="$v" '
    index($0, "## " v " ") == 1 { f = 1; next }
    /^## / && f { exit }
    f' | sed -e '/./,$!d')
  if [ -z "$notes" ]; then echo "No CHANGELOG section for $v, skipping"; continue; fi
  latest=false; [ "$t" = "$newest" ] && latest=true
  echo "Releasing $t (latest: $latest)"
  run gh api "repos/$repo/releases" -f tag_name="$t" -f name="$v" \
    -f body="$notes" -f make_latest="$latest" --jq .html_url
done
