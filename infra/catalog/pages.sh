#!/usr/bin/env bash
# Select a trusted publication, never a PR run or an arbitrary caller-supplied SHA.
set -euo pipefail
repo=modelsphere/model-catalog
endpoint="repos/$repo/actions/workflows/pages.yml/runs?branch=master&status=success&per_page=50"
# Cross-repository Actions metadata is public. Some job tokens cannot read it.
if ! data=$(gh api "$endpoint"); then
  data=$(curl -fsSL --retry 3 "https://api.github.com/$endpoint")
fi
jq -er --arg repo "$repo" '
    first(.workflow_runs[] | select(
      .repository.full_name == $repo and .head_repository.full_name == $repo and
      .path == ".github/workflows/pages.yml" and .head_branch == "master" and
      (.event == "push" or .event == "workflow_dispatch") and
      .conclusion == "success" and (.head_sha | test("^[0-9a-f]{40}$")) and
      (.id | type == "number")
    )) | [.id, .head_sha] | @tsv' <<< "$data"
