'use client';

import { useContext, type ReactNode } from 'react';
import { VerifiedDriverList } from '@/components/layout/auth-gate';
import DriverList from './driver-list';

export default function DriverLayout({ children }: { children: ReactNode }) {
  const verified = useContext(VerifiedDriverList);
  if (!verified) return children;
  // Keep the list, queue and shell alive between tabs, never between accounts.
  return <DriverList key={verified.account} account={verified.account} home={verified.path === '/driver'} />;
}
