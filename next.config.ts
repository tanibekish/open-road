import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Минимальный серверный бандл для Docker-образа (node server.js без полного node_modules)
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  compress: false, // сжатие делает Caddy (encode zstd gzip)
  eslint: { ignoreDuringBuilds: true },
  serverExternalPackages: ["@prisma/client", ".prisma/client"],
  async headers() {
    return [
      {
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default nextConfig;
