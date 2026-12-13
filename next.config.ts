import type { NextConfig } from "next";

const documentPolicy = (ancestors: "'none'" | "'self'") =>
  `frame-ancestors ${ancestors}; object-src 'none'; base-uri 'self'`;

const config: NextConfig = {
  experimental: {
    // Cached Turbopack state can trigger repeated full reloads after a dev restart.
    turbopackFileSystemCacheForDev: false,
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: documentPolicy("'none'") },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }, {
      source: "/realm-explorer/index.html",
      headers: [{ key: "Content-Security-Policy", value: documentPolicy("'self'") }],
    }];
  },
};
export default config;
