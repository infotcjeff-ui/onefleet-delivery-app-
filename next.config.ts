import type { NextConfig } from "next";

import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

function nextConfig(phase: string): NextConfig {
  // Each dev server cleans its own chunks without touching other ports or builds.
  const output = phase === PHASE_DEVELOPMENT_SERVER
    ? `.next-dev-${process.env.PORT || '3000'}`
    : '.next';
  return { distDir: process.env.ONEFLEET_NEXT_DIST_DIR || output };
}

export default nextConfig;
