import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Remotion packages ship modern ESM that Next should transpile.
  transpilePackages: [
    "remotion",
    "@remotion/player",
    "@remotion/media",
    "@remotion/media-utils",
    "@remotion/web-renderer",
  ],
  // Allow cloud / forwarded-port preview hosts to load Next assets in dev.
  allowedDevOrigins: [
    "127.0.0.1",
    "localhost",
    "*.cursor.sh",
    "*.cursorapi.com",
  ],
  // The whiteboard page converts videos with multi-threaded ffmpeg.wasm, which
  // needs cross-origin isolation (SharedArrayBuffer).
  async headers() {
    return [
      {
        source: "/whiteboard",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
      {
        source: "/ffmpeg/:path*",
        headers: [
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          // Worker scripts must carry the same embedder policy as the page.
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ],
      },
    ];
  },
  // Prototype keeps media in the browser; increase body size for future upload APIs.
  experimental: {
    serverActions: {
      // Uploads stay in the browser; keep headroom if any server path is used.
      bodySizeLimit: "4gb",
    },
  },
};

export default nextConfig;
