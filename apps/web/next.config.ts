import type { NextConfig } from 'next';
import { resolve } from 'node:path';

const API = process.env.API_ORIGIN ?? 'http://127.0.0.1:4000';

export default {
  poweredByHeader: false,
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  turbopack: { root: resolve(import.meta.dirname, '../..') },
  // In production the web server in front sends /api straight to the API, see docs/deployment.md.
  rewrites: async () => [{ source: '/api/:path*', destination: `${API}/api/:path*` }],
  experimental: { proxyTimeout: 600_000 },
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
      { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
    ],
  }],
} satisfies NextConfig;
