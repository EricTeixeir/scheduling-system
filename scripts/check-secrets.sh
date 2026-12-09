#!/usr/bin/env sh
set -eu

image="ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f"
mode="${1:-}"
repo_root="$(git rev-parse --show-toplevel)"

# Git Bash rewrites container paths such as /repo into Windows paths before calling docker.exe.
export MSYS_NO_PATHCONV=1

# The mounted repo belongs to another uid; git then refuses it and Gitleaks reports "no leaks".
run_gitleaks() {
  docker run --rm \
    -e GIT_CONFIG_COUNT=1 -e GIT_CONFIG_KEY_0=safe.directory -e GIT_CONFIG_VALUE_0=/repo \
    -v "$repo_root:/repo:ro" \
    "$@"
}

case "$mode" in
  staged)
    if ! docker info > /dev/null 2>&1; then
      echo "check-secrets: Docker is not running; start Docker Desktop so Gitleaks can check this commit." >&2
      exit 1
    fi
    run_gitleaks "$image" git /repo --staged --redact --verbose
    ;;
  history)
    report_dir="${2:?usage: check-secrets.sh history <report-dir>}"
    mkdir -p "$report_dir"
    report_dir="$(cd "$report_dir" && pwd)"
    run_gitleaks -v "$report_dir:/out" "$image" git /repo --redact --verbose \
      --report-format json --report-path /out/gitleaks-report.json
    ;;
  *)
    echo "usage: check-secrets.sh staged | history <report-dir>" >&2
    exit 2
    ;;
esac
