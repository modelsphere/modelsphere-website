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
export published_main=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export published_dev=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
export old_catalog=cccccccccccccccccccccccccccccccccccccccc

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
  local web cat= split=false
  case "$4" in
    "$IMAGE:production-base-$main_sha") web=$main_sha ;;
    "$IMAGE:develop-base-$dev_sha") web=$dev_sha ;;
    "$IMAGE:production-base-$published_main") web=$published_main ;;
    "$IMAGE:develop-base-$published_dev") web=$published_dev ;;
    "$IMAGE:production") web=$main_sha; cat=$catalog_sha ;;
    "$IMAGE:develop") web=$dev_sha; cat=$catalog_sha ;;
    *) return 1 ;;
  esac
  case "$scenario:$4" in
    denied:*) echo "unauthorized" >&2; return 1 ;;
    first:*:production|pending:*:develop-base-*) echo "$4: not found" >&2; return 1 ;;
    stale:*|pending:*) cat= ;;
    fallback-both:*:production) web=$published_main; cat=$old_catalog ;;
    fallback-both:*:production-base-"$main_sha") echo "$4: not found" >&2; return 1 ;;
    fallback-first:*:develop) echo "$4: not found" >&2; return 1 ;;
    fallback-current:*:develop) web=$published_dev ;;
    fallback-split:*:develop) web=$published_dev; cat=$old_catalog; split=true ;;
    fallback*:*:develop) web=$published_dev; cat=$old_catalog ;;
    fallback-ready:*:develop-base-"$dev_sha") ;;
    fallback-denied:*:develop-base-"$dev_sha") echo "unauthorized" >&2; return 1 ;;
    fallback-invalid:*:develop-base-"$dev_sha") cat=$old_catalog ;;
    fallback*:*:develop-base-"$dev_sha") echo "$4: not found" >&2; return 1 ;;
    fallback-dirty:*:develop-base-"$published_dev") cat=$old_catalog ;;
    fallback-missing:*:develop-base-"$published_dev") echo "$4: not found" >&2; return 1 ;;
    fallback-mismatch:*:develop-base-"$published_dev") web=$dev_sha ;;
  esac
  jq -n --arg web "$web" --arg cat "$cat" --argjson split "$split" '
    {config:{Labels:{"org.opencontainers.image.revision":$web,
      "io.modelsphere.catalog.revision":(if $cat == "" then null else $cat end)}}} as $image |
    {"linux/amd64":$image, "linux/arm64":$image}
    | if $split then .["linux/arm64"].config.Labels["org.opencontainers.image.revision"] = null else . end'
}
export -f gh docker

plan() {
  : > "$GITHUB_OUTPUT"
  scenario=$1 GITHUB_EVENT_NAME=$2 GITHUB_REF="refs/heads/$3" GITHUB_SHA=$4 \
    bash infra/catalog/plan.sh || return 1
  local result
  targets=$(sed -n 's/^targets=//p' "$GITHUB_OUTPUT")
  result=$(jq -er 'map(.channel) | join(",")' <<< "$targets")
  [[ $result == "$5" ]] || { echo "Expected '$5', got '$result'" >&2; exit 1; }
  if [[ -n $result ]]; then grep -qx update=true "$GITHUB_OUTPUT"; else grep -qx update=false "$GITHUB_OUTPUT"; fi
}
plan first push main "$main_sha" production
plan stale workflow_dispatch develop "$dev_sha" develop
plan stale schedule main "$main_sha" production,develop
plan current schedule main "$main_sha" ''
plan pending schedule main "$main_sha" production
plan fallback schedule main "$main_sha" develop
jq -e '.[0] == {branch:"develop", channel:"develop", head:env.dev_sha,
  website:env.published_dev, previous_catalog:env.old_catalog}' <<< "$targets" >/dev/null
plan fallback-both schedule main "$main_sha" production,develop
jq -e 'map(.website) == [env.published_main, env.published_dev] and
  map(.head) == [env.main_sha, env.dev_sha]' <<< "$targets" >/dev/null
plan fallback-ready schedule main "$main_sha" develop
jq -e '.[0].website == env.dev_sha and .[0].previous_catalog == ""' <<< "$targets" >/dev/null
for reason in current first split dirty missing mismatch invalid; do
  plan "fallback-$reason" schedule main "$main_sha" ''
done
if plan fallback-denied schedule main "$main_sha" ''; then exit 1; fi
if plan fallback workflow_dispatch develop "$dev_sha" develop; then exit 1; fi
if plan fallback push develop "$dev_sha" develop; then exit 1; fi
plan stale push main "$dev_sha" ''
if plan denied push main "$main_sha" production; then exit 1; fi
if plan pending push develop "$dev_sha" develop; then exit 1; fi
if plan stale pull_request main "$main_sha" production; then exit 1; fi
echo 'Catalog release planning checks passed.'
