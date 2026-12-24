#!/usr/bin/env bash
# A scheduled run shares a single export between the eligible website branches.
set -euo pipefail
source infra/catalog/images.sh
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

targets='[]'
for branch in "${branches[@]}"; do
  channel=develop
  if [[ $branch == main ]]; then channel=production; fi
  head=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/$branch" --jq .object.sha)
  [[ $head =~ ^[0-9a-f]{40}$ ]] || exit 1
  if [[ $GITHUB_EVENT_NAME != schedule && $head != "$GITHUB_SHA" ]]; then
    echo "::notice::Superseded $branch build. Skipping."
    continue
  fi
  live=$(image_revisions "$IMAGE:$channel")
  if [[ $live == "$head $catalog" ]]; then
    echo "$channel already has $head + $catalog. Skipping." | tee -a "$GITHUB_STEP_SUMMARY"
    continue
  fi

  web=$head
  previous_catalog=
  base=$(image_revisions "$IMAGE:$channel-base-$head")
  # Website CI may be pending or failed. Only the scheduler may keep the live
  # website version and rebuild from its clean base when the catalog changes.
  if [[ $GITHUB_EVENT_NAME == schedule && $base == missing ]]; then
    read -r web previous_catalog <<< "$live"
    if [[ ! $previous_catalog =~ ^[0-9a-f]{40}$ || $web == "$head" ]]; then
      echo "::notice::No usable published $channel version while waiting for base $head."
      continue
    fi
    if [[ $previous_catalog == "$catalog" ]]; then
      echo "$channel already has catalog $catalog on $web. Waiting for base $head." | tee -a "$GITHUB_STEP_SUMMARY"
      continue
    fi
    base=$(image_revisions "$IMAGE:$channel-base-$web")
  fi
  if [[ $base != "$web base" ]]; then
    echo "::notice::Waiting for verified $channel base $web."
    [[ $GITHUB_EVENT_NAME == schedule ]] || exit 1
    continue
  fi
  if [[ $web != "$head" ]]; then
    echo "$channel base $head is unavailable. Updating catalog on published website $web." | tee -a "$GITHUB_STEP_SUMMARY"
  fi
  targets=$(jq -c --arg branch "$branch" --arg web "$web" --arg channel "$channel" \
    --arg head "$head" --arg previous "$previous_catalog" \
    '. + [{branch: $branch, website: $web, channel: $channel, head: $head, previous_catalog: $previous}]' <<< "$targets")
done
echo "targets=$targets" | tee -a "$GITHUB_OUTPUT"
if [[ $targets == '[]' ]]; then echo 'update=false'; else echo 'update=true'; fi >> "$GITHUB_OUTPUT"
