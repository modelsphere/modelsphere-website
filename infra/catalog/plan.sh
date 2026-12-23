#!/usr/bin/env bash
# A scheduled run shares a single export between the eligible website branches.
set -euo pipefail
case "$GITHUB_EVENT_NAME:$GITHUB_REF" in
  schedule:refs/heads/main) branches=(main develop) ;;
  push:refs/heads/main|push:refs/heads/develop|workflow_dispatch:refs/heads/main|workflow_dispatch:refs/heads/develop)
    branches=("${GITHUB_REF#refs/heads/}") ;;
  *) echo "Unexpected catalog trigger: $GITHUB_EVENT_NAME $GITHUB_REF" >&2; exit 1 ;;
esac

pages=$(bash infra/catalog/pages.sh)
read -r run catalog <<< "$pages"
echo "Pages run $run, catalog $catalog"
echo "catalog=$catalog" >> "$GITHUB_OUTPUT"
echo "run=$run" >> "$GITHUB_OUTPUT"

# A missing tag is expected on the first release. Registry/auth failures must surface.
inspect() {
  local out=$1 ref=$2
  if docker buildx imagetools inspect "$ref" --format '{{json .Image}}' > "$out" 2> "$out.err"; then
    jq -e 'type == "object"' "$out" >/dev/null
  elif grep -Eqi '(: not found|manifest unknown|no such manifest)' "$out.err"; then
    echo '{}' > "$out"
  else
    cat "$out.err" >&2
    exit 1
  fi
}

targets='[]'
for branch in "${branches[@]}"; do
  channel=develop
  if [[ $branch == main ]]; then channel=production; fi
  web=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/$branch" --jq .object.sha)
  [[ $web =~ ^[0-9a-f]{40}$ ]]
  if [[ $GITHUB_EVENT_NAME != schedule && $web != "$GITHUB_SHA" ]]; then
    echo "::notice::Superseded $branch build. Skipping."
    continue
  fi
  inspect "$RUNNER_TEMP/live.json" "$IMAGE:$channel"
  if jq -e --arg web "$web" --arg catalog "$catalog" '
    [.["linux/amd64"], .["linux/arm64"]] | all(.config.Labels |
      .["org.opencontainers.image.revision"] == $web and
      .["io.modelsphere.catalog.revision"] == $catalog)' "$RUNNER_TEMP/live.json" >/dev/null; then
    echo "$channel already has $web + $catalog. Skipping." | tee -a "$GITHUB_STEP_SUMMARY"
    continue
  fi
  # A new branch head may still be in CI. Never build on an old or already bundled image.
  inspect "$RUNNER_TEMP/base.json" "$IMAGE:$channel-base-$web"
  if ! jq -e --arg web "$web" '
    [.["linux/amd64"], .["linux/arm64"]] | all(.config.Labels |
      .["org.opencontainers.image.revision"] == $web and
      .["io.modelsphere.catalog.revision"] == null)' "$RUNNER_TEMP/base.json" >/dev/null; then
    echo "::notice::Waiting for verified $channel base $web."
    [[ $GITHUB_EVENT_NAME == schedule ]] || exit 1
    continue
  fi
  targets=$(jq -c --arg branch "$branch" --arg web "$web" --arg channel "$channel" \
    '. + [{branch: $branch, website: $web, channel: $channel}]' <<< "$targets")
done
echo "targets=$targets" | tee -a "$GITHUB_OUTPUT"
if [[ $targets == '[]' ]]; then echo 'update=false'; else echo 'update=true'; fi >> "$GITHUB_OUTPUT"
