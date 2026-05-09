'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, SlidersHorizontal } from 'lucide-react';
import { ApiError, api, hasToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface Doc {
  id: string;
  filename: string;
  chunkCount: number;
  status: string;
  error?: string | null;
  createdAt: string;
}
interface Chunk {
  id: string;
  chunkIndex: number;
  content: string;
  charCount: number;
}
interface Hit {
  chunkId: string;
  chunkIndex: number;
  filename: string;
  content: string;
  score: number;
}

function KnowledgeDetailPageContent() {
  const params = useParams<{ id: string }>();
  const docId = params.id;
  const router = useRouter();
  const searchParams = useSearchParams();
  const highlightChunkId = searchParams.get('chunk');

  const [doc, setDoc] = useState<Doc | null>(null);
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  // 调优面板状态
  const [query, setQuery] = useState('');
  const [topK, setTopK] = useState(5);
  const [minScore, setMinScore] = useState(0);
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]);
  const [searchErr, setSearchErr] = useState('');

  // 命中分数索引：chunkId → score
  const scoreById = useMemo(() => {
    const m = new Map<string, number>();
    hits.forEach((h) => m.set(h.chunkId, h.score));
    return m;
  }, [hits]);

  useEffect(() => {
    if (!hasToken()) {
      router.replace('/login');
      return;
    }
    (async () => {
      try {
        const [d, cs] = await Promise.all([
          api<Doc>(`/knowledge/documents/${docId}`),
          api<Chunk[]>(`/knowledge/documents/${docId}/chunks`),
        ]);
        setDoc(d);
        setChunks(cs);
        if (highlightChunkId) {
          setTimeout(() => {
            const el = document.querySelector<HTMLElement>(`[data-chunk-id="${highlightChunkId}"]`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 100);
        }
      } catch (e: any) {
        if (e instanceof ApiError && e.status === 401) router.replace('/login');
        else setErr(e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [docId, router]);

  async function runSearch() {
    if (!query.trim()) return;
    setSearching(true);
    setSearchErr('');
    try {
      const res = await api<Hit[]>(`/knowledge/documents/${docId}/search`, {
        method: 'POST',
        json: { query: query.trim(), topK, minScore },
      });
      setHits(res);
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setSearchErr(e.message);
    } finally {
      setSearching(false);
    }
  }

  function clearSearch() {
    setHits([]);
    setSearchErr('');
  }

  if (loading) return <div className="text-muted-foreground">加载中…</div>;
  if (err) return <div className="text-destructive">{err}</div>;
  if (!doc) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div className="min-w-0">
          <Link href="/knowledge" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" />
            返回列表
          </Link>
          <h2 className="mt-1 break-words text-xl font-semibold">{doc.filename}</h2>
          <p className="text-xs text-muted-foreground">
            {doc.chunkCount} 个分片 · {new Date(doc.createdAt).toLocaleString()}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-3">
          {chunks.map((c) => {
            const score = scoreById.get(c.id);
            const hit = score !== undefined;
            const isHighlighted = c.id === highlightChunkId;
            return (
              <div
                key={c.id}
                data-chunk-id={c.id}
                className={`rounded-lg border bg-card p-3 text-card-foreground transition ${
                  isHighlighted
                    ? 'border-l-4 border-l-amber-500 ring-2 ring-amber-300 ring-offset-1'
                    : hit
                      ? 'border-l-4 border-l-primary'
                      : ''
                }`}
              >
                <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    #{c.chunkIndex} · {c.charCount} 字
                  </span>
                  {hit && (
                    <Badge variant="secondary" className="rounded-md font-mono">
                      {score!.toFixed(4)}
                    </Badge>
                  )}
                </div>
                <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-foreground">
                  {c.content}
                </pre>
              </div>
            );
          })}
          {chunks.length === 0 && <div className="text-sm text-muted-foreground">该文档暂无分片</div>}
        </div>

        <aside className="lg:sticky lg:top-24">
          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <SlidersHorizontal className="h-4 w-4" />
                RAG 调优
              </CardTitle>
              <CardDescription>
              输入查询语句，预览召回的分片与相似度。可调 topK 与最小分数阈值。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">

          <div>
            <label className="mb-1 block text-xs font-medium">查询</label>
            <textarea
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  runSearch();
                }
              }}
              rows={3}
              className="flex w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder="例如：项目负责人邮箱"
            />
            <p className="mt-1 text-[11px] text-muted-foreground">⌘/Ctrl + Enter 触发查询</p>
          </div>

          <div>
            <label className="mb-1 flex items-center justify-between text-xs font-medium">
              <span>topK</span>
              <span className="font-mono text-muted-foreground">{topK}</span>
            </label>
            <input
              type="range"
              min={1}
              max={Math.min(20, Math.max(1, chunks.length))}
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div>
            <label className="mb-1 flex items-center justify-between text-xs font-medium">
              <span>minScore（cosine 相似度）</span>
              <span className="font-mono text-muted-foreground">{minScore.toFixed(2)}</span>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="flex gap-2">
            <Button type="button" onClick={runSearch} disabled={searching || !query.trim()} className="flex-1">
              {searching ? '查询中…' : '查询'}
            </Button>
            <Button type="button" variant="outline" onClick={clearSearch} disabled={hits.length === 0 && !searchErr}>
              清除
            </Button>
          </div>

          {searchErr && <div className="text-xs text-destructive">{searchErr}</div>}

          {hits.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium">命中（按分数）</div>
              <ul className="space-y-1 text-xs">
                {[...hits]
                  .sort((a, b) => b.score - a.score)
                  .map((h) => (
                    <li
                      key={h.chunkId}
                      className="flex items-center justify-between gap-2 rounded-md bg-muted px-2 py-1"
                    >
                      <span>#{h.chunkIndex}</span>
                      <span className="font-mono text-muted-foreground">{h.score.toFixed(4)}</span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          {hits.length === 0 && query.trim() && !searching && !searchErr && (
            <div className="text-xs text-muted-foreground">
              {minScore > 0 ? `分数都低于 ${minScore.toFixed(2)}，无命中` : '尚未查询或无命中'}
            </div>
          )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

export default function KnowledgeDetailPage() {
  return (
    <Suspense fallback={<div className="text-muted-foreground">加载中…</div>}>
      <KnowledgeDetailPageContent />
    </Suspense>
  );
}
