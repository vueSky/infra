'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ChevronDown, LogOut, PanelLeftClose, PanelLeft } from 'lucide-react';
import { ApiError, api, tokenStore, workspaceStore } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface Ws {
  id: string;
  name: string;
  role: 'owner' | 'member';
  memberCount: number;
}

interface HeaderProps {
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}

export function Header({ sidebarCollapsed, onToggleSidebar }: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [hasToken, setHasToken] = useState(false);
  const [workspaces, setWorkspaces] = useState<Ws[]>([]);
  const [currentWsId, setCurrentWsId] = useState<string | null>(null);

  const refreshWorkspaces = useCallback(async () => {
    if (!tokenStore.get()) return;
    try {
      const list = await api<Ws[]>('/workspaces', { skipWorkspace: true });
      setWorkspaces(list);
      const stored = workspaceStore.get();
      const valid = stored && list.some((w) => w.id === stored);
      if (!valid && list[0]) {
        workspaceStore.set(list[0].id);
        setCurrentWsId(list[0].id);
      } else if (stored) {
        setCurrentWsId(stored);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        tokenStore.clear();
        setHasToken(false);
      }
    }
  }, []);

  useEffect(() => {
    setHasToken(Boolean(tokenStore.get()));
    setCurrentWsId(workspaceStore.get());
    refreshWorkspaces();
    const onChange = () => setCurrentWsId(workspaceStore.get());
    window.addEventListener('workspace-changed', onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener('workspace-changed', onChange);
      window.removeEventListener('storage', onChange);
    };
  }, [pathname, refreshWorkspaces]);

  function logout() {
    tokenStore.clear();
    setHasToken(false);
    setWorkspaces([]);
    setCurrentWsId(null);
    router.push('/login');
  }

  function switchWs(id: string) {
    workspaceStore.set(id);
    setCurrentWsId(id);
    if (pathname?.startsWith('/knowledge/') || pathname?.startsWith('/workspace/')) {
      router.push(pathname.startsWith('/knowledge/') ? '/knowledge' : '/workspace');
    } else {
      router.refresh();
    }
  }

  const currentWs = workspaces.find((w) => w.id === currentWsId);

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-card/80 px-4 backdrop-blur-sm">
      <Button variant="ghost" size="icon" onClick={onToggleSidebar} className="h-8 w-8">
        {sidebarCollapsed ? <PanelLeft className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
      </Button>

      {hasToken && workspaces.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="gap-2 font-normal">
              <span className="max-w-[160px] truncate">{currentWs?.name ?? '选择工作区'}</span>
              <ChevronDown className="h-3 w-3 opacity-50" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel>工作区</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {workspaces.map((w) => (
              <DropdownMenuItem
                key={w.id}
                onClick={() => switchWs(w.id)}
                className={currentWsId === w.id ? 'bg-accent' : ''}
              >
                <span className="truncate">{w.name}</span>
                {w.role === 'owner' && (
                  <span className="ml-auto text-[10px] text-muted-foreground">owner</span>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <div className="flex-1" />

      {hasToken ? (
        <Button variant="ghost" size="sm" onClick={logout} className="gap-2 text-muted-foreground">
          <LogOut className="h-4 w-4" />
          <span className="hidden sm:inline">退出</span>
        </Button>
      ) : (
        <Button variant="ghost" size="sm" onClick={() => router.push('/login')}>
          登录
        </Button>
      )}
    </header>
  );
}
