#!/usr/bin/env bash
set -euo pipefail

: "${GH_TOKEN:?GH_TOKEN is required}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID is required}"
: "${ISSUE_TITLE:?ISSUE_TITLE is required}"

existing=$(gh issue list --repo "$GITHUB_REPOSITORY" --state open --limit 100 \
  --search "\"$ISSUE_TITLE\" in:title" --json title --jq '.[].title')
if grep -Fxq -- "$ISSUE_TITLE" <<< "$existing"; then
  echo "An open issue already reports this failure."
  exit 0
fi

gh issue create --repo "$GITHUB_REPOSITORY" --title "$ISSUE_TITLE" \
  --body "An automated launch check failed. Review the [workflow run](https://github.com/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}) and the recovery instructions in the repository README. This issue is public; do not post private account information."
