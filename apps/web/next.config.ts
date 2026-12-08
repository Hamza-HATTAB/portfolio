import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Keep build-time checking on the TypeScript compiler API.
  experimental: { useTypeScriptCli: false, workerThreads: true },
};

export default nextConfig;
