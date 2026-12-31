import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import createNextIntlPlugin from "next-intl/plugin";

// Плагин сам находит ./src/i18n/request.ts
const withNextIntl = createNextIntlPlugin();

const fastBuild = process.env.DEER_FAST_BUILD === "1";
const nextConfig: NextConfig = {
  typescript: { ignoreBuildErrors: fastBuild },
  // Run compilation phases in separate processes on small self-hosted builders.
  ...(process.env.NEXT_LOW_MEMORY_BUILD === "1" && {
    webpack: ((config, { dev }) => {
      config.parallelism = 4;
      if (!dev && config.cache?.type === "filesystem") {
        // Keep Next.js's build cache on disk without retaining unused entries in memory.
        config.cache.maxMemoryGenerations = 0;
      }
      return config;
    }) satisfies NonNullable<NextConfig["webpack"]>,
  }),
  experimental: {
    turbopackFileSystemCacheForBuild: false,
    ...(process.env.NEXT_LOW_MEMORY_BUILD === "1" && {
      cpus: 1,
      parallelServerBuildTraces: fastBuild,
      webpackBuildWorker: true,
      webpackMemoryOptimizations: true,
    }),
  },
  reactCompiler: true,
  output: "standalone",
  async headers() {
    return [
      {
        source: "/theme.css",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
      {
        source: "/:path*",
        headers: [
          {
            key: "Referrer-Policy",
            value: "no-referrer-when-downgrade",
          },
        ],
      },
      // Ссылки приглашения и сброса пароля содержат токен, поэтому страница не
      // отдаёт Referer вообще. Идёт после общего правила: при совпадении
      // ключа Next.js применяет последнее.
      ...["/invite", "/:locale(ru|en)/invite", "/reset-password", "/:locale(ru|en)/reset-password"].map(
        (source) => ({
          source,
          headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
        }),
      ),
    ];
  },
};

export default withSentryConfig(withNextIntl(nextConfig), {
  // Source-map upload — only happens when these are set (CI / release step);
  // local and CI builds without them succeed with a skip warning.
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  telemetry: false,
});
