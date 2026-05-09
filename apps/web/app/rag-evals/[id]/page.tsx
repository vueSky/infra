'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Clock3, Play, Plus, Trash2 } from 'lucide-react';
import { ApiError, api, hasToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface EvalCase {
  id: string;
  question: string;
  expectedAnswer: string;
  expectedSource: string;
  expectedContentSubstring: string;
}

interface EvalRun {
  id: string;
  status: string;
  topK: number;
  total: number;
  hitCount: number;
  recall: number;
  error?: string | null;
  createdAt: string;
}

interface EvalSetDetail {
  id: string;
  name: string;
  description: string;
  cases: EvalCase[];
  runs: EvalRun[];
}

const EMPTY_CASE = {
  question: '',
  expectedAnswer: '',
  expectedSource: '',
  expectedContentSubstring: '',
};

export default function RagEvalDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [data, setData] = useState<EvalSetDetail | null>(null);
  const [form, setForm] = useState(EMPTY_CASE);
  const [topK, setTopK] = useState(5);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState('');

  async function refresh() {
    try {
      setData(await api<EvalSetDetail>(`/rag-evals/${id}`));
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
  }, [id, router]);

  async function createCase(e: React.FormEvent) {
    e.preventDefault();
    if (!form.question.trim()) return;
    setErr('');
    try {
      await api(`/rag-evals/${id}/cases`, { method: 'POST', json: form });
      setForm(EMPTY_CASE);
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  async function removeCase(caseId: string) {
    if (!confirm('确定删除该样本？')) return;
    setErr('');
    try {
      await api(`/rag-evals/${id}/cases/${caseId}`, { method: 'DELETE' });
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  async function runEval() {
    setRunning(true);
    setErr('');
    try {
      const run = await api<{ id: string }>(`/rag-evals/${id}/runs`, {
        method: 'POST',
        json: { topK },
      });
      router.push(`/rag-evals/runs/${run.id}`);
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally {
      setRunning(false);
    }
  }

  if (!data) return <div className="text-muted-foreground">加载中...</div>;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/rag-evals" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          返回评测列表
        </Link>
        <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold">{data.name}</h2>
            {data.description && <p className="mt-1 text-sm text-muted-foreground">{data.description}</p>}
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={1}
              max={20}
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
              className="w-20"
              title="topK"
            />
            <Button type="button" onClick={runEval} disabled={running || data.cases.length === 0}>
              <Play className="mr-1.5 h-4 w-4" />
              {running ? '运行中...' : '运行评测'}
            </Button>
          </div>
        </div>
      </div>

      {err && <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</div>}

      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">新增样本</CardTitle>
          <CardDescription>添加问题与期望命中条件，用于回归评测。</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={createCase} className="space-y-3">
        <textarea
          value={form.question}
          onChange={(e) => setForm({ ...form, question: e.target.value })}
          placeholder="问题"
          rows={2}
          className="flex w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div className="grid gap-2 md:grid-cols-3">
          <Input
            value={form.expectedSource}
            onChange={(e) => setForm({ ...form, expectedSource: e.target.value })}
            placeholder="期望来源文件名片段"
          />
          <Input
            value={form.expectedContentSubstring}
            onChange={(e) => setForm({ ...form, expectedContentSubstring: e.target.value })}
            placeholder="期望内容片段"
          />
          <Input
            value={form.expectedAnswer}
            onChange={(e) => setForm({ ...form, expectedAnswer: e.target.value })}
            placeholder="期望答案摘要（可选）"
          />
        </div>
        <Button type="submit" disabled={!form.question.trim()} className="w-full sm:w-auto">
          <Plus className="mr-1.5 h-4 w-4" />
          添加样本
        </Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          {data.cases.map((item, index) => (
            <Card key={item.id}>
              <CardContent className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">#{index + 1}</div>
                  <div className="mt-1 whitespace-pre-wrap text-sm">{item.question}</div>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => removeCase(item.id)} className="shrink-0 text-destructive hover:text-destructive">
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  删除
                </Button>
              </div>
              <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                <div>来源：{item.expectedSource || '-'}</div>
                <div>内容：{item.expectedContentSubstring || '-'}</div>
                <div>答案：{item.expectedAnswer || '-'}</div>
              </div>
              </CardContent>
            </Card>
          ))}
          {data.cases.length === 0 && (
            <Card className="border-dashed">
              <CardContent className="py-6 text-center text-sm text-muted-foreground">
              暂无样本
              </CardContent>
            </Card>
          )}
        </div>

        <aside>
          <Card className="h-fit">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Clock3 className="h-4 w-4" />
                最近运行
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
            {data.runs.map((run) => (
              <Link key={run.id} href={`/rag-evals/runs/${run.id}`} className="block rounded-md bg-muted p-2 text-xs hover:bg-accent">
                <div className="flex items-center justify-between">
                  <span>{new Date(run.createdAt).toLocaleString()}</span>
                  <Badge variant={run.status === 'failed' ? 'destructive' : 'secondary'}>{run.status}</Badge>
                </div>
                <div className="mt-1 font-medium">
                  召回率 {(run.recall * 100).toFixed(0)}% · {run.hitCount}/{run.total}
                </div>
              </Link>
            ))}
            {data.runs.length === 0 && <div className="text-xs text-muted-foreground">尚未运行</div>}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
