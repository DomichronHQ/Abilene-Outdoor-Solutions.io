import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // These packages run only on the server and are loaded from node_modules as-is.
  serverExternalPackages: ["@react-pdf/renderer", "pg"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Invoice links carry their secret in the path: never leak it in a Referer header
        // and keep the pages out of search engines.
        source: "/i/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      { source: "/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
    ];
  },
};

export default nextConfig;
