import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@react-pdf/renderer"],
  allowedDevOrigins: ["127.0.0.1"],
  // Keep bundled Plus Jakarta Sans TTFs available to the PDF route in serverless.
  outputFileTracingIncludes: {
    "/api/report-cards": ["./fonts/plus-jakarta-sans/**/*"],
  },
};

export default nextConfig;
