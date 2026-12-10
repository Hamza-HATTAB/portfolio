param prefix string
param location string
param subnetId string
param registryServer string
param runtimeIdentityId string
param runtimeClientId string
param releaseIdentityId string
param webIdentityId string
param vaultUri string
param evidenceUrl string
param deployReleaseJob bool
param deployWorkloads bool
param releaseImage string
param apiImage string
param workerImage string
param webImage string
param alertActionGroupId string
param providerEnabled bool
param geoReservationMicroEur string
param geoPriceVersion string

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${prefix}-logs'
  location: location
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 30 }
}

resource environment 'Microsoft.App/managedEnvironments@2025-01-01' = {
  name: '${prefix}-environment'
  location: location
  properties: {
    vnetConfiguration: { infrastructureSubnetId: subnetId, internal: false }
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
  }
}

var jwtIssuer = 'urn:portfolio:staging'
var apiName = '${prefix}-api'
var workerName = '${prefix}-worker'
var webName = '${prefix}-web'

var runtimeSecrets = [for name in concat(['runtime-db', 'redis-url', 'jwt-secret'], providerEnabled ? ['gemini-api-key'] : []): {
  name: name
  keyVaultUrl: '${vaultUri}secrets/${name}'
  identity: runtimeIdentityId
}]

var runtimeEnv = concat([
  { name: 'DATABASE_URL', secretRef: 'runtime-db' }
  { name: 'REDIS_URL', secretRef: 'redis-url' }
  { name: 'AUTH_JWT_SECRET', secretRef: 'jwt-secret' }
  { name: 'AUTH_JWT_AUDIENCE', value: 'portfolio-api' }
  { name: 'AUTH_JWT_ISSUER', value: jwtIssuer }
  { name: 'EVIDENCE_BLOB_CONTAINER_URL', value: evidenceUrl }
  { name: 'AZURE_CLIENT_ID', value: runtimeClientId }
  { name: 'RUN_EMBEDDED_WORKER', value: 'false' }
  { name: 'ALLOW_DEMO_AUTH', value: 'false' }
  { name: 'PORTFOLIO_TELEMETRY', value: 'true' }
], providerEnabled ? [
  { name: 'GEMINI_API_KEY', secretRef: 'gemini-api-key' }
  { name: 'GEO_GEMINI_RESERVATION_MICRO_EUR', value: geoReservationMicroEur }
  { name: 'GEO_GEMINI_PRICE_VERSION', value: geoPriceVersion }
] : [])

resource migrate 'Microsoft.App/jobs@2025-01-01' = if (deployReleaseJob) {
  name: '${prefix}-migrate'
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${releaseIdentityId}': {} } }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 600
      replicaRetryLimit: 0
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      registries: [{ server: registryServer, identity: releaseIdentityId }]
      secrets: [for name in ['migration-db', 'runtime-db-password']: {
        name: name
        keyVaultUrl: '${vaultUri}secrets/${name}'
        identity: releaseIdentityId
      }]
    }
    template: {
      containers: [{
        name: 'migrate'
        image: releaseImage
        env: [
          { name: 'DIRECT_URL', secretRef: 'migration-db' }
          { name: 'RUNTIME_DB_PASSWORD', secretRef: 'runtime-db-password' }
          { name: 'AUTH_JWT_ISSUER', value: jwtIssuer }
        ]
        resources: { cpu: json('0.5'), memory: '1Gi' }
      }]
    }
  }
}

resource api 'Microsoft.App/containerApps@2025-01-01' = if (deployWorkloads) {
  name: apiName
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${runtimeIdentityId}': {} } }
  properties: {
    managedEnvironmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: { external: true, targetPort: 3001, transport: 'auto', allowInsecure: false }
      registries: [{ server: registryServer, identity: runtimeIdentityId }]
      secrets: runtimeSecrets
    }
    template: {
      scale: { minReplicas: 2, maxReplicas: 3 }
      containers: [{
        name: 'api'
        image: apiImage
        env: runtimeEnv
        resources: { cpu: json('0.5'), memory: '1Gi' }
        probes: [
          { type: 'Liveness', httpGet: { port: 3001, path: '/health/live' }, initialDelaySeconds: 5, periodSeconds: 10 }
          { type: 'Readiness', httpGet: { port: 3001, path: '/health/ready' }, initialDelaySeconds: 3, periodSeconds: 5 }
        ]
      }]
    }
  }
}

resource worker 'Microsoft.App/containerApps@2025-01-01' = if (deployWorkloads) {
  name: workerName
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${runtimeIdentityId}': {} } }
  properties: {
    managedEnvironmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      registries: [{ server: registryServer, identity: runtimeIdentityId }]
      secrets: runtimeSecrets
    }
    template: {
      terminationGracePeriodSeconds: 120
      scale: { minReplicas: 1, maxReplicas: 1 }
      containers: [{
        name: 'worker'
        image: workerImage
        env: runtimeEnv
        resources: { cpu: json('0.5'), memory: '1Gi' }
      }]
    }
  }
}

resource web 'Microsoft.App/containerApps@2025-01-01' = if (deployWorkloads) {
  name: webName
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${webIdentityId}': {} } }
  properties: {
    managedEnvironmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: { external: true, targetPort: 3000, transport: 'auto', allowInsecure: false }
      registries: [{ server: registryServer, identity: webIdentityId }]
    }
    template: {
      scale: { minReplicas: 1, maxReplicas: 2 }
      containers: [{
        name: 'web'
        image: webImage
        env: [{ name: 'API_URL', value: 'https://${apiName}.${environment.properties.defaultDomain}' }]
        resources: { cpu: json('0.5'), memory: '1Gi' }
        probes: [{ type: 'Readiness', httpGet: { port: 3000, path: '/' }, periodSeconds: 10 }]
      }]
    }
  }
}

resource backlog 'Microsoft.Insights/scheduledQueryRules@2023-12-01' = if (deployWorkloads) {
  name: '${prefix}-worker-backlog'
  location: location
  kind: 'LogAlert'
  properties: {
    description: 'Unsent outbox older than 120 seconds or missing worker heartbeat'
    enabled: true
    evaluationFrequency: 'PT5M'
    windowSize: 'PT5M'
    scopes: [logs.id]
    severity: 2
    skipQueryValidation: true
    criteria: {
      allOf: [{
        query: replace('''
          ContainerAppConsoleLogs_CL
          | where TimeGenerated > ago(5m) and ContainerAppName_s == "WORKER_NAME"
          | extend heartbeat = parse_json(Log_s)
          | where tostring(heartbeat.event) == "worker_heartbeat"
          | summarize heartbeats=count(), oldest=max(tolong(heartbeat.oldestUnsentMs))
          | where heartbeats == 0 or oldest > 120000
          ''', 'WORKER_NAME', workerName)
        operator: 'GreaterThan'
        threshold: 0
        timeAggregation: 'Count'
        failingPeriods: { numberOfEvaluationPeriods: 1, minFailingPeriodsToAlert: 1 }
      }]
    }
    actions: { actionGroups: empty(alertActionGroupId) ? [] : [alertActionGroupId] }
  }
}

output apiUrl string = 'https://${apiName}.${environment.properties.defaultDomain}'
output webUrl string = 'https://${webName}.${environment.properties.defaultDomain}'
