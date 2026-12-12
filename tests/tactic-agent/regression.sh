#!/bin/sh
set -eu
repository=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$repository"
: "${PLAYLINES_URL:?Set PLAYLINES_URL to the running final candidate}"
: "${PLAYLINES_QA_OUT:?Set PLAYLINES_QA_OUT to the candidate evidence directory}"
evidence="$PLAYLINES_QA_OUT/regression"
mkdir -p "$evidence/agent-rules" "$evidence/ai" "$evidence/prd"
status_file="$evidence/commands.tsv"
printf 'id\texit\tcommand\tlog\n' > "$status_file"
failed=0
run() {
  id=$1
  shift
  code=0
  "$@" > "$evidence/$id.log" 2>&1 || code=$?
  printf '%s\t%s\t%s\t%s\n' "$id" "$code" "$*" "regression/$id.log" >> "$status_file"
  printf '%s exit %s\n' "$id" "$code"
  if [ "$code" -ne 0 ]; then failed=1; fi
}
run build npm run build
run worker npm run build:worker
run old-unit npm test
run agent npm run test:tactic-agent
run gen env PLAYLINES_SCREENSHOTS="$evidence/ai" npm run test:generate
run prd env PLAYLINES_SCREENSHOTS="$evidence/prd" npm run test:browser
run competition env PLAYLINES_COMPETITION_EVIDENCE="$evidence/competition" npm run test:competition
run court env PLAYLINES_COURT_EVIDENCE="$evidence/court" npm run test:court
run nav env PLAYLINES_QA_OUT="$evidence/navigation" npm run test:navigation
exit "$failed"
