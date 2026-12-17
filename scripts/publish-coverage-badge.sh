#!/usr/bin/env bash
# Publish coverage only for the current main. A superseded run still tests its
# own revision; its badge must not replace the badge for a newer revision.
set -euo pipefail

badge=badges/coverage.json
if git diff --quiet -- "$badge"; then
  exit 0
fi

revision=$(git rev-parse HEAD)
main_revision() {
  local ref
  ref=$(git ls-remote --exit-code origin refs/heads/main)
  printf '%s\n' "${ref%%$'\t'*}"
}

remote=$(main_revision)
if [[ "$remote" != "$revision" ]]; then
  echo "Coverage badge skipped: this run no longer represents main."
  exit 0
fi

git -c user.name="github-actions[bot]" \
  -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
  commit -m "chore: update coverage badge" -- "$badge"

if push_log=$(git push --porcelain origin HEAD:main 2>&1); then
  printf '%s\n' "$push_log"
else
  printf '%s\n' "$push_log" >&2
  # The remote may advance between the check and the ordinary push. Skip
  # only this documented rejection; permissions and transport errors fail.
  if [[ "$push_log" == *'[rejected]'* && ( "$push_log" == *'(fetch first)'* || "$push_log" == *'(non-fast-forward)'* ) ]] ||
    [[ "$push_log" == *'[remote rejected]'* && ( "$push_log" == *'(failed to update ref)'* || "$push_log" == *'(incorrect old value provided)'* ) ]]; then
    remote=$(main_revision)
    if [[ "$remote" != "$revision" ]]; then
      echo "Coverage badge skipped: main advanced before the push."
      exit 0
    fi
  fi
  exit 1
fi
