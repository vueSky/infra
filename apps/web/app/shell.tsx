'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from 'sonner';
import { Sidebar } from '@/components/sidebar';
import { Header } from './header';

const AUTH_PAGES = ['/login'];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = AUTH_PAGES.includes(pathname ?? '');
  const [collapsed, setCollapsed] = useState(false);

  if (isAuthPage) {
    return (
      <TooltipProvider>
        <div className="flex min-h-screen flex-col">
          {children}
        </div>
        <Toaster position="bottom-right" richColors />
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <div className="flex h-screen overflow-hidden">
        <Sidebar collapsed={collapsed} />
        <div className="flex flex-1 flex-col overflow-hidden">
          <Header sidebarCollapsed={collapsed} onToggleSidebar={() => setCollapsed(!collapsed)} />
          <main className="flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-6xl px-6 py-6">{children}</div>
          </main>
        </div>
      </div>
      <Toaster position="bottom-right" richColors />
    </TooltipProvider>
  );
}
