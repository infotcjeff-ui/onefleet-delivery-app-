'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { notFound } from 'next/navigation';
import { FloatingBottomNav } from '@/components/ui/floating-bottom-nav';

export default function DesignSystemPage() {
  const [activeTab, setActiveTab] = useState('home');
  if (process.env.NODE_ENV !== 'development') notFound();
  return <main className="tw:grid tw:gap-6 tw:bg-background tw:p-4">
    <Dialog>
      <DialogTrigger asChild><Button className="tw:justify-self-start">開啟對話框</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>對話框示例</DialogTitle>
          <DialogDescription>按 Esc 或右上角的關閉按鈕返回。</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
    {(['always', 'active', 'icon'] as const).map(mode => (
      <FloatingBottomNav key={mode} activeTab={activeTab} onTabChange={setActiveTab} labelMode={mode}
        className="tw:relative tw:bottom-auto tw:left-auto tw:mx-auto tw:translate-x-0 tw:w-full" />
    ))}
  </main>;
}
