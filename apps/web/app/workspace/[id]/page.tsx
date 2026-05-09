'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Crown, ShieldAlert, UserMinus, UserPlus, Users } from 'lucide-react';
import { ApiError, api, hasToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface WsDetail {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
  members: Array<{
    id: string;
    userId: string;
    email: string;
    nickname: string;
    role: string;
    createdAt: string;
  }>;
}

export default function WorkspaceDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const wsId = params.id;

  const [ws, setWs] = useState<WsDetail | null>(null);
  const [me, setMe] = useState<{ id: string; email: string } | null>(null);
  const [err, setErr] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      const [wsData, meData] = await Promise.all([
        api<WsDetail>(`/workspaces/${wsId}`, { skipWorkspace: true }),
        api<{ id: string; email: string }>('/auth/me', { skipWorkspace: true }),
      ]);
      setWs(wsData);
      setMe(meData);
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  useEffect(() => {
    if (!hasToken()) {
      router.replace('/login');
      return;
    }
    refresh();
  }, [wsId, router]);

  const myRole = ws && me ? ws.members.find((m) => m.userId === me.id)?.role : null;
  const isOwner = myRole === 'owner';

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setBusy(true);
    setErr('');
    try {
      await api(`/workspaces/${wsId}/members`, {
        method: 'POST',
        skipWorkspace: true,
        json: { email: inviteEmail.trim(), role: 'member' },
      });
      setInviteEmail('');
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(userId: string) {
    if (!confirm('确定移除该成员？')) return;
    setErr('');
    try {
      await api(`/workspaces/${wsId}/members/${userId}`, {
        method: 'DELETE',
        skipWorkspace: true,
      });
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  async function removeWs() {
    if (!confirm('确定删除该工作区？所有文档/分片/会话将一并删除。')) return;
    setErr('');
    try {
      await api(`/workspaces/${wsId}`, { method: 'DELETE', skipWorkspace: true });
      router.push('/workspace');
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  if (!ws) return <div className="text-muted-foreground">加载中…</div>;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/workspace" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          返回工作区列表
        </Link>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <h2 className="break-words text-xl font-semibold">{ws.name}</h2>
          {myRole && (
            <Badge variant={myRole === 'owner' ? 'warning' : 'secondary'}>
              我是 {myRole}
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground">创建于 {new Date(ws.createdAt).toLocaleString()}</p>
      </div>

      {err && <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</div>}

      {isOwner && (
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="text-base">邀请成员</CardTitle>
            <CardDescription>按邮箱邀请已注册用户加入当前工作区。</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={invite} className="flex flex-col gap-2 sm:flex-row">
              <Input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="user@company.com"
                className="flex-1"
              />
              <Button type="submit" disabled={busy || !inviteEmail.trim()}>
                <UserPlus className="mr-1.5 h-4 w-4" />
                邀请
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4" />
            成员（{ws.members.length}）
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>邮箱</TableHead>
                <TableHead>角色</TableHead>
                <TableHead>加入时间</TableHead>
                <TableHead className="w-[120px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
            {ws.members.map((m) => (
              <TableRow key={m.id}>
                <TableCell>
                  {m.email}
                  {m.userId === me?.id && <span className="ml-2 text-xs text-primary">(我)</span>}
                </TableCell>
                <TableCell>
                  <Badge variant={m.role === 'owner' ? 'warning' : 'secondary'} className="gap-1">
                    {m.role === 'owner' && <Crown className="h-3 w-3" />}
                    {m.role}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">{new Date(m.createdAt).toLocaleString()}</TableCell>
                <TableCell className="text-right">
                  {isOwner && m.userId !== ws.ownerId && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeMember(m.userId)}
                      className="text-destructive hover:text-destructive"
                    >
                      <UserMinus className="mr-1.5 h-3.5 w-3.5" />
                      移除
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {isOwner && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base text-destructive">
              <ShieldAlert className="h-4 w-4" />
              危险区域
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-destructive">
            删除工作区会级联清除其所有文档、分片与会话，且不可恢复。
            </p>
            <Button type="button" variant="destructive" onClick={removeWs} className="mt-3">
              删除此工作区
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
