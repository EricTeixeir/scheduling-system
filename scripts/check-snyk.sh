#!/usr/bin/env sh
set -eu

image="snyk/snyk:node-22@sha256:f63a77470753bb44e775e548016907f072fb0f1ca63eba877d0aa79429368a49"
mode="${1:-}"
repo_root="$(git rev-parse --show-toplevel)"

# Git Bash rewrites container paths such as /app into Windows paths before calling docker.exe.
export MSYS_NO_PATHCONV=1

require_token() {
  if [ -z "${SNYK_TOKEN:-}" ]; then
    echo "check-snyk: SNYK_TOKEN is not set; Snyk only runs in CI, where the secret is provided." >&2
    exit 1
  fi
}

absolute_dir() {
  mkdir -p "$1"
  (cd "$1" && pwd)
}

# The token goes by name only, so its value never shows up in the process list.
run_snyk() {
  docker run --rm -e SNYK_TOKEN -v "$repo_root:/app:ro" "$@"
}

case "$mode" in
  deps)
    report_arg="${2:?usage: check-snyk.sh deps <report-dir>}"
    require_token
    report_dir="$(absolute_dir "$report_arg")"
    run_snyk -v "$report_dir:/out" "$image" snyk test --all-projects --dev --policy-path=/app/.snyk \
      --severity-threshold=medium --json-file-output=/out/snyk-deps.json
    ;;
  code)
    report_arg="${2:?usage: check-snyk.sh code <report-dir>}"
    require_token
    report_dir="$(absolute_dir "$report_arg")"
    run_snyk -v "$report_dir:/out" "$image" snyk code test \
      --severity-threshold=medium --json-file-output=/out/snyk-code.json
    ;;
  monitor)
    require_token
    run_snyk "$image" snyk monitor --all-projects --dev --policy-path=/app/.snyk
    ;;
  *)
    echo "usage: check-snyk.sh deps <report-dir> | code <report-dir> | monitor" >&2
    exit 2
    ;;
esac
