#!/usr/bin/env sh
set -eu

mode="${1:-}"
report_arg="${2:-}"
repo_root="$(git rev-parse --show-toplevel)"
target="http://web:8080"
spec_url_path="/api/docs/openapi.json"
# Must match the zap ipv4_address in docker-compose.dast.yml.
scanner_ip="172.31.250.10"

# Git Bash rewrites container paths such as /zap/wrk into Windows paths before calling docker.exe.
export MSYS_NO_PATHCONV=1

dast_compose() {
  docker compose -p scheduling-system-dast \
    -f "$repo_root/docker-compose.yml" -f "$repo_root/docker-compose.dast.yml" "$@"
}

run_scan() {
  report_name="zap-$mode.json"
  log_path="$report_arg/nginx-$mode.log"
  spec_path="$report_arg/openapi-served.json"
  rm -f "$report_arg/$report_name" "$log_path" "$spec_path"
  scan_status=0
  dast_compose run --rm zap "$@" -J "$report_name" -I || scan_status=$?
  dast_compose logs --no-color --no-log-prefix web >"$log_path"
  # 1 and 2 only mean ZAP found alerts; the risk gate below decides. 3 means the scan broke.
  if [ "$scan_status" -ge 3 ]; then
    echo "check-dast: the ZAP scan did not finish (exit $scan_status)." >&2
    exit 1
  fi
  if [ "$mode" = "active" ]; then
    dast_compose exec -T web wget -qO- "http://127.0.0.1:8080$spec_url_path" >"$spec_path"
    set -- "$spec_path"
  else
    set --
  fi
  npx --no -- tsx "$repo_root/scripts/check-dast-health.ts" "$log_path" "$scanner_ip" "$@"
  npx --no -- tsx "$repo_root/scripts/check-dast-report.ts" \
    "$report_arg/$report_name" "$repo_root/scripts/dast/accepted-alerts.json" "$target"
}

case "$mode" in
  baseline | active) ;;
  *) mode="" ;;
esac
if [ -z "$mode" ] || [ -z "$report_arg" ]; then
  echo "usage: check-dast.sh baseline|active <report-dir>" >&2
  exit 2
fi

mkdir -p "$report_arg"
DAST_REPORT_DIR="$(cd "$report_arg" && pwd)"
export DAST_REPORT_DIR
# ZAP runs as its own user inside the container and must be able to write the report.
chmod a+rwx "$DAST_REPORT_DIR"

trap 'dast_compose --profile scan down -v' EXIT
dast_compose up -d --build --wait

if [ "$mode" = "baseline" ]; then
  run_scan zap-baseline.py -t "$target" -j
else
  run_scan zap-api-scan.py -t "$target$spec_url_path" -f openapi
fi
