#!/usr/bin/env bash
# Run from a checkout before publishing the website. No registry credentials needed.
set -euo pipefail
source_file=$(dirname "$0")/../../content/catalog/source.json
public=$(jq -er '.baseUrl' "$source_file")
raw=$(jq -er '.rawBase' "$source_file")
[[ $public == https://modelsphere.tech/model-catalog/ && $raw == "$public"raw/ ]]
base=${CATALOG_PROBE_BASE:-$public}
probe=(curl --retry 5 --retry-connrefused --retry-delay 1 --connect-timeout 5 --max-time 20 -fsS)
if [[ -n ${CATALOG_RESOLVE:-} ]]; then
  # Keep TLS hostname verification and bypass any runner proxy for the local test port.
  probe+=(--noproxy '*' --resolve "$CATALOG_RESOLVE")
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

get() {
  # Do not follow redirects back to a different origin.
  local status
  status=$("${probe[@]}" "${@:3}" -D "$work/headers" -o "$work/$2" -w '%{http_code}' "$base$1")
  [[ $status == 200 ]] || { echo "Unexpected HTTP $status for $base$1" >&2; exit 1; }
}

get index-v2.json index
jq -e --arg site "$public" --arg raw "$raw" \
  '.site == $site and .raw == $raw and (.commit | test("^[0-9a-f]{40}$")) and (.models | length > 0)' \
  "$work/index" >/dev/null
get api/v2/ capabilities
jq -e '.write == false' "$work/capabilities" >/dev/null

# Check a historical revision if possible. Reports use the catalog commit instead.
history=$(jq -er '.models[0].variants[0].history' "$work/index")
get "$history" history
sha=$(jq -er '.revisions[-1].commit' "$work/history")
path=$(jq -er '.path' "$work/history")
get "raw/$sha/$path" recipe
grep -qi '^content-type: text/plain' "$work/headers"
grep -qi '^x-content-type-options: nosniff' "$work/headers"
digest=$(openssl dgst -sha256 -r "$work/recipe" | cut -d' ' -f1)
jq -e --arg digest "sha256:$digest" '.revisions[-1].digest == $digest' "$work/history" >/dev/null

commit=$(jq -er '.commit' "$work/index")
report=$(jq -er '[.models[] | select(.reports | length > 0) | "models/\(.name)/\(.reports[0])"][0]' "$work/index")
get "raw/$commit/$report" report
grep -qi '^content-type: text/plain' "$work/headers"
grep -qi '^x-content-type-options: nosniff' "$work/headers"
grep -qi '<html' "$work/report"
# Only new candidate images and the local ingress fixture require compression.
# Scheduled refreshes can reuse an older published website base.
if [[ -n ${CATALOG_PROBE_BASE:-} && -z ${PREVIOUS_CATALOG:-} ]] && (( $(wc -c < "$work/report") >= 1024 )); then
  get "raw/$commit/$report" decoded --http1.0 --compressed -H 'Accept-Encoding: gzip' -H 'Via: 1.1 catalog-probe'
  grep -Eqi '^content-encoding:[[:space:]]*gzip[[:space:]]*$' "$work/headers"
  grep -Eqi '^vary:.*accept-encoding' "$work/headers"
  cmp "$work/report" "$work/decoded"
  echo "Verified gzip and decoded report bytes for $report"
fi
echo "Catalog $commit verified at $base (read-only, YAML $sha, report $report)"

if [[ -n ${CATALOG_REVISION:-} ]]; then
  get manifest.json manifest
  digest=$(openssl dgst -sha256 -r "$work/index" | cut -d' ' -f1)
  jq -e --arg revision "$CATALOG_REVISION" --arg commit "$commit" --arg digest "sha256:$digest" \
    '.revision == $revision and .commit == $commit and .files["index-v2.json"] == $digest' "$work/manifest" >/dev/null
  get "$report" live
  cmp "$work/report" "$work/live"
  grep -qi '^content-type: text/html' "$work/headers"
  grep -Eqi '^content-security-policy: sandbox allow-scripts allow-downloads[[:space:]]*$' "$work/headers"
  echo "Bundled catalog $CATALOG_REVISION and direct report sandbox verified"
fi
