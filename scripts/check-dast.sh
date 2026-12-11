#!/usr/bin/env sh
set -eu

mode="${1:-}"
repo_root="$(git rev-parse --show-toplevel)"
target="http://web:8080"

# Git Bash rewrites container paths such as /zap/wrk into Windows paths before calling docker.exe.
export MSYS_NO_PATHCONV=1

dast_compose() {
  docker compose -p scheduling-system-dast \
    -f "$repo_root/docker-compose.yml" -f "$repo_root/docker-compose.dast.yml" "$@"
}

case "$mode" in
  baseline)
    report_arg="${2:?usage: check-dast.sh baseline <report-dir>}"
    mkdir -p "$report_arg"
    DAST_REPORT_DIR="$(cd "$report_arg" && pwd)"
    export DAST_REPORT_DIR
    # ZAP runs as its own user inside the container and must be able to write the report.
    chmod a+rwx "$DAST_REPORT_DIR"

    trap 'dast_compose --profile scan down -v' EXIT
    dast_compose up -d --build --wait

    scan_status=0
    dast_compose run --rm zap zap-baseline.py -t "$target" -J zap-baseline.json -I -j || scan_status=$?
    # 1 and 2 only mean ZAP found alerts; the risk gate below decides. 3 means the scan broke.
    if [ "$scan_status" -ge 3 ]; then
      echo "check-dast: the ZAP baseline did not finish (exit $scan_status)." >&2
      exit 1
    fi

    npx --no -- tsx "$repo_root/scripts/check-dast-report.ts" \
      "$report_arg/zap-baseline.json" "$repo_root/scripts/dast/accepted-alerts.json" "$target"
    ;;
  *)
    echo "usage: check-dast.sh baseline <report-dir>" >&2
    exit 2
    ;;
esac
