import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: { "/money-lab/*": ["./lib/money-lab/**/*"] },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
  async redirects() {
    return [
      {
        source: "/onboarding",
        destination: "/start",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
