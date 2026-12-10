param location string
param suffix string
param postgresHost string
param redisHost string
param redisDatabaseId string
param runtimePrincipalId string
param releasePrincipalId string
@secure()
param databaseAdminPassword string
@secure()
param databaseRuntimePassword string
@secure()
param jwtSecret string
@secure()
param geminiApiKey string = ''

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'pf-${suffix}-vault'
  location: location
  properties: {
    tenantId: tenant().tenantId
    sku: { name: 'standard', family: 'A' }
    enableRbacAuthorization: true
    enablePurgeProtection: true
    softDeleteRetentionInDays: 30
  }
}

var secretDefinitions = [
  { name: 'runtime-db', value: 'postgresql://portfolio_app:${uriComponent(databaseRuntimePassword)}@${postgresHost}:6432/portfolio?sslmode=verify-full' }
  { name: 'migration-db', value: 'postgresql://portfolio_migrate:${uriComponent(databaseAdminPassword)}@${postgresHost}:5432/portfolio?sslmode=verify-full' }
  { name: 'runtime-db-password', value: databaseRuntimePassword }
  { name: 'jwt-secret', value: jwtSecret }
  { name: 'gemini-api-key', value: empty(geminiApiKey) ? 'disabled' : geminiApiKey }
]

resource secrets 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = [for secret in secretDefinitions: {
  parent: vault
  name: secret.name
  properties: { value: secret.value }
}]

resource redisSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: vault
  name: 'redis-url'
  properties: {
    value: 'rediss://:${uriComponent(listKeys(redisDatabaseId, '2026-09-01').primaryKey)}@${redisHost}:10000'
  }
}

var readers = [runtimePrincipalId, releasePrincipalId, releasePrincipalId, runtimePrincipalId, runtimePrincipalId]
var secretsUserRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
resource grants 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for (secret, index) in secretDefinitions: {
  name: guid(vault.id, secret.name, readers[index], 'secret-reader')
  scope: secrets[index]
  properties: {
    roleDefinitionId: secretsUserRoleId
    principalId: readers[index]
    principalType: 'ServicePrincipal'
  }
}]

resource redisGrant 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(redisSecret.id, runtimePrincipalId, 'secret-reader')
  scope: redisSecret
  properties: {
    roleDefinitionId: secretsUserRoleId
    principalId: runtimePrincipalId
    principalType: 'ServicePrincipal'
  }
}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'pfevidence${suffix}'
  location: location
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource blob 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    isVersioningEnabled: true
    deleteRetentionPolicy: { enabled: true, days: 14 }
    containerDeleteRetentionPolicy: { enabled: true, days: 14 }
  }
}

resource evidence 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  name: 'evidence'
  parent: blob
  properties: { publicAccess: 'None' }
}

resource evidenceAccess 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: evidence
  name: guid(evidence.id, runtimePrincipalId, 'blob-writer')
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
    principalId: runtimePrincipalId
    principalType: 'ServicePrincipal'
  }
}

resource lifecycle 'Microsoft.Storage/storageAccounts/managementPolicies@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    policy: {
      rules: [{
        name: 'evidence-retention'
        enabled: true
        type: 'Lifecycle'
        definition: {
          filters: { blobTypes: ['blockBlob'], prefixMatch: ['evidence/'] }
          actions: {
            baseBlob: { tierToCool: { daysAfterModificationGreaterThan: 30 } }
            version: { delete: { daysAfterCreationGreaterThan: 90 } }
          }
        }
      }]
    }
  }
}

output vaultUri string = vault.properties.vaultUri
output evidenceUrl string = '${storage.properties.primaryEndpoints.blob}${evidence.name}'
