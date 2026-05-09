'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, ArrowRightLeft, Users, Crown } from 'lucide-react';
import { ApiError, api, hasToken, workspaceStore } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface Ws {
  id: string;
  name: string;
  role: 'owner' | 'member';
  memberCount: number;
  createdAt: string;
}

export default function WorkspacesPage() {
  const router = useRouter();
  const [list, setList] = useState<Ws[]>([]);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState('');

  async function refresh() {
    try {
      setList(await api<Ws[]>('/workspaces', { skipWorkspace: true }));
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  useEffect(() => {
    if (!hasToken()) { router.replace('/login'); return; }
    refresh();
  }, [router]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true); setErr('');
    try {
      const ws = await api<{ id: string }>('/workspaces', {
        method: 'POST',
        skipWorkspace: true,
        json: { name: name.trim() },
      });
      setName('');
      await refresh();
      workspaceStore.set(ws.id);
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally { setCreating(false); }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">工作区</h2>
        <p className="mt-1 text-sm text-muted-foreground">管理工作区，每个工作区拥有独立的知识库和对话</p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <form onSubmit={create} className="flex gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="新工作区名称（如：团队知识库）"
              maxLength={40}
              className="flex-1"
            />
            <Button type="submit" disabled={creating || !name.trim()}>
              <Plus className="mr-1.5 h-4 w-4" />
              创建
            </Button>
          </form>
        </CardContent>
      </Card>

      {err && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</p>}

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead>角色</TableHead>
              <TableHead>成员数</TableHead>
              <TableHead>创建时间</TableHead>
              <TableHead className="w-[120px]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((w) => (
              <TableRow key={w.id}>
                <TableCell className="font-medium">
                  <Link href={`/workspace/${w.id}`} className="text-primary hover:underline">{w.name}</Link>
                </TableCell>
                <TableCell>
                  <Badge variant={w.role === 'owner' ? 'warning' : 'secondary'} className="gap-1">
                    {w.role === 'owner' && <Crown className="h-3 w-3" />}
                    {w.role === 'owner' ? 'Owner' : 'Member'}
                  </Badge>
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-1 text-muted-foreground">
                    <Users className="h-3.5 w-3.5" />
                    {w.memberCount}
                  </span>
                </TableCell>
                <TableCell className="text-muted-foreground">{new Date(w.createdAt).toLocaleString()}</TableCell>
                <TableCell>
                  <Button variant="ghost" size="sm" onClick={() => workspaceStore.set(w.id)}>
                    <ArrowRightLeft className="mr-1.5 h-3.5 w-3.5" />
                    切换
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {list.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">暂无工作区</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
