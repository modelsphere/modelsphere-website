#!/usr/bin/env bash
# Exercise the real publisher with a local registry double and no network access.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp/infra/catalog"
cp infra/catalog/{images,publish}.sh "$tmp/infra/catalog/"
cd "$tmp"
export RUNNER_TEMP="$tmp" GITHUB_STEP_SUMMARY="$tmp/summary" PATH="$tmp:$PATH"
export IMAGE=docker.io/4pdosc/modelsphere-website WEB_BRANCH=develop GITHUB_REPOSITORY=test/website
export channel=develop prefix=dev revision_tag=sha
export GITHUB_EVENT_NAME=schedule PLANNED_HEAD=1111111111111111111111111111111111111111
export WEBSITE_REVISION=2222222222222222222222222222222222222222
export PREVIOUS_CATALOG=3333333333333333333333333333333333333333
export CATALOG_REVISION=4444444444444444444444444444444444444444
base_id=$(printf 'sha256:%064d' 1)
candidate_id=$(printf 'sha256:%064d' 2)
export base_id candidate_id

echo 'echo "123 ${pages_sha:-$CATALOG_REVISION}"' > infra/catalog/pages.sh
echo 'echo "$1" > probed' > infra/catalog/probe.sh
printf '%s\n' '#!/usr/bin/env bash' 'echo "${head_sha:-$PLANNED_HEAD}"' > gh
cat > docker <<'EOF'
#!/usr/bin/env bash
set -eu
web=$WEBSITE_REVISION
catalog=
case "$2:$3" in
  build:*) echo "$*" > built; exit ;;
  imagetools:create) echo "$*" > promoted; exit ;;
  imagetools:inspect) ;;
  *) exit 1 ;;
esac
case "$4" in
  "$IMAGE:$channel-base-$WEBSITE_REVISION") echo "Digest: $base_id"; exit ;;
  "$IMAGE:$prefix-$WEBSITE_REVISION-$CATALOG_REVISION") echo "Digest: $candidate_id"; exit ;;
  "$IMAGE@$base_id") catalog=${base_catalog:-} ;;
  "$IMAGE@$candidate_id") catalog=$CATALOG_REVISION ;;
  "$IMAGE:$channel")
    if [[ -s promoted ]]; then echo "Digest: $candidate_id"; exit; fi
    web=${live_web:-$WEBSITE_REVISION}
    catalog=${live_catalog:-$PREVIOUS_CATALOG} ;;
  "$IMAGE:$channel-base-$PLANNED_HEAD")
    if [[ -z ${ready:-} ]]; then echo "$4: not found" >&2; exit 1; fi
    web=$PLANNED_HEAD ;;
  *) exit 1 ;;
esac
jq -n --arg web "$web" --arg catalog "$catalog" '
  {config:{Labels:{"org.opencontainers.image.revision":$web,
    "io.modelsphere.catalog.revision":(if $catalog == "" then null else $catalog end)}}} as $image |
  {"linux/amd64":$image, "linux/arm64":$image}'
EOF
chmod +x docker gh

check() {
  echo "Checking $1 ($2)"
  : > built; : > promoted; : > probed
  local status=0
  bash infra/catalog/publish.sh "$tmp" || status=$?
  case "$2" in
    reject) [[ $status != 0 && ! -s built && ! -s promoted ]] || exit 1 ;;
    skip) [[ $status == 0 && ! -s promoted ]] || exit 1 ;;
    publish)
      [[ $status == 0 && $(cat probed) == "$IMAGE@$candidate_id" ]] || exit 1
      grep -Fq "WEBSITE_BASE=$IMAGE@$base_id" built
      grep -Fq "CATALOG_REVISION=$CATALOG_REVISION" built
      grep -Fq -- "--tag $IMAGE:$prefix-$WEBSITE_REVISION-$CATALOG_REVISION " built
      grep -Fqx "buildx imagetools create --tag $IMAGE:$revision_tag-$WEBSITE_REVISION --tag $IMAGE:$channel $IMAGE@$candidate_id" promoted ;;
  esac
}

GITHUB_EVENT_NAME=push PLANNED_HEAD=$WEBSITE_REVISION PREVIOUS_CATALOG='' check push publish
check fallback publish
WEB_BRANCH=main channel=production prefix=prod revision_tag=production-sha check production-fallback publish
head_sha=$WEBSITE_REVISION check changed-head skip
pages_sha=$PREVIOUS_CATALOG check changed-pages skip
live_web=$PLANNED_HEAD check changed-website skip
live_catalog=$CATALOG_REVISION check changed-catalog skip
ready=1 check recovered-head-base skip
base_catalog=$PREVIOUS_CATALOG check bundled-base reject
GITHUB_EVENT_NAME=push check unscheduled-fallback reject
echo 'Catalog publication checks passed.'
