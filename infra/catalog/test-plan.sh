#!/usr/bin/env bash
# Run the release planner offline. No registry, credentials or real GitHub calls.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export RUNNER_TEMP="$tmp" GITHUB_OUTPUT="$tmp/output" GITHUB_STEP_SUMMARY="$tmp/summary"
export IMAGE=test/website GITHUB_REPOSITORY=test/website
export main_sha=1111111111111111111111111111111111111111
export dev_sha=2222222222222222222222222222222222222222
export catalog_sha=3333333333333333333333333333333333333333

gh() {
  case "$2" in
    */pages.yml/runs*)
      jq -n --arg sha "$catalog_sha" '
        {full_name: "modelsphere/model-catalog"} as $repo |
        {workflow_runs:[{id:123, repository:$repo, head_repository:$repo,
          path:".github/workflows/pages.yml",head_branch:"master",event:"push",
          conclusion:"success",head_sha:$sha}]}' ;;
    */heads/main) echo "$main_sha" ;;
    */heads/develop) echo "$dev_sha" ;;
    *) return 1 ;;
  esac
}
docker() {
  local web cat=
  case "$4" in
    "$IMAGE:production-base-$main_sha") web=$main_sha ;;
    "$IMAGE:develop-base-$dev_sha") web=$dev_sha ;;
    "$IMAGE:production") web=$main_sha; cat=$catalog_sha ;;
    "$IMAGE:develop") web=$dev_sha; cat=$catalog_sha ;;
    *) return 1 ;;
  esac
  case "$scenario:$4" in
    denied:*) echo "unauthorized" >&2; return 1 ;;
    first:*:production|pending:*:develop-base-*) echo "$4: not found" >&2; return 1 ;;
    stale:*|pending:*) cat= ;;
  esac
  jq -n --arg web "$web" --arg cat "$cat" '
    {config:{Labels:{"org.opencontainers.image.revision":$web,
      "io.modelsphere.catalog.revision":(if $cat == "" then null else $cat end)}}} as $image |
    {"linux/amd64":$image, "linux/arm64":$image}'
}
export -f gh docker

plan() {
  : > "$GITHUB_OUTPUT"
  scenario=$1 GITHUB_EVENT_NAME=$2 GITHUB_REF="refs/heads/$3" GITHUB_SHA=$4 \
    bash infra/catalog/plan.sh || return 1
  local result
  result=$(sed -n 's/^targets=//p' "$GITHUB_OUTPUT" | jq -er 'map(.channel) | join(",")')
  [[ $result == "$5" ]] || { echo "Expected '$5', got '$result'" >&2; exit 1; }
  if [[ -n $result ]]; then grep -qx update=true "$GITHUB_OUTPUT"; else grep -qx update=false "$GITHUB_OUTPUT"; fi
}
plan first push main "$main_sha" production
plan stale workflow_dispatch develop "$dev_sha" develop
plan stale schedule main "$main_sha" production,develop
plan current schedule main "$main_sha" ''
plan pending schedule main "$main_sha" production
plan stale push main "$dev_sha" ''
if plan denied push main "$main_sha" production; then exit 1; fi
if plan pending push develop "$dev_sha" develop; then exit 1; fi
if plan stale pull_request main "$main_sha" production; then exit 1; fi
echo 'Catalog release planning checks passed.'
