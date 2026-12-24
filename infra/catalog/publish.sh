#!/usr/bin/env bash
# Run only in the website's publish job. Always start from the clean base for this branch.
set -euo pipefail
source infra/catalog/images.sh
[[ $IMAGE == docker.io/4pdosc/modelsphere-website &&
   $PLANNED_HEAD =~ ^[0-9a-f]{40}$ &&
   $WEBSITE_REVISION =~ ^[0-9a-f]{40}$ && $CATALOG_REVISION =~ ^[0-9a-f]{40}$ ]] || exit 1
if [[ $PLANNED_HEAD != "$WEBSITE_REVISION" ]]; then
  [[ $GITHUB_EVENT_NAME == schedule && $PREVIOUS_CATALOG =~ ^[0-9a-f]{40}$ &&
     $PREVIOUS_CATALOG != "$CATALOG_REVISION" ]] || { echo "Invalid catalog fallback" >&2; exit 1; }
fi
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
[[ $base_digest =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
base_revisions=$(image_revisions "$IMAGE@$base_digest")
[[ $base_revisions == "$WEBSITE_REVISION base" ]] || { echo "Invalid base $base@$base_digest" >&2; exit 1; }
docker buildx build --platform linux/amd64,linux/arm64 \
  --build-arg "WEBSITE_BASE=$IMAGE@$base_digest" \
  --build-arg "CATALOG_REVISION=$CATALOG_REVISION" \
  --provenance=false --sbom=false --output type=image,push=true,oci-mediatypes=false \
  --file infra/catalog/Dockerfile --tag "$tag" "$package"

candidate=$(digest "$tag")
[[ $candidate =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
ref="$IMAGE@$candidate"
revisions=$(image_revisions "$ref")
[[ $revisions == "$WEBSITE_REVISION $CATALOG_REVISION" ]] || { echo "Invalid candidate $ref" >&2; exit 1; }

bash infra/catalog/probe.sh "$ref"

# A newer website push or Pages run may have finished during export.
head=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/$WEB_BRANCH" --jq .object.sha)
pages=$(bash infra/catalog/pages.sh)
read -r _ newest <<< "$pages"
if [[ $head != "$PLANNED_HEAD" || $newest != "$CATALOG_REVISION" ]]; then
  echo "::notice::A newer website or catalog exists. Skipping promotion."
  exit 0
fi
if [[ $PLANNED_HEAD != "$WEBSITE_REVISION" ]]; then
  # The head can stay unchanged while its CI finishes or another job promotes it.
  live=$(image_revisions "$IMAGE:$channel")
  head_base=$(image_revisions "$IMAGE:$channel-base-$head")
  if [[ $live != "$WEBSITE_REVISION $PREVIOUS_CATALOG" || $head_base != missing ]]; then
    echo "::notice::The published $channel image changed or the head base is available. Skipping promotion."
    exit 0
  fi
fi
docker buildx imagetools create --tag "$IMAGE:$revision_tag-$WEBSITE_REVISION" --tag "$IMAGE:$channel" "$ref"
[[ $(digest "$IMAGE:$channel") == "$candidate" ]] || exit 1
echo "Published $tag as $channel ($candidate)" >> "$GITHUB_STEP_SUMMARY"
