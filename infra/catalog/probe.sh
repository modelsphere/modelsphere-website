#!/usr/bin/env bash
# Probe the candidate by digest, with the same port and TLS mode as its release.
set -euo pipefail
ref=$1
tmp=$(mktemp -d)
cid=
cleanup() {
  if [[ -n $cid ]]; then docker stop "$cid" >/dev/null || true; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
export NO_PROXY='*' no_proxy='*'
resolve=(--noproxy "*")
case "$WEB_BRANCH" in
  main)
    # Short-lived test certificate. No production key is available to Actions.
    openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=modelsphere.tech \
      -addext 'subjectAltName=DNS:modelsphere.tech' \
      -keyout "$tmp/privkey.pem" -out "$tmp/fullchain.pem" 2>"$tmp/openssl.log" ||
      { cat "$tmp/openssl.log" >&2; exit 1; }
    mkdir "$tmp/tls"
    mv "$tmp/"*.pem "$tmp/tls/"
    chmod 755 "$tmp/tls"
    chmod 644 "$tmp/tls/"*.pem
    cid=$(docker run --rm -d -p 127.0.0.1::8443 -v "$tmp/tls:/etc/modelsphere/tls:ro" "$ref")
    port=$(docker port "$cid" 8443/tcp | cut -d: -f2)
    export CURL_CA_BUNDLE="$tmp/tls/fullchain.pem"
    export CATALOG_RESOLVE="modelsphere.tech:$port:127.0.0.1"
    resolve=(--resolve "$CATALOG_RESOLVE")
    origin="https://modelsphere.tech:$port"
    ;;
  develop)
    cid=$(docker run --rm -d -p 127.0.0.1::8080 "$ref")
    port=$(docker port "$cid" 8080/tcp | cut -d: -f2)
    origin="http://127.0.0.1:$port"
    ;;
  *) exit 1 ;;
esac
CATALOG_PROBE_BASE="$origin/model-catalog/" bash infra/deploy/check-catalog.sh
curl -fsS "${resolve[@]}" "$origin/version.json" |
  jq -e --arg sha "$WEBSITE_REVISION" '.commit == $sha and .target == "release" and .baseUrl == "/"'
