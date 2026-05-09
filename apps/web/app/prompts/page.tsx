'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Pencil, Trash2, FileText } from 'lucide-react';
import { ApiError, api, hasToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface PromptTpl {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  ownerId: string;
  owner: { id: string; email: string; nickname: string };
  createdAt: string;
  updatedAt: string;
}

interface Me { id: string; email: string; }

const EMPTY = { name: '', description: '', systemPrompt: '' };

export default function PromptsPage() {
  const router = useRouter();
  const [list, setList] = useState<PromptTpl[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function refresh() {
    try {
      const [tpls, meData] = await Promise.all([
        api<PromptTpl[]>('/prompts'),
        api<Me>('/auth/me', { skipWorkspace: true }),
      ]);
      setList(tpls);
      setMe(meData);
    } catch (e: any) {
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

  function openCreate() { setEditing('new'); setForm(EMPTY); }
  function openEdit(tpl: PromptTpl) {
    setEditing(tpl.id);
    setForm({ name: tpl.name, description: tpl.description, systemPrompt: tpl.systemPrompt });
  }
  function cancel() { setEditing(null); setForm(EMPTY); setErr(''); }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.systemPrompt.trim()) return;
    setBusy(true); setErr('');
    try {
      if (editing === 'new') await api('/prompts', { method: 'POST', json: form });
      else if (editing) await api(`/prompts/${editing}`, { method: 'PUT', json: form });
      cancel();
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally { setBusy(false); }
  }

  async function remove(tpl: PromptTpl) {
    if (!confirm(`确定删除模板「${tpl.name}」？`)) return;
    setErr('');
    try {
      await api(`/prompts/${tpl.id}`, { method: 'DELETE' });
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Prompt 模板</h2>
          <p className="mt-1 text-sm text-muted-foreground">管理 System Prompt，在对话中快速切换角色</p>
        </div>
        {!editing && (
          <Button onClick={openCreate} size="sm">
            <Plus className="mr-1.5 h-4 w-4" />
            新建模板
          </Button>
        )}
      </div>

      {err && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</p>}

      {editing && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{editing === 'new' ? '新建模板' : '编辑模板'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={save} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">名称</label>
                  <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={40} placeholder="如：中文老师 / 代码审查员" required />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">说明（可选）</label>
                  <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={200} placeholder="给团队成员看的简短说明" />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">System Prompt</label>
                <textarea
                  value={form.systemPrompt}
                  onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
                  rows={8}
                  maxLength={8000}
                  placeholder={'例如：\n你是一名严格的资深前端代码审查员。\n收到用户的代码后，按以下结构输出：\n1. 整体评价（一句话）\n2. 问题清单（按严重度排序）\n3. 重构建议（带代码示例）'}
                  className="flex w-full resize-y rounded-md border border-input bg-background px-3 py-2 font-mono text-sm leading-relaxed ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  required
                />
                <p className="text-xs text-muted-foreground">{form.systemPrompt.length} / 8000 字符</p>
              </div>
              <div className="flex gap-2">
                <Button type="submit" disabled={busy || !form.name.trim() || !form.systemPrompt.trim()}>
                  {busy ? '保存中…' : '保存'}
                </Button>
                <Button type="button" variant="outline" onClick={cancel}>取消</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {list.map((tpl) => (
          <Card key={tpl.id} className="group">
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle className="text-sm">{tpl.name}</CardTitle>
                    {tpl.description && <CardDescription className="mt-0.5">{tpl.description}</CardDescription>}
                  </div>
                </div>
                <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                  <Button variant="ghost" size="sm" onClick={() => openEdit(tpl)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => remove(tpl)} className="text-destructive hover:text-destructive">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-mono text-xs leading-relaxed text-muted-foreground">
                {tpl.systemPrompt}
              </pre>
              <p className="mt-2 text-xs text-muted-foreground">
                创建者：{tpl.owner.email}
              </p>
            </CardContent>
          </Card>
        ))}
        {list.length === 0 && !editing && (
          <Card className="col-span-2 border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <FileText className="h-10 w-10 text-muted-foreground/50" />
              <p className="mt-3 text-sm text-muted-foreground">暂无模板，点击右上角"新建模板"开始</p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
