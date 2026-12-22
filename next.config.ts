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
  async headers() {
    return ["/reset-password", "/auth/callback", "/check-email", "/login"].map(source => ({
      source,
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }));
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
