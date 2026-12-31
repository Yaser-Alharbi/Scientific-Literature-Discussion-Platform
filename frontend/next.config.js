/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: 'http://localhost:8000/api/:path*',
      },
      // Add explicit rewrite for the token endpoint
      {
        source: '/api/livestream/token/:params*',
        destination: 'http://localhost:8000/api/livestream/token/:params*',
      },
    ];
  },
  // Add headers for CORS
  async headers() {
    return [
      {
        source: '/api/:path*',
        headers: [
          { key: 'Access-Control-Allow-Credentials', value: 'true' },
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'GET,OPTIONS,PATCH,DELETE,POST,PUT' },
          { key: 'Access-Control-Allow-Headers', value: 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization' },
        ],
      },
    ];
  },
  webpack: (config, { dev }) => {
    if (dev) {
      // Tailwind makes webpack think globals.css changed right after the start. Next.js then rewrote layout.js while the
      // browser was downloading it, and the first page stayed on "Loading..." until a refresh. With hash, webpack
      // compares the contents before it builds a file again.
      config.snapshot = { ...config.snapshot, module: { timestamp: true, hash: true } };
    }
    return config;
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

module.exports = nextConfig; 