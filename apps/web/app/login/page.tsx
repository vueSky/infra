'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, tokenStore, workspaceStore } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setLoading(true);
    try {
      const res = await api<{ accessToken: string }>(`/auth/${mode}`, {
        method: 'POST',
        skipWorkspace: true,
        json: { email, password },
      });
      tokenStore.set(res.accessToken);
      try {
        const list = await api<Array<{ id: string }>>('/workspaces', { skipWorkspace: true });
        if (list[0]) workspaceStore.set(list[0].id);
      } catch {}
      router.push('/chat');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] bg-[size:20px_20px] px-4">
      <Card className="w-full max-w-[400px]">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-lg font-bold text-primary-foreground">
            I
          </div>
          <CardTitle className="text-xl">{mode === 'login' ? '登录' : '注册'}</CardTitle>
          <CardDescription>
            {mode === 'login' ? '登录到您的 Infra 账户' : '创建一个新的 Infra 账户'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Input
                placeholder="邮箱"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
              <Input
                placeholder="密码（至少6位）"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </div>
            {err && <p className="text-sm text-destructive">{err}</p>}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? '处理中...' : mode === 'login' ? '登录' : '注册'}
            </Button>
            <div className="text-center">
              <button
                type="button"
                onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
                className="text-sm text-muted-foreground hover:text-primary"
              >
                {mode === 'login' ? '没有账号？去注册' : '已有账号？去登录'}
              </button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
