'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Upload, Trash2, FileText, Loader2 } from 'lucide-react';
import { ApiError, api, API_BASE, hasToken, parseApiError, tokenStore, workspaceStore } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface Doc {
  id: string;
  filename: string;
  chunkCount: number;
  status: 'pending' | 'processing' | 'ready' | 'failed';
  error?: string | null;
  createdAt: string;
}

const statusMap: Record<string, { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary' }> = {
  ready: { label: '已就绪', variant: 'success' },
  processing: { label: '处理中', variant: 'warning' },
  failed: { label: '失败', variant: 'destructive' },
  pending: { label: '等待中', variant: 'secondary' },
};

function KnowledgePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState('');
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    const docParam = searchParams.get('doc');
    const chunkParam = searchParams.get('chunk');
    if (docParam) {
      const target = chunkParam ? `/knowledge/${docParam}?chunk=${chunkParam}` : `/knowledge/${docParam}`;
      router.replace(target);
    }
  }, [searchParams, router]);

  async function refresh() {
    try {
      setErr('');
      setDocs(await api<Doc[]>('/knowledge/documents'));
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

  async function uploadFile(file: File) {
    setUploading(true);
    setErr('');
    try {
      const wsId = workspaceStore.get();
      if (!wsId) throw new Error('请先选择工作区');
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`${API_BASE}/api/knowledge/documents`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenStore.get() ?? ''}`,
          'X-Workspace-Id': wsId,
        },
        body: form,
      });
      if (!res.ok) {
        const message = parseApiError(await res.text(), res.statusText);
        if (res.status === 401) tokenStore.clear();
        throw new ApiError(message, res.status);
      }
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally {
      setUploading(false);
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    uploadFile(file);
    e.target.value = '';
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) uploadFile(file);
  }

  async function remove(id: string) {
    if (!confirm('确定删除该文档？')) return;
    setErr('');
    try {
      await api(`/knowledge/documents/${id}`, { method: 'DELETE' });
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">知识库</h2>
        <p className="mt-1 text-sm text-muted-foreground">上传文档，自动分片并生成向量索引</p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 transition-colors ${
              dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/25 hover:border-primary/50'
            }`}
          >
            {uploading ? (
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            ) : (
              <Upload className="h-8 w-8 text-muted-foreground" />
            )}
            <p className="mt-3 text-sm font-medium">
              {uploading ? '解析与向量化中…' : '拖拽文件到此处，或点击选择'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">支持 .txt / .md / .pdf，最大 20MB</p>
            {!uploading && (
              <label>
                <input type="file" accept=".txt,.md,.pdf" onChange={onFile} className="hidden" />
                <Button variant="outline" size="sm" className="mt-4" asChild>
                  <span>选择文件</span>
                </Button>
              </label>
            )}
          </div>
          {err && <p className="mt-3 text-sm text-destructive">{err}</p>}
        </CardContent>
      </Card>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>文件名</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>分片数</TableHead>
              <TableHead>上传时间</TableHead>
              <TableHead className="w-[80px]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {docs.map((d) => {
              const s = statusMap[d.status] ?? statusMap.pending;
              return (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-muted-foreground" />
                      {d.status === 'ready' ? (
                        <Link href={`/knowledge/${d.id}`} className="text-primary hover:underline">{d.filename}</Link>
                      ) : (
                        <span>{d.filename}</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={s.variant}>{s.label}</Badge>
                    {d.status === 'failed' && d.error && (
                      <p className="mt-1 max-w-xs truncate text-xs text-destructive" title={d.error}>{d.error}</p>
                    )}
                  </TableCell>
                  <TableCell>{d.chunkCount}</TableCell>
                  <TableCell className="text-muted-foreground">{new Date(d.createdAt).toLocaleString()}</TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" onClick={() => remove(d.id)} className="text-destructive hover:text-destructive">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
            {docs.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">暂无文档</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

export default function KnowledgePage() {
  return (
    <Suspense fallback={<div className="text-muted-foreground">加载中…</div>}>
      <KnowledgePageContent />
    </Suspense>
  );
}
