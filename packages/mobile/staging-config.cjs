module.exports = ({ config }) => {
  const { PORTFOLIO_REQUIRE_HTTPS_API, EAS_BUILD_PROFILE, EXPO_PUBLIC_API_URL = '' } = process.env;
  if (PORTFOLIO_REQUIRE_HTTPS_API !== '1' && EAS_BUILD_PROFILE !== 'preview') return config;

  const origin = URL.parse(EXPO_PUBLIC_API_URL);
  if (origin?.protocol !== 'https:' || !/^https:\/\/[^/\\@?#\s]+\/?$/i.test(EXPO_PUBLIC_API_URL)) {
    throw new Error('Preview builds require EXPO_PUBLIC_API_URL to be the deployed HTTPS API origin without credentials, path, query, or fragment');
  }
  const host = origin.hostname.replace(/\.$/, '');
  const loopback = host === '[::1]' || /^127\.(?:\d+\.){2}\d+$/.test(host);
  if (loopback || host === 'localhost' || host.endsWith('.localhost') || host === '10.0.2.2') {
    throw new Error('Preview builds require EXPO_PUBLIC_API_URL to point to the deployed API, not a development host');
  }
  return config;
};
