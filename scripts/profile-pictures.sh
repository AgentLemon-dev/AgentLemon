#!/usr/bin/env bash
# Google Cloud Shell, from a reviewed checkout. No changes by default.
set -euo pipefail
case "${1:-}" in
  --apply) apply=true ;;
  ''|--check) apply=false ;;
  *) echo 'Use --check or --apply' >&2; exit 2 ;;
esac
project=$(gcloud config get-value project 2>/dev/null)
[[ -n "$project" && "$project" != "(unset)" ]] || exit 2
bucket="gs://$project.firebasestorage.app"
describe() { gcloud storage buckets describe "$bucket" --raw --format=json; }
info=$(describe) || { echo 'Create the default Firebase Storage bucket in us-central1 first. Leave it empty.'; exit 1; }
jq -e '(.location|ascii_downcase)=="us-central1" and .storageClass=="STANDARD" and
  (.versioning.enabled!=true) and (.retentionPolicy==null) and
  ((.lifecycle.rule // [])|length==0) and (.defaultEventBasedHold!=true)' <<<"$info" >/dev/null ||
  { echo 'Stop. Check location, storage class, versioning, holds, retention and lifecycle.'; exit 1; }
cors='[{"origin":["https://agentlemon.dev","https://agentlemon.web.app"],"method":["GET","HEAD","POST","PUT","OPTIONS"],"responseHeader":["Content-Type","Content-Length","Content-Range","Cache-Control","x-goog-resumable"],"maxAgeSeconds":3600}]'
if "$apply"; then
  [[ "${CONFIRM_PROJECT:-}" == "$project" ]] || { echo 'Set CONFIRM_PROJECT to the selected project first.'; exit 2; }
  # Refuse to replace settings for a bucket that already contains data.
  existing=$(gcloud storage objects list "$bucket" --limit=1 --format="value(name)")
  [[ -z "$existing" ]] || exit 1
  file=$(mktemp)
  trap 'rm -f "$file"' EXIT
  printf '%s' "$cors" >"$file"
  gcloud storage buckets update "$bucket" --clear-soft-delete --public-access-prevention --uniform-bucket-level-access --cors-file="$file"
  info=$(describe)
  jq -e '((.softDeletePolicy.retentionDurationSeconds // 0)|tonumber)==0 and .iamConfiguration.publicAccessPrevention=="enforced"' <<<"$info" >/dev/null
  gcloud services enable vision.googleapis.com --project="$project"
  if [[ -n "${REVIEW_SERVICE_ACCOUNT:-}" ]]; then
    gcloud storage buckets add-iam-policy-binding "$bucket" --member="serviceAccount:$REVIEW_SERVICE_ACCOUNT" --role=roles/storage.objectUser >/dev/null
    gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:$REVIEW_SERVICE_ACCOUNT" --role=roles/serviceusage.serviceUsageConsumer >/dev/null
  fi
  firebase deploy --only storage --project "$project"
fi
jq '{location,storageClass,recoverySeconds:(.softDeletePolicy.retentionDurationSeconds//0),cors,iamConfiguration}' <<<"$info"
gcloud services list --enabled --project="$project" --filter='config.name=vision.googleapis.com' --format='value(config.name)'
echo 'Check cross-service Storage rules access to Firestore in Firebase. No upload or Settings change was made.'
