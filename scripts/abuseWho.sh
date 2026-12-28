#!/usr/bin/env bash
# Find the account behind a read spike (docs/ACCOUNT_FREEZE.md, "Find the
# account"). Run it in Google Cloud Shell, never in GitHub Actions: the output
# holds account ids and IP addresses and this repository is public.
#
#   bash scripts/abuseWho.sh [hours]        (default 2)
#   bash scripts/abuseWho.sh --file x.json  (read saved log entries, for tests)
#
# Needs Firestore "Data Read" audit logs switched on first (see the doc). It
# counts requests, not documents, per caller and per address, top 10 of each.
set -euo pipefail
project=${PROJECT:-agentforge-b10db}
if [ "${1:-}" = "--file" ]; then
  entries=$(cat "$2")
else
  hours=${1:-2}
  entries=$(gcloud logging read \
    "logName:\"cloudaudit.googleapis.com%2Fdata_access\" AND protoPayload.serviceName=\"firestore.googleapis.com\" AND protoPayload.methodName=(\"google.firestore.v1.Firestore.RunQuery\" OR \"google.firestore.v1.Firestore.Listen\" OR \"google.firestore.v1.Firestore.BatchGetDocuments\" OR \"google.firestore.v1.Firestore.Get\" OR \"google.firestore.v1.Firestore.GetDocument\")" \
    --project="$project" --freshness="${hours}h" --limit=50000 --format=json)
fi
total=$(jq 'length' <<<"$entries")
echo "Requests in the log: $total"
if [ "$total" = "0" ]; then
  echo "Nothing found. Are Data Read audit logs switched on? They only record from the moment they are on."
  exit 0
fi
echo
echo "By caller (account, as Google records it):"
jq -r '.[] | .protoPayload.authenticationInfo
  | (.principalEmail // .principalSubject // (.thirdPartyPrincipal | select(. != null) | tostring) // "unknown")' <<<"$entries" \
  | sort | uniq -c | sort -rn | head -10
echo
echo "By address:"
jq -r '.[] | .protoPayload.requestMetadata.callerIp // "unknown"' <<<"$entries" \
  | sort | uniq -c | sort -rn | head -10
echo
echo "If a caller shows as unknown or as your own service account, Google is not recording the signed-in person for these reads. The address list is then the lead to follow."
