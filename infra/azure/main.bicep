targetScope = 'resourceGroup'

@minLength(3)
@maxLength(16)
param prefix string = 'portfolio-stg'
param location string = resourceGroup().location
@secure()
param databaseAdminPassword string
@secure()
param databaseRuntimePassword string
@secure()
param jwtSecret string
@secure()
param geminiApiKey string = ''
param geoReservationMicroEur string = ''
param geoPriceVersion string = ''
param deployReleaseJob bool = false
param deployWorkloads bool = false
param releaseImage string = ''
param apiImage string = ''
param workerImage string = ''
param webImage string = ''
param alertActionGroupId string = ''

var suffix = uniqueString(resourceGroup().id, prefix)
var registryName = 'portfolio${suffix}'
var identities = ['runtime', 'release', 'web']
var postgresName = '${prefix}-${suffix}'
var redisName = '${prefix}-${suffix}'

resource network 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: '${prefix}-network'
  location: location
  properties: {
    addressSpace: { addressPrefixes: ['10.42.0.0/16'] }
    subnets: [
      {
        name: 'apps'
        properties: {
          addressPrefix: '10.42.0.0/24'
          delegations: [{ name: 'container-apps', properties: { serviceName: 'Microsoft.App/environments' } }]
        }
      }
      {
        name: 'postgres'
        properties: {
          addressPrefix: '10.42.1.0/27'
          delegations: [{ name: 'flexible-server', properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' } }]
        }
      }
      {
        name: 'endpoints'
        properties: {
          addressPrefix: '10.42.2.0/27'
          privateEndpointNetworkPolicies: 'Disabled'
        }
      }
    ]
  }
}

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: registryName
  location: location
  sku: { name: 'Basic' }
  properties: {
    adminUserEnabled: false
  }
}

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = [for name in identities: {
  name: '${prefix}-${name}'
  location: location
}]

resource pull 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for (name, index) in identities: {
  name: guid(registry.id, identity[index].id, 'AcrPull')
  scope: registry
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
    principalId: identity[index].properties.principalId
    principalType: 'ServicePrincipal'
  }
}]

module database 'postgres-redis.bicep' = {
  name: '${prefix}-stores'
  params: {
    location: location
    postgresName: postgresName
    redisName: redisName
    databaseAdminPassword: databaseAdminPassword
    networkId: network.id
    postgresSubnetId: '${network.id}/subnets/postgres'
    endpointSubnetId: '${network.id}/subnets/endpoints'
  }
}

module security 'storage-keyvault.bicep' = {
  name: '${prefix}-security'
  params: {
    location: location
    suffix: suffix
    postgresHost: database.outputs.postgresHost
    redisHost: database.outputs.redisHost
    redisDatabaseId: database.outputs.redisDatabaseId
    databaseAdminPassword: databaseAdminPassword
    databaseRuntimePassword: databaseRuntimePassword
    jwtSecret: jwtSecret
    geminiApiKey: geminiApiKey
    runtimePrincipalId: identity[0].properties.principalId
    releasePrincipalId: identity[1].properties.principalId
  }
}

module applications 'container-apps.bicep' = {
  name: '${prefix}-apps'
  params: {
    prefix: prefix
    location: location
    subnetId: '${network.id}/subnets/apps'
    registryServer: registry.properties.loginServer
    runtimeIdentityId: identity[0].id
    runtimeClientId: identity[0].properties.clientId
    releaseIdentityId: identity[1].id
    webIdentityId: identity[2].id
    vaultUri: security.outputs.vaultUri
    evidenceUrl: security.outputs.evidenceUrl
    deployReleaseJob: deployReleaseJob
    deployWorkloads: deployWorkloads
    releaseImage: releaseImage
    apiImage: apiImage
    workerImage: workerImage
    webImage: webImage
    alertActionGroupId: alertActionGroupId
    providerEnabled: !empty(geminiApiKey)
    geoReservationMicroEur: geoReservationMicroEur
    geoPriceVersion: geoPriceVersion
  }
  dependsOn: [pull]
}

output acrName string = registryName
output registryServer string = registry.properties.loginServer
output apiUrl string = applications.outputs.apiUrl
output webUrl string = applications.outputs.webUrl
output releaseJobName string = '${prefix}-migrate'
