import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import type { NextConfig } from "next";
import { withAui } from "@assistant-ui/next";
import { withPostHogConfig } from "@posthog/nextjs-config";
import createMDX from "@next/mdx";
import { withEve } from "eve/next";

/** Phone → Mac LAN IP for Next.js 16 allowedDevOrigins (hostname only). */
function localLanDevOrigins(): string[] {
  try {
    const hosts = new Set<string>([
      "127.0.0.1",
      // Portless stable local URL (http://pearl.localhost).
      "pearl.localhost",
      "*.pearl.localhost",
    ]);
    for (const addrs of Object.values(networkInterfaces())) {
      for (const addr of addrs ?? []) {
        if (addr.family === "IPv4" && !addr.internal) hosts.add(addr.address);
      }
    }
    return [...hosts];
  } catch {
    return ["127.0.0.1", "pearl.localhost", "*.pearl.localhost"];
  }
}

const nextConfig: NextConfig = {
  allowedDevOrigins: localLanDevOrigins(),
  cacheComponents: true,
  skipTrailingSlashRedirect: true,
  productionBrowserSourceMaps: true,
  experimental: {
    // Composer attachments travel inline (base64 data URLs) inside the
    // message, and the chat template persists every event through server
    // actions. The default 1 MB limit rejects image attachments.
    serverActions: {
      bodySizeLimit: "25mb",
    },
  },
  // Native addons / packages that Turbopack cannot bundle.
  serverExternalPackages: [
    "@firecrawl/pdf-inspector",
    "@firecrawl/pdf-inspector-linux-x64-gnu",
    "@firecrawl/pdf-inspector-linux-x64-musl",
    "@firecrawl/pdf-inspector-linux-arm64-gnu",
    "@firecrawl/pdf-inspector-linux-arm64-musl",
    "@firecrawl/pdf-inspector-darwin-arm64",
  ],
  // The attachments route loads pdf-inspector at runtime. Trace the copied
  // native binding from a real project directory, plus the pnpm store files
  // for the wrapper and Linux package.
  outputFileTracingIncludes: {
    "/api/attachments": [
      "./native-bindings/pdf-inspector.linux-x64-gnu.node",
      "./node_modules/.pnpm/@firecrawl+pdf-inspector@*/node_modules/@firecrawl/pdf-inspector/index.js",
      "./node_modules/.pnpm/@firecrawl+pdf-inspector@*/node_modules/@firecrawl/pdf-inspector/package.json",
      "./node_modules/.pnpm/@firecrawl+pdf-inspector@*/node_modules/@firecrawl/pdf-inspector/pdf-inspector.linux-x64-gnu.node",
      "./node_modules/.pnpm/@firecrawl+pdf-inspector-linux-x64-gnu@*/node_modules/@firecrawl/pdf-inspector-linux-x64-gnu/package.json",
      "./node_modules/.pnpm/@firecrawl+pdf-inspector-linux-x64-gnu@*/node_modules/@firecrawl/pdf-inspector-linux-x64-gnu/pdf-inspector.linux-x64-gnu.node",
    ],
  },
  turbopack: {
    root: process.cwd(),
  },
  async headers() {
    const baseHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      {
        key: "Permissions-Policy",
        value: "camera=(), geolocation=(), microphone=(self)",
      },
    ];
    if (process.env.NODE_ENV === "production") {
      baseHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      });
    }
    return [
      {
        source: "/(.*)",
        headers: baseHeaders,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/issues",
        destination: "/tasks",
        permanent: true,
      },
      {
        source: "/artifacts",
        destination: "/library",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/p7k/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/p7k/array/:path*",
        destination: "https://us-assets.i.posthog.com/array/:path*",
      },
      {
        source: "/p7k/:path*",
        destination: "https://us.i.posthog.com/:path*",
      },
    ];
  },
};

// withEve only publishes `/eve/v1/*`. Chain the automations publisher onto
// the eve service build so `/api/automations` is routed after that output exists.
const eveBuildCommand =
  "node ./node_modules/eve/bin/eve.js build && node ./scripts/publish-automation-routes.mjs";

const withMDX = createMDX({
  options: { remarkPlugins: [resolve("scripts/remark-api-docs.mjs")] },
});

export default withEve(
  withPostHogConfig(withAui(withMDX(nextConfig)), {
    personalApiKey: process.env.POSTHOG_API_KEY ?? "",
    projectId: process.env.POSTHOG_PROJECT_ID ?? "830998",
    host: "https://us.posthog.com",
    sourcemaps: {
      enabled: Boolean(process.env.POSTHOG_API_KEY?.trim()),
      releaseName: "pearl",
      deleteAfterUpload: true,
      failOnError: false,
    },
  }),
  { eveBuildCommand },
);
