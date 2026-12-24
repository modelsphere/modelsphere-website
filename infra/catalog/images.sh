#!/usr/bin/env bash
# Return "<website> <catalog>" or "<website> base" only when both platforms agree.
# Only an absent tag permits fallback. Registry and authentication errors are fatal.
image_revisions() {
  local ref=$1 metadata err="$RUNNER_TEMP/inspect.err"
  if ! metadata=$(docker buildx imagetools inspect "$ref" --format '{{json .Image}}' 2>"$err"); then
    if grep -Eqi '(: not found|manifest unknown|no such manifest)' "$err"; then
      echo missing
      return
    fi
    cat "$err" >&2
    return 1
  fi
  jq -er '
    def sha: type == "string" and test("^[0-9a-f]{40}$");
    [.["linux/amd64"], .["linux/arm64"]]
    | map(.config.Labels | [.["org.opencontainers.image.revision"], .["io.modelsphere.catalog.revision"]])
    | unique
    | if length == 1 and (.[0][0] | sha) and (.[0][1] == null or (.[0][1] | sha))
      then .[0] | "\(.[0]) \(.[1] // "base")"
      else "invalid" end' <<< "$metadata"
}
