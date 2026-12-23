import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The application is fully client-side at runtime: no API routes, no server data fetching.
};

export default nextConfig;
