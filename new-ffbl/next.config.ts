import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  // Other devices allowed to load the dev server's scripts, e.g. a phone on the same Wi-Fi
  // using this machine's IP. Comma-separated hostnames in .env.local; dev only.
  allowedDevOrigins: process.env.ALLOWED_DEV_ORIGINS?.split(',').map((h) => h.trim()).filter(Boolean),
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
      {
        protocol: 'https',
        hostname: 'img.mlbstatic.com',
      },
    ],
  },
};

export default nextConfig;
