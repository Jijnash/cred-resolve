import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep sandbox JS files readable via fs at runtime
  outputFileTracingIncludes: {
    "/api/**": ["./sandbox/**/*"],
  },
};

export default nextConfig;
