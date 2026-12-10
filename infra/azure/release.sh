#!/usr/bin/env bash
set -euo pipefail

: "${AZURE_RESOURCE_GROUP:?Set the staging resource group}"
: "${AZURE_LOCATION:?Set the staging Azure region}"
: "${DATABASE_ADMIN_PASSWORD:?Set the migration database password}"
: "${DATABASE_RUNTIME_PASSWORD:?Set the runtime database password}"
: "${STAGING_JWT_SECRET:?Set the staging token-signing secret}"
[[ "$DATABASE_ADMIN_PASSWORD" != "$DATABASE_RUNTIME_PASSWORD" ]]
[[ "${#STAGING_JWT_SECRET}" -ge 32 ]]

params="$(mktemp)"
trap 'rm -f "$params"' EXIT
node --input-type=module - "$params" <<'JS'
import { writeFileSync } from 'node:fs';
const values = {
  location: process.env.AZURE_LOCATION,
  databaseAdminPassword: process.env.DATABASE_ADMIN_PASSWORD,
  databaseRuntimePassword: process.env.DATABASE_RUNTIME_PASSWORD,
  jwtSecret: process.env.STAGING_JWT_SECRET,
  geminiApiKey: process.env.STAGING_GEMINI_API_KEY || '',
  geoReservationMicroEur: process.env.STAGING_GEO_RESERVATION_MICRO_EUR || '',
  geoPriceVersion: process.env.STAGING_GEO_PRICE_VERSION || '',
  alertActionGroupId: process.env.ALERT_ACTION_GROUP_ID || '',
};
writeFileSync(process.argv[2], JSON.stringify({
  $schema: 'https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#',
  contentVersion: '1.0.0.0',
  parameters: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }])),
}), { mode: 0o600 });
JS
unset DATABASE_ADMIN_PASSWORD DATABASE_RUNTIME_PASSWORD STAGING_JWT_SECRET STAGING_GEMINI_API_KEY

deploy() {
  az deployment group create --resource-group "$AZURE_RESOURCE_GROUP" \
    --name "portfolio-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}-$1" \
    --template-file infra/azure/main.bicep --parameters "@$params" "${@:2}" \
    --query properties.outputs --output json --only-show-errors
}

az extension add --name containerapp --upgrade --only-show-errors
foundation="$(deploy foundation)"
registry="$(jq -r '.acrName.value' <<< "$foundation")"
server="$(jq -r '.registryServer.value' <<< "$foundation")"
migration_job="$(jq -r '.releaseJobName.value' <<< "$foundation")"

if [[ "$RELEASE_MODE" == 'deploy' ]]; then
  az acr login --name "$registry" --only-show-errors
  for target in api worker migration; do
    image="$server/portfolio-$target:$RELEASE_SHA"
    docker build -f apps/api/Dockerfile --target "$target" -t "$image" .
    docker push "$image"
  done
  docker build -f apps/web/Dockerfile -t "$server/portfolio-web:$RELEASE_SHA" .
  docker push "$server/portfolio-web:$RELEASE_SHA"
fi

image_ref() {
  local repository="portfolio-$1" digest
  digest="$(az acr repository show --name "$registry" --image "$repository:$RELEASE_SHA" --query digest -o tsv)"
  [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]] || return 1
  printf '%s/%s@%s\n' "$server" "$repository" "$digest"
}

api_image="$(image_ref api)"
worker_image="$(image_ref worker)"
web_image="$(image_ref web)"
if [[ "$RELEASE_MODE" == 'deploy' ]]; then
  migration_image="$(image_ref migration)"
  deploy migration deployReleaseJob=true releaseImage="$migration_image" >/dev/null
  execution="$(az containerapp job start --name "$migration_job" --resource-group "$AZURE_RESOURCE_GROUP" --query name -o tsv)"
  for attempt in {1..60}; do
    status="$(az containerapp job execution show --name "$migration_job" --job-execution-name "$execution" \
      --resource-group "$AZURE_RESOURCE_GROUP" --query properties.status -o tsv)"
    case "$status" in
      Succeeded) break ;;
      Failed|Stopped|Degraded) echo "Migration ended with $status"; exit 1 ;;
    esac
    if [[ "$attempt" == 60 ]]; then echo "Migration did not finish"; exit 1; fi
    sleep 10
  done
fi

outputs="$(deploy workloads deployWorkloads=true apiImage="$api_image" workerImage="$worker_image" webImage="$web_image")"
{
  echo "STAGING_API_URL=$(jq -r '.apiUrl.value' <<< "$outputs")"
  echo "STAGING_WEB_URL=$(jq -r '.webUrl.value' <<< "$outputs")"
} >> "$GITHUB_ENV"
