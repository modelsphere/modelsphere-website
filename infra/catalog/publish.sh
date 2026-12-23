#!/usr/bin/env bash
# Run only in the website's publish job. Always start from the clean base for this branch.
set -euo pipefail
[[ $IMAGE == docker.io/4pdosc/modelsphere-website &&
   $WEBSITE_REVISION =~ ^[0-9a-f]{40}$ && $CATALOG_REVISION =~ ^[0-9a-f]{40}$ ]]
package=$1
case "$WEB_BRANCH" in
  main) channel=production; prefix=prod; revision_tag=production-sha ;;
  develop) channel=develop; prefix=dev; revision_tag=sha ;;
  *) exit 1 ;;
esac
base="$IMAGE:$channel-base-$WEBSITE_REVISION"
tag="$IMAGE:$prefix-$WEBSITE_REVISION-$CATALOG_REVISION"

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

bash infra/catalog/probe.sh "$ref"

# A newer website push or Pages run may have finished during export.
head=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/$WEB_BRANCH" --jq .object.sha)
pages=$(bash infra/catalog/pages.sh)
read -r _ newest <<< "$pages"
if [[ $head != "$WEBSITE_REVISION" || $newest != "$CATALOG_REVISION" ]]; then
  echo "::notice::A newer website or catalog exists. Skipping promotion."
  exit 0
fi
docker buildx imagetools create --tag "$IMAGE:$revision_tag-$WEBSITE_REVISION" --tag "$IMAGE:$channel" "$ref"
[[ $(digest "$IMAGE:$channel") == "$candidate" ]]
echo "Published $tag as $channel ($candidate)" >> "$GITHUB_STEP_SUMMARY"
