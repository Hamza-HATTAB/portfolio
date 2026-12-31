import { resolve } from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: resolve(__dirname, "../.."),
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    const wid = ":wid([A-Za-z0-9_-]{1,128})";
    const eid = ":eid([A-Za-z0-9_-]{1,200})";
    return [
      { source: `/georadar/w/${wid}`, destination: "/georadar/w/:wid/brands", permanent: false },
      { source: `/georadar/w/${wid}/scans`, destination: "/georadar/w/:wid/brands", permanent: false },
      { source: `/rayonpulse/w/${wid}/audits`, destination: "/rayonpulse/w/:wid/stores", permanent: false },
      { source: `/allergenscan/w/${wid}/establishments/${eid}/receptions`, destination: "/allergenscan/w/:wid/establishments/:eid/deliveries", permanent: false },
      { source: "/menu", destination: "/espaces?produit=allergenscan", permanent: false },
    ];
  },
  // Keep build-time checking on the TypeScript compiler API.
  experimental: { useTypeScriptCli: false, workerThreads: true },
};

export default nextConfig;
