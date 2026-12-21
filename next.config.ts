import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
  async headers() {
    const protectedPages = ["/reset-password", "/auth/callback", "/check-email", "/login", "/admin/:path*"];
    const pageHeaders = protectedPages.map(source => ({
      source,
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }));
    // Keep evidence previews usable. Frame restrictions apply to pages only.
    return [
      ...pageHeaders,
      ...["/admin/:path*", "/api/admin/:path*"].map(source => ({
        source,
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      })),
    ];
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
