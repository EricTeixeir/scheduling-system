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

save_served_spec() {
  dast_compose exec -T web wget -qO- "http://127.0.0.1:8080$spec_url_path" >"$served_spec"
}

# The migrate service already holds the SEED_* accounts the stack was seeded with.
login_seed_account() {
  dast_compose run --rm --no-deps -T migrate node --input-type=module - "$1" \
    <"$repo_root/scripts/dast/login-seed-account.mjs"
}

read_scan_data() {
  dast_compose run --rm --no-deps -T -e DAST_SESSION_COOKIE migrate node --input-type=module - "$1" \
    <"$repo_root/scripts/dast/scan-data.mjs"
}

prepare_scan_spec() {
  npx --no -- tsx "$repo_root/scripts/prepare-dast-spec.ts" \
    "$served_spec" "$report_arg/$scan_spec_name" "$@"
}

# A fixed Idempotency-Key makes the API answer 422 IDEMPOTENCY_KEY_REUSED to every booking attack
# after the first; a fresh UUID lets each one reach the insert. The replacer API cannot enable
# token processing (extraprocessing), so the rule goes in as startup config.
fresh_key_rule="replacer.full_list(0)"
fresh_idempotency_key="-config '$fresh_key_rule.description=Fresh Idempotency-Key'
  -config $fresh_key_rule.enabled=true -config $fresh_key_rule.matchtype=REQ_HEADER_STR
  -config $fresh_key_rule.regex=true -config '$fresh_key_rule.matchstr=Idempotency-Key: [^\r\n]*'
  -config '$fresh_key_rule.replacement=Idempotency-Key: {{UUID}}'
  -config $fresh_key_rule.extraprocessing=true -config $fresh_key_rule.method=POST
  -config '$fresh_key_rule.url=$target/api/(admin/)?appointments'"

run_scan() {
  scan_status=0
  dast_compose run --rm zap "$@" -J "$report_name" -x "$xml_report_name" -I || scan_status=$?
  dast_compose logs --no-color --no-log-prefix web >"$log_path"
  # 1 and 2 only mean ZAP found alerts; the risk gate below decides. 3 means the scan broke.
  if [ "$scan_status" -ge 3 ]; then
    echo "check-dast: the ZAP scan did not finish (exit $scan_status)." >&2
    exit 1
  fi
}

check_scan() {
  npx --no -- tsx "$repo_root/scripts/check-dast-health.ts" "$log_path" "$scanner_ip" "$@"
  npx --no -- tsx "$repo_root/scripts/check-dast-report.ts" \
    "$report_arg/$report_name" "$repo_root/scripts/dast/accepted-alerts.json" "$target"
}

case "$mode" in
  baseline | active) ;;
  active-client) role="CLIENT" scan_role="client" ;;
  active-admin) role="ADMIN" scan_role="admin" ;;
  *) mode="" ;;
esac
if [ -z "$mode" ] || [ -z "$report_arg" ]; then
  echo "usage: check-dast.sh baseline|active|active-client|active-admin <report-dir>" >&2
  exit 2
fi

mkdir -p "$report_arg"
DAST_REPORT_DIR="$(cd "$report_arg" && pwd)"
export DAST_REPORT_DIR
# ZAP runs as its own user inside the container and must be able to write the report.
chmod a+rwx "$DAST_REPORT_DIR"

report_name="zap-$mode.json"
xml_report_name="zap-$mode.xml"
log_path="$report_arg/nginx-$mode.log"
served_spec="$report_arg/openapi-served.json"
scan_spec_name="openapi-$mode.json"
scan_data="$report_arg/scan-data-$mode.json"
rm -f "$report_arg/$report_name" "$report_arg/$xml_report_name" "$log_path" "$served_spec" \
  "$report_arg/$scan_spec_name" "$scan_data"

trap 'dast_compose --profile scan down -v' EXIT
dast_compose up -d --build --wait

case "$mode" in
  baseline)
    run_scan zap-baseline.py -t "$target" -j
    check_scan
    ;;
  active)
    save_served_spec
    prepare_scan_spec anonymous
    run_scan zap-api-scan.py -t "$scan_spec_name" -f openapi -O "$target"
    check_scan "$report_arg/$scan_spec_name"
    ;;
  *)
    save_served_spec
    DAST_SESSION_COOKIE="$(login_seed_account "$role")"
    export DAST_SESSION_COOKIE
    read_scan_data "$role" >"$scan_data"
    prepare_scan_spec "$scan_role" "$scan_data"
    run_scan zap-api-scan.py -t "$scan_spec_name" -f openapi -O "$target" \
      -z "$fresh_idempotency_key"
    check_scan "$report_arg/$scan_spec_name" session
    ;;
esac
