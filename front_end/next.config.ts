import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: 'standalone',  // This enables optimized Docker builds
}
export default nextConfig;
