import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // The workspace lockfile is in the repository root. Set explicitly, so Turbopack does not pick
  // another lockfile further up the directory tree.
  turbopack: { root: path.join(__dirname, '..') },
};

export default nextConfig;
