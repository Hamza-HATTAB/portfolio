export function localDemoEnabled() {
  return process.env.NODE_ENV !== 'production'
    && process.env.ALLOW_DEMO_AUTH === 'true'
    && process.env.DEMO_MODE === 'fixture';
}
