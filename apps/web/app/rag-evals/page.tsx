'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, FlaskConical, TrendingUp } from 'lucide-react';
import { ApiError, api, hasToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface EvalSet {
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  _count: { cases: number; runs: number };
  runs: Array<{ id: string; status: string; recall: number; total: number; hitCount: number; createdAt: string }>;
}

export default function RagEvalsPage() {
  const router = useRouter();
  const [list, setList] = useState<EvalSet[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      setList(await api<EvalSet[]>('/rag-evals'));
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  useEffect(() => {
    if (!hasToken()) { router.replace('/login'); return; }
    refresh();
    const onWsChange = () => refresh();
    window.addEventListener('workspace-changed', onWsChange);
    return () => window.removeEventListener('workspace-changed', onWsChange);
  }, [router]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true); setErr('');
    try {
      const created = await api<{ id: string }>('/rag-evals', {
        method: 'POST',
        json: { name: name.trim(), description: description.trim() },
      });
      setName('');
      setDescription('');
      router.push(`/rag-evals/${created.id}`);
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">RAG 评测</h2>
        <p className="mt-1 text-sm text-muted-foreground">用固定问题集验证知识库召回是否命中预期来源</p>
      </div>

      {err && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</p>}

      <Card>
        <CardContent className="pt-6">
          <form onSubmit={create} className="flex flex-col gap-3 sm:flex-row">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="评测集名称"
              maxLength={80}
              className="sm:flex-1"
            />
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="说明（可选）"
              maxLength={500}
              className="sm:flex-1"
            />
            <Button type="submit" disabled={busy || !name.trim()}>
              <Plus className="mr-1.5 h-4 w-4" />
              新建评测集
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {list.map((item) => {
          const latest = item.runs[0];
          const recall = latest ? (latest.recall * 100) : null;
          return (
            <Link key={item.id} href={`/rag-evals/${item.id}`}>
              <Card className="h-full transition-all hover:-translate-y-0.5 hover:shadow-md">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
                        <FlaskConical className="h-4 w-4" />
                      </div>
                      <div>
                        <CardTitle className="text-sm">{item.name}</CardTitle>
                        {item.description && <CardDescription className="mt-0.5 line-clamp-2">{item.description}</CardDescription>}
                      </div>
                    </div>
                    <Badge variant="secondary">{item._count.cases} 样本</Badge>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    {latest ? (
                      <>
                        <TrendingUp className={`h-4 w-4 ${recall! >= 80 ? 'text-emerald-500' : recall! >= 50 ? 'text-amber-500' : 'text-destructive'}`} />
                        <span>召回率 {recall!.toFixed(0)}%</span>
                        <span className="text-xs">({latest.hitCount}/{latest.total})</span>
                      </>
                    ) : (
                      <span className="text-xs">尚未运行</span>
                    )}
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
        {list.length === 0 && (
          <Card className="col-span-2 border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <FlaskConical className="h-10 w-10 text-muted-foreground/50" />
              <p className="mt-3 text-sm text-muted-foreground">暂无评测集</p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
