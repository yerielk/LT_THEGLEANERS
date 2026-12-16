#!/usr/bin/env bash
# Runs deploy/<script> on the production instance over SSM Run Command (CI calls this; no SSH).
# Usage: deploy/ssm-run.sh <script.sh> <timeout-seconds>
# Env: DEPLOY_INSTANCE_ID (required), SSM_LOG_GROUP (default /lecta/ssm), SSM_POLL_SECONDS (default 10),
#      IMAGE_TAG (optional, passed to the remote script; remote-deploy.sh needs it)
# Exit: 0 remote success, 1 remote failure, 2 bad arguments.
set -euo pipefail

script="${1:-}"
timeout="${2:-}"
log_group="${SSM_LOG_GROUP:-/lecta/ssm}"
poll="${SSM_POLL_SECONDS:-10}"

if [[ ! "$script" =~ ^[a-z0-9-]+\.sh$ ]]; then echo "ssm-run: bad script name '$script'" >&2; exit 2; fi
if [[ ! "$timeout" =~ ^[0-9]+$ ]]; then echo "ssm-run: bad timeout '$timeout'" >&2; exit 2; fi
if [ -z "${DEPLOY_INSTANCE_ID:-}" ]; then echo "ssm-run: DEPLOY_INSTANCE_ID is not set" >&2; exit 2; fi
tag="${IMAGE_TAG:-}"
if [ -n "$tag" ] && [[ ! "$tag" =~ ^[A-Za-z0-9._-]{1,128}$ ]]; then echo "ssm-run: bad IMAGE_TAG '$tag'" >&2; exit 2; fi
env_prefix=""
if [ -n "$tag" ]; then env_prefix="IMAGE_TAG=$tag "; fi

remote="sudo -iu ubuntu bash -lc 'set -euo pipefail; cd ~/LT_THEGLEANERS; git fetch -q origin; git checkout -q main; git pull -q --ff-only; ${env_prefix}bash deploy/$script'"
params="{\"commands\":[\"$remote\"],\"executionTimeout\":[\"$timeout\"]}"

cmd_id=$(aws ssm send-command \
  --instance-ids "$DEPLOY_INSTANCE_ID" \
  --document-name AWS-RunShellScript \
  --parameters "$params" \
  --cloud-watch-output-config "CloudWatchOutputEnabled=true,CloudWatchLogGroupName=$log_group" \
  --query Command.CommandId --output text)
echo "ssm-run: command $cmd_id started on $DEPLOY_INSTANCE_ID ($script)"

tail_logs() {
  local stream
  for stream in stdout stderr; do
    echo "--- $stream (last 50 lines) ---"
    aws logs get-log-events --log-group-name "$log_group" \
      --log-stream-name "$cmd_id/$DEPLOY_INSTANCE_ID/aws-runShellScript/$stream" \
      --limit 50 --query 'events[].message' --output text 2>&1 || true
  done
}

deadline=$((SECONDS + timeout + 300))
errors=0
while true; do
  if status=$(aws ssm get-command-invocation --command-id "$cmd_id" --instance-id "$DEPLOY_INSTANCE_ID" \
      --query Status --output text 2>"${TMPDIR:-/tmp}/ssm-run.$$.err"); then
    errors=0
    case "$status" in
      Pending|InProgress|Delayed) ;;
      Success) echo "ssm-run: Success"; rm -f "${TMPDIR:-/tmp}/ssm-run.$$.err"; exit 0 ;;
      *) echo "ssm-run: $status" >&2; tail_logs; rm -f "${TMPDIR:-/tmp}/ssm-run.$$.err"; exit 1 ;;
    esac
  elif grep -q InvocationDoesNotExist "${TMPDIR:-/tmp}/ssm-run.$$.err"; then
    : # the invocation is not visible right after send-command; ask again
  else
    errors=$((errors + 1))
    cat "${TMPDIR:-/tmp}/ssm-run.$$.err" >&2
    if [ "$errors" -ge 5 ]; then echo "ssm-run: giving up after repeated errors" >&2; rm -f "${TMPDIR:-/tmp}/ssm-run.$$.err"; exit 1; fi
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "ssm-run: gave up waiting after $((timeout + 300))s" >&2; tail_logs; rm -f "${TMPDIR:-/tmp}/ssm-run.$$.err"; exit 1
  fi
  sleep "$poll"
done
