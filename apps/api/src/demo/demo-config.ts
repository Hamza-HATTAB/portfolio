export function localDemoEnabled() {
  return process.env.NODE_ENV !== 'production'
    && process.env.ALLOW_DEMO_AUTH === 'true'
    && process.env.DEMO_MODE === 'fixture';
}

export function hostedDemoEnabled() {
  return process.env.ALLOW_HOSTED_DEMO === 'true'
    && process.env.ALLOW_DEMO_AUTH === 'true'
    && process.env.DEMO_MODE === 'fixture';
}

export function demoReplayEnabled() {
  return localDemoEnabled() || hostedDemoEnabled();
}

export function hostedDemoSeedEnabled() {
  return process.env.ALLOW_HOSTED_DEMO_SEED === 'true' && demoReplayEnabled();
}
