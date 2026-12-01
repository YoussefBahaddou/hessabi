import type { NextConfig } from 'next';

// Baseline response headers (context section 6.10). The full nonce-based
// Content-Security-Policy comes in Lot 5.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['@hessabi/core', '@hessabi/ui'],
  // Inlined at build time. Declared in apps/web/turbo.json (Turborepo strict env mode).
  env: {
    APP_COMMIT_SHA: process.env.APP_COMMIT_SHA ?? 'local',
  },
  headers() {
    return Promise.resolve([{ source: '/:path*', headers: securityHeaders }]);
  },
};

export default nextConfig;
