'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ApiError, api, hasToken } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

interface RunDetail {
  id: string;
  status: string;
  topK: number;
  total: number;
  hitCount: number;
  recall: number;
  error?: string | null;
  createdAt: string;
  evalSet: { id: string; name: string };
  results: Array<{
    id: string;
    hit: boolean;
    topScore: number;
    matchedSource: string;
    retrieved: Array<{ filename: string; score: number; content: string }>;
    case: {
      question: string;
      expectedSource: string;
      expectedContentSubstring: string;
      expectedAnswer: string;
    };
  }>;
}

export default function RagEvalRunPage() {
  const router = useRouter();
  const params = useParams<{ runId: string }>();
  const [data, setData] = useState<RunDetail | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!hasToken()) {
      router.replace('/login');
      return;
    }
    api<RunDetail>(`/rag-evals/runs/${params.runId}`)
      .then(setData)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace('/login');
        else setErr(e.message);
      });
  }, [params.runId, router]);

  if (err) return <div className="text-destructive">{err}</div>;
  if (!data) return <div className="text-muted-foreground">加载中...</div>;

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/rag-evals/${data.evalSet.id}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          返回 {data.evalSet.name}
        </Link>
        <h2 className="mt-1 text-xl font-semibold">评测结果</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          召回率 {(data.recall * 100).toFixed(0)}% · {data.hitCount}/{data.total} · topK {data.topK}
        </p>
      </div>

      <div className="space-y-3">
        {data.results.map((result, index) => (
          <Card key={result.id}>
            <CardContent className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">#{index + 1}</div>
                <div className="mt-1 whitespace-pre-wrap text-sm font-medium">{result.case.question}</div>
              </div>
              <Badge variant={result.hit ? 'success' : 'destructive'}>
                {result.hit ? '命中' : '未命中'}
              </Badge>
            </div>
            <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
              <div>期望来源：{result.case.expectedSource || '-'}</div>
              <div>期望内容：{result.case.expectedContentSubstring || '-'}</div>
              <div>Top score：{result.topScore.toFixed(4)}</div>
            </div>
            <div className="mt-3 space-y-2">
              {result.retrieved.map((item, i) => (
                <div key={`${item.filename}-${i}`} className="rounded-md bg-muted p-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate font-medium">{item.filename}</span>
                    <span className="font-mono text-muted-foreground">{item.score.toFixed(4)}</span>
                  </div>
                  <div className="mt-1 line-clamp-3 whitespace-pre-wrap text-muted-foreground">{item.content}</div>
                </div>
              ))}
            </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
