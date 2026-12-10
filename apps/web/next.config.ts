import { resolve } from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: resolve(__dirname, "../.."),
  cacheComponents: true,
  partialPrefetching: true,
  // Keep build-time checking on the TypeScript compiler API.
  experimental: { useTypeScriptCli: false, workerThreads: true },
};

export default nextConfig;
