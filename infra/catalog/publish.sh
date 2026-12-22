#!/usr/bin/env bash
# Run only in the website's publish job. Never use the moving develop image as a base.
set -euo pipefail
[[ $IMAGE == docker.io/4pdosc/modelsphere-website &&
   $WEBSITE_REVISION =~ ^[0-9a-f]{40}$ && $CATALOG_REVISION =~ ^[0-9a-f]{40}$ ]]
package=$1
base="$IMAGE:develop-base-$WEBSITE_REVISION"
tag="$IMAGE:dev-$WEBSITE_REVISION-$CATALOG_REVISION"

digest() {
  docker buildx imagetools inspect "$1" | awk '$1 == "Digest:" {print $2}'
}

base_digest=$(digest "$base")
[[ $base_digest =~ ^sha256:[0-9a-f]{64}$ ]]
docker buildx build --platform linux/amd64,linux/arm64 \
  --build-arg "WEBSITE_BASE=$IMAGE@$base_digest" \
  --build-arg "CATALOG_REVISION=$CATALOG_REVISION" \
  --provenance=false --sbom=false --output type=image,push=true,oci-mediatypes=false \
  --file infra/catalog/Dockerfile --tag "$tag" "$package"

candidate=$(digest "$tag")
[[ $candidate =~ ^sha256:[0-9a-f]{64}$ ]]
ref="$IMAGE@$candidate"
docker buildx imagetools inspect "$ref" --format '{{json .Image}}' |
  jq -e --arg web "$WEBSITE_REVISION" --arg catalog "$CATALOG_REVISION" '
    [.["linux/amd64"], .["linux/arm64"]] | all(.config.Labels |
      .["org.opencontainers.image.revision"] == $web and
      .["io.modelsphere.catalog.revision"] == $catalog)'

# Probe the pushed candidate without any host catalog mount before moving develop.
cid=$(docker run --rm -d -p 127.0.0.1::8080 "$ref")
trap 'docker stop "$cid" >/dev/null' EXIT
port=$(docker port "$cid" 8080/tcp | cut -d: -f2)
export CATALOG_PROBE_BASE="http://127.0.0.1:$port/model-catalog/"
bash infra/deploy/check-catalog.sh
curl -fsS "http://127.0.0.1:$port/version.json" | jq -e --arg sha "$WEBSITE_REVISION" '.commit == $sha'

# A newer website push or Pages run may have finished during export.
head=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/develop" --jq .object.sha)
pages=$(bash infra/catalog/pages.sh)
read -r _ newest <<< "$pages"
if [[ $head != "$WEBSITE_REVISION" || $newest != "$CATALOG_REVISION" ]]; then
  echo "::notice::A newer website or catalog exists. Skipping promotion."
  exit 0
fi
docker buildx imagetools create --tag "$IMAGE:sha-$WEBSITE_REVISION" --tag "$IMAGE:develop" "$ref"
[[ $(digest "$IMAGE:develop") == "$candidate" ]]
echo "Published $tag as develop ($candidate)" >> "$GITHUB_STEP_SUMMARY"
