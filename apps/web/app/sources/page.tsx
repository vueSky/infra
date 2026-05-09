'use client';

import { Fragment, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, RefreshCw, Pencil, Trash2, ChevronDown, ChevronRight, Globe, GitBranch, Loader2 } from 'lucide-react';
import { ApiError, api, hasToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface Source {
  id: string;
  name: string;
  type: 'url' | 'github';
  config: any;
  status: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  syncIntervalMinutes: number;
  ownerId: string;
  owner: { id: string; email: string; nickname: string };
  _count: { documents: number };
  createdAt: string;
}

interface FormState {
  name: string;
  type: 'url' | 'github';
  url: string;
  sitemapUrl: string;
  maxPages: string;
  repo: string;
  branch: string;
  paths: string;
  token: string;
  syncIntervalMinutes: string;
}

const EMPTY: FormState = {
  name: '', type: 'url', url: '', sitemapUrl: '', maxPages: '50',
  repo: '', branch: '', paths: '', token: '', syncIntervalMinutes: '0',
};

interface SyncRun {
  id: string;
  trigger: string;
  status: string;
  processed: number;
  created: number;
  updated: number;
  skipped: number;
  orphaned: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  user?: { email: string; nickname: string } | null;
}

function buildConfig(s: FormState): Record<string, unknown> {
  if (s.type === 'url') {
    const cfg: Record<string, unknown> = { url: s.url.trim() };
    if (s.sitemapUrl.trim()) cfg.sitemapUrl = s.sitemapUrl.trim();
    const maxPages = Number(s.maxPages);
    if (Number.isFinite(maxPages) && maxPages > 0) cfg.maxPages = maxPages;
    return cfg;
  }
  const cfg: Record<string, unknown> = { repo: s.repo.trim() };
  if (s.branch.trim()) cfg.branch = s.branch.trim();
  const paths = s.paths.split(',').map((p) => p.trim()).filter(Boolean);
  if (paths.length) cfg.paths = paths;
  if (s.token.trim()) cfg.token = s.token.trim();
  return cfg;
}

function buildBody(s: FormState) {
  return { name: s.name, type: s.type, config: buildConfig(s), syncIntervalMinutes: Number(s.syncIntervalMinutes) || 0 };
}

function configSummary(s: Source): string {
  if (s.type === 'url') {
    const sitemap = s.config?.sitemapUrl ? ` sitemap=${s.config.sitemapUrl}` : '';
    return `${s.config?.url ?? '-'}${sitemap}`;
  }
  const repo = s.config?.repo ?? '?';
  const branch = s.config?.branch ? `@${s.config.branch}` : '';
  const paths = s.config?.paths?.length ? ` paths=${s.config.paths.join(',')}` : '';
  return `${repo}${branch}${paths}`;
}

const statusVariant: Record<string, 'secondary' | 'default' | 'destructive'> = {
  idle: 'secondary',
  syncing: 'default',
  failed: 'destructive',
};

const intervalLabels: Record<string, string> = {
  '0': '手动同步', '60': '每小时', '360': '每 6 小时', '1440': '每天', '10080': '每周',
};

export default function SourcesPage() {
  const router = useRouter();
  const [list, setList] = useState<Source[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [runsBySource, setRunsBySource] = useState<Record<string, SyncRun[]>>({});
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);

  async function refresh() {
    try { setList(await api<Source[]>('/sources')); }
    catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  useEffect(() => {
    if (!hasToken()) { router.replace('/login'); return; }
    refresh();
    const onWsChange = () => { setEditing(null); setForm(EMPTY); refresh(); };
    window.addEventListener('workspace-changed', onWsChange);
    return () => window.removeEventListener('workspace-changed', onWsChange);
  }, [router]);

  useEffect(() => {
    if (!list.some((s) => s.status === 'syncing')) return;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [list]);

  function openCreate() { setEditing('new'); setForm(EMPTY); }
  function openEdit(s: Source) {
    setEditing(s.id);
    setForm({
      name: s.name, type: s.type,
      url: s.config?.url ?? '', sitemapUrl: s.config?.sitemapUrl ?? '',
      maxPages: String(s.config?.maxPages ?? 50),
      repo: s.config?.repo ?? '', branch: s.config?.branch ?? '',
      paths: (s.config?.paths ?? []).join(', '),
      token: s.config?.token ?? '',
      syncIntervalMinutes: String(s.syncIntervalMinutes ?? 0),
    });
  }
  function cancel() { setEditing(null); setForm(EMPTY); setErr(''); }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const body = buildBody(form);
      if (editing === 'new') await api('/sources', { method: 'POST', json: body });
      else if (editing) await api(`/sources/${editing}`, { method: 'PUT', json: body });
      cancel();
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally { setBusy(false); }
  }

  async function remove(s: Source) {
    if (!confirm(`确定删除数据源「${s.name}」？已同步的文档保留但不再追踪。`)) return;
    setErr('');
    try { await api(`/sources/${s.id}`, { method: 'DELETE' }); await refresh(); }
    catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  async function sync(s: Source) {
    setErr('');
    try { await api(`/sources/${s.id}/sync`, { method: 'POST' }); await refresh(); }
    catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  async function toggleRuns(s: Source) {
    const next = expandedSourceId === s.id ? null : s.id;
    setExpandedSourceId(next);
    if (!next || runsBySource[s.id]) return;
    try {
      const rows = await api<SyncRun[]>(`/sources/${s.id}/sync-runs`);
      setRunsBySource((items) => ({ ...items, [s.id]: rows }));
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">数据源</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            接入外部数据到当前工作区；增量同步，未变化的文档不重复消耗 Embedding 配额
          </p>
        </div>
        {!editing && (
          <Button onClick={openCreate} size="sm">
            <Plus className="mr-1.5 h-4 w-4" />
            新建数据源
          </Button>
        )}
      </div>

      {err && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</p>}

      {editing && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{editing === 'new' ? '新建数据源' : '编辑数据源'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={save} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">名称</label>
                  <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} placeholder="例：项目文档 / Infra README" required />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">类型</label>
                  <select
                    value={form.type}
                    onChange={(e) => setForm({ ...form, type: e.target.value as 'url' | 'github' })}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    disabled={editing !== 'new'}
                  >
                    <option value="url">URL（单网页/PDF/纯文本）</option>
                    <option value="github">GitHub 仓库（Markdown / 文本）</option>
                  </select>
                </div>
              </div>

              {form.type === 'url' && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">URL</label>
                    <Input type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://example.com/docs" required />
                    <p className="text-xs text-muted-foreground">HTML 自动剥标签提主体文本，PDF 调用解析器</p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium">Sitemap URL（可选）</label>
                      <Input type="url" value={form.sitemapUrl} onChange={(e) => setForm({ ...form, sitemapUrl: e.target.value })} placeholder="https://example.com/sitemap.xml" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium">最多页面</label>
                      <Input type="number" min={1} max={200} value={form.maxPages} onChange={(e) => setForm({ ...form, maxPages: e.target.value })} />
                    </div>
                  </div>
                </div>
              )}

              {form.type === 'github' && (
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium">仓库</label>
                      <Input value={form.repo} onChange={(e) => setForm({ ...form, repo: e.target.value })} placeholder="owner/name" required />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium">分支（可选）</label>
                      <Input value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} placeholder="留空使用 default branch" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">路径前缀（逗号分隔，可选）</label>
                    <Input value={form.paths} onChange={(e) => setForm({ ...form, paths: e.target.value })} placeholder="docs/, README.md" />
                    <p className="text-xs text-muted-foreground">仅同步以这些前缀开头的 .md/.txt/.rst/.mdx 文件</p>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">GitHub Token（私有仓必填）</label>
                    <Input type="password" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} placeholder="ghp_xxx" />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-sm font-medium">定时同步</label>
                <select
                  value={form.syncIntervalMinutes}
                  onChange={(e) => setForm({ ...form, syncIntervalMinutes: e.target.value })}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {Object.entries(intervalLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>

              <div className="flex gap-2">
                <Button type="submit" disabled={busy || !form.name.trim()}>
                  {busy ? '保存中…' : '保存'}
                </Button>
                <Button type="button" variant="outline" onClick={cancel}>取消</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead>类型</TableHead>
              <TableHead className="hidden lg:table-cell">配置</TableHead>
              <TableHead>文档</TableHead>
              <TableHead className="hidden sm:table-cell">定时</TableHead>
              <TableHead>状态</TableHead>
              <TableHead className="hidden md:table-cell">最近同步</TableHead>
              <TableHead className="w-[160px]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((s) => (
              <Fragment key={s.id}>
                <TableRow>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-2">
                      {s.type === 'github' ? <GitBranch className="h-4 w-4 text-muted-foreground" /> : <Globe className="h-4 w-4 text-muted-foreground" />}
                      {s.name}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="font-mono text-xs">{s.type}</Badge>
                  </TableCell>
                  <TableCell className="hidden max-w-[200px] truncate text-xs text-muted-foreground lg:table-cell" title={configSummary(s)}>
                    {configSummary(s)}
                  </TableCell>
                  <TableCell>{s._count.documents}</TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground sm:table-cell">
                    {s.syncIntervalMinutes > 0 ? `${s.syncIntervalMinutes} 分钟` : '手动'}
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusVariant[s.status] ?? 'secondary'}>
                      {s.status === 'syncing' && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                      {s.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                    {s.lastSyncedAt ? new Date(s.lastSyncedAt).toLocaleString() : '-'}
                    {s.status === 'failed' && s.lastError && (
                      <p className="mt-1 max-w-[200px] truncate text-destructive" title={s.lastError}>{s.lastError}</p>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => sync(s)} disabled={s.status === 'syncing'} title="立即同步">
                        <RefreshCw className={`h-3.5 w-3.5 ${s.status === 'syncing' ? 'animate-spin' : ''}`} />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => toggleRuns(s)} title="同步日志">
                        {expandedSourceId === s.id ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => openEdit(s)} title="编辑">
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => remove(s)} className="text-destructive hover:text-destructive" title="删除">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
                {expandedSourceId === s.id && (
                  <TableRow className="bg-muted/30 hover:bg-muted/30">
                    <TableCell colSpan={8} className="p-3">
                      <div className="space-y-2">
                        {(runsBySource[s.id] ?? []).map((run) => (
                          <div key={run.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-background p-2.5 text-xs">
                            <Badge variant={run.status === 'failed' ? 'destructive' : run.status === 'completed' ? 'success' : 'secondary'} className="text-[10px]">
                              {run.status}
                            </Badge>
                            <span className="text-muted-foreground">{run.trigger}</span>
                            <span className="text-muted-foreground">{new Date(run.startedAt).toLocaleString()}</span>
                            <span>
                              processed {run.processed} / created {run.created} / updated {run.updated} / skipped {run.skipped} / orphaned {run.orphaned}
                            </span>
                            {run.error && <p className="w-full text-destructive">{run.error}</p>}
                          </div>
                        ))}
                        {(runsBySource[s.id] ?? []).length === 0 && (
                          <p className="py-2 text-center text-xs text-muted-foreground">暂无同步记录</p>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
            {list.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">暂无数据源</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
