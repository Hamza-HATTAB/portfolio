# Staging and release verification

Staging runs Next, Nest and an always-on BullMQ worker in Azure Container Apps. PostgreSQL Flexible Server and Azure Managed Redis are reachable through the staging virtual network. The API and worker share a private Blob container and use managed identity for evidence. Their identity reads runtime secrets from Key Vault. The release job has its own identity and direct database credential. The web identity has image pull access only.

## GitHub setup

Create a staging resource group in a region offering all selected SKUs. Register the Microsoft.App, Microsoft.DBforPostgreSQL, Microsoft.Cache, Microsoft.Storage, Microsoft.Network, Microsoft.KeyVault, Microsoft.OperationalInsights, Microsoft.Insights, Microsoft.ContainerRegistry and Microsoft.ManagedIdentity resource providers. Configure the Azure federated credential for the GitHub `staging` environment. The deployment identity needs resource deployment, role assignment, Redis key listing and registry push permissions for the staging group.

Set environment variables `AZURE_RESOURCE_GROUP`, `AZURE_LOCATION`, `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID` in the GitHub environment. Set `STAGING_DATABASE_ADMIN_PASSWORD`, `STAGING_DATABASE_RUNTIME_PASSWORD` and `STAGING_JWT_SECRET` as distinct secrets. Set `ALERT_ACTION_GROUP_ID` to route worker alerts to the staging operator. Live extraction additionally uses `STAGING_GEMINI_API_KEY`, `STAGING_GEO_RESERVATION_MICRO_EUR` and `STAGING_GEO_PRICE_VERSION`. The smoke journey uses dated replay.

The deployment builds tagged images from verified main, resolves their digests, runs one migration execution and then deploys the runtime images. PostgreSQL application connections use port 6432 with a five-connection pool per process. At the steady-state scaling maximum there are at most 20 application-side connections, with temporary overlap during rollout. Use the workflow's manual input to redeploy a previous schema-compatible SHA from ACR. Verify compatibility before rollback and retain the schema produced by the migration. Restoring a database is a separate operation.

## Local acceptance

```sh
pnpm install --frozen-lockfile
pnpm build:contracts
pnpm db:generate
docker compose -p portfolio-test -f compose.test.yml up -d --wait
pnpm test:e2e
pnpm bench:prepare
mkdir -p bench/results
k6 run --summary-export bench/results/k6-summary.json bench/portfolio.ts
pnpm bench:verify
```

Use a current k6 with auto-resolution for `k6/x/sse` or a build that includes the extension. For a short rehearsal use `BENCH_WARMUP_SECONDS=5 BENCH_LOAD_SECONDS=25`. The full run uses five minutes of warm-up, ten minutes of 25 mixed requests per second and 100 concurrent SSE sessions during measurement. Run the verifier after k6, including after a threshold failure. Keep the k6 dropped-iteration count and latency summary with `bench/.run/baseline.json` and the verifier's Redis command delta, memory and queue lag output. The local processes bind to loopback and drain when benchmark credentials expire after one hour. The Compose PostgreSQL and Redis stores are disposable. Stop them with `docker compose -p portfolio-test -f compose.test.yml down` after saving evidence.

## Staging evidence

Record the public smoke run, deployed digests and first-event time. For timeout and buffering evidence, leave an authenticated SSE stream open on a queued fixture for longer than a heartbeat, record frame arrival times, disconnect, and resume through Web with its last event ID. In an otherwise idle staging environment, capture Redis total commands and used memory at the start and end of 24 hours. Use the delta for the observed idle cost estimate.

Rehearse recovery by restoring PostgreSQL to a new server from a recorded point in time. Check workspace membership, representative operation and outbox counts, and evidence metadata against the original blob inventory using an isolated validation workload. Retain the restore timestamps and measured restore duration. Blob versioning, soft delete and cool tiering apply to staging evidence.

Set the preview EAS environment's plain-text `EXPO_PUBLIC_API_URL` to the HTTPS API origin returned by staging. Build both existing preview profiles, install the two signed APKs on a physical Android device and record camera denial, orientation mapping, offline capture, process death, expired-token recovery, reconnection and repeat submission.
