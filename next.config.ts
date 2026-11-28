import type { NextConfig } from 'next';

const development = process.env.NODE_ENV === 'development';
const backend = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
const config: NextConfig = {
  ...(development ? {
    rewrites: async () => [{ source: '/api/:path*', destination: `${backend}/api/:path*` }],
  } : { output: 'export' }),
  trailingSlash: true,
  images: { unoptimized: true },
  devIndicators: false,
};
export default config;
