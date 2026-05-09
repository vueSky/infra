'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Search,
  X,
  Send,
  Square,
  RotateCcw,
  Trash2,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { ApiError, api, API_BASE, hasToken, parseApiError, tokenStore, workspaceStore } from '@/lib/api';
import { Markdown } from '@/components/markdown';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

interface ServerMsg { role: 'system' | 'user' | 'assistant'; content: string }
interface CitationItem { chunkId: string; documentId: string; filename: string; score: number; content: string }
interface Msg {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: CitationItem[];
  agentEvents?: AgentTraceItem[];
}
interface Conversation { id: string; title: string; createdAt: string }
interface PromptTpl { id: string; name: string; description: string }
interface SearchHit {
  conversationId: string; conversationTitle: string; messageId: string | null;
  role: 'user' | 'assistant' | null; snippet: string | null;
  matchSource: 'title' | 'message'; matchedAt: string;
}
interface AgentTraceItem {
  type: 'tool_call' | 'tool_result' | 'approval_required';
  label: string; content?: string; isError?: boolean;
  approvalId?: string; status?: 'pending' | 'running' | 'done' | 'failed';
}

function Highlight({ text, needle }: { text: string; needle: string }) {
  const n = needle.trim();
  if (!n) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(n.toLowerCase());
  if (idx < 0) return <>{text}</>;
  return <>{text.slice(0, idx)}<mark className="rounded bg-amber-200/80 px-0.5">{text.slice(idx, idx + n.length)}</mark>{text.slice(idx + n.length)}</>;
}

export default function ChatPage() {
  const router = useRouter();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [useRag, setUseRag] = useState(false);
  const [useAgent, setUseAgent] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [prompts, setPrompts] = useState<PromptTpl[]>([]);
  const [selectedPromptId, setSelectedPromptId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [err, setErr] = useState('');
  const [highlightMessageId, setHighlightMessageId] = useState<string | null>(null);
  const [citationsExpanded, setCitationsExpanded] = useState<Record<number, boolean>>({});
  const bottomRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => { abortRef.current?.abort() }, []);

  async function refreshConversations() {
    const data = await api<Conversation[]>('/chat/conversations');
    setConversations(Array.isArray(data) ? data : []);
  }
  async function refreshPrompts() {
    try { setPrompts(await api<PromptTpl[]>('/prompts')); } catch { setPrompts([]); }
  }

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) { setSearchHits([]); setSearching(false); return; }
    const ctl = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await api<SearchHit[]>(`/chat/search?q=${encodeURIComponent(q)}`, { signal: ctl.signal });
        if (!ctl.signal.aborted) setSearchHits(Array.isArray(data) ? data : []);
      } catch (e: any) {
        if (e?.name === 'AbortError') return;
        if (e instanceof ApiError && e.status === 401) router.replace('/login');
      } finally { if (!ctl.signal.aborted) setSearching(false); }
    }, 300);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [searchQuery, router]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages]);
  useEffect(() => {
    if (!highlightMessageId) return;
    const t = setTimeout(() => setHighlightMessageId(null), 3000);
    return () => clearTimeout(t);
  }, [highlightMessageId]);

  useEffect(() => {
    if (!hasToken()) { router.replace('/login'); return; }
    const load = () => {
      refreshConversations().catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace('/login');
        else setErr(e.message);
      });
      refreshPrompts();
    };
    load();
    const onWsChange = () => { setConversationId(null); setMessages([]); setSelectedPromptId(''); load(); };
    window.addEventListener('workspace-changed', onWsChange);
    return () => window.removeEventListener('workspace-changed', onWsChange);
  }, [router]);

  async function openConversation(id: string, highlightMsgId?: string | null) {
    if (loading) return;
    setErr(''); setConversationId(id); setHighlightMessageId(highlightMsgId ?? null);
    try {
      const rows = await api<Array<Msg & { id: string }>>(`/chat/conversations/${id}/messages`);
      setMessages(rows.map((row) => ({ id: row.id, role: row.role as Msg['role'], content: row.content })));
      if (highlightMsgId) {
        setTimeout(() => {
          document.querySelector<HTMLElement>(`[data-message-id="${highlightMsgId}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
      }
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  function startNew() { if (loading) return; setConversationId(null); setMessages([]); setSelectedPromptId(''); setErr(''); }

  async function removeConversation(id: string) {
    if (loading || !confirm('确定删除该会话？')) return;
    setErr('');
    try {
      await api(`/chat/conversations/${id}`, { method: 'DELETE' });
      setConversations((items) => items.filter((item) => item.id !== id));
      if (conversationId === id) startNew();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  function stop() { abortRef.current?.abort(); }
  function regenerate() { if (!loading && conversationId) send({ regenerate: true }); }

  async function executeApproval(approvalId: string) {
    if (approvingId) return;
    setApprovingId(approvalId); setErr('');
    updateApprovalTrace(approvalId, { status: 'running' });
    try {
      const result = await api<{ name: string; content: string }>(`/agents/approvals/${approvalId}/execute`, { method: 'POST' });
      updateApprovalTrace(approvalId, { status: 'done', label: `${result.name} 已执行`, content: result.content });
    } catch (e: any) {
      updateApprovalTrace(approvalId, { status: 'failed', isError: true, content: e.message });
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally { setApprovingId(null); }
  }

  function updateApprovalTrace(approvalId: string, patch: Partial<AgentTraceItem>) {
    setMessages((items) => items.map((m) => ({
      ...m, agentEvents: m.agentEvents?.map((ev) => ev.approvalId === approvalId ? { ...ev, ...patch } : ev),
    })));
  }

  async function send(opts: { regenerate?: boolean } = {}) {
    if (loading) return;
    const isRegen = !!opts.regenerate;
    const token = tokenStore.get();
    const wsId = workspaceStore.get();
    if (!token) { router.replace('/login'); return; }
    if (!wsId) { setErr('请先选择工作区'); return; }
    if (!isRegen && !input.trim()) return;
    if (isRegen && !conversationId) return;

    const userContent = isRegen ? '' : input;
    if (isRegen) {
      setMessages((items) => {
        const copy = [...items];
        for (let i = copy.length - 1; i >= 0; i--) {
          if (copy[i].role === 'assistant') { copy[i] = { role: 'assistant', content: '' }; return copy; }
        }
        return [...copy, { role: 'assistant', content: '' }];
      });
    } else {
      setMessages((items) => [...items, { role: 'user', content: userContent }, { role: 'assistant', content: '', agentEvents: [] }]);
      setInput('');
    }
    setLoading(true); setErr('');

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    let nextConversationId = conversationId;
    let receivedAnyDelta = false;
    let streamDone = false;

    try {
      const res = await fetch(`${API_BASE}/api/chat/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Workspace-Id': wsId },
        body: JSON.stringify({
          conversationId, content: userContent || ' ', useRag, regenerate: isRegen, useAgent,
          promptTemplateId: !isRegen && !conversationId && selectedPromptId ? selectedPromptId : undefined,
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const message = parseApiError(await res.text(), res.statusText);
        if (res.status === 401) tokenStore.clear();
        throw new ApiError(message, res.status);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith(':') || !line.startsWith('data:')) continue;
          const payload = JSON.parse(line.slice(5).trim());
          if (payload.type === 'meta') {
            nextConversationId = payload.data.conversationId;
            setConversationId(nextConversationId);
            if (payload.data.citations?.length) {
              setMessages((items) => { const c = [...items]; c[c.length - 1] = { ...c[c.length - 1], citations: payload.data.citations }; return c; });
            }
          } else if (payload.type === 'delta') {
            receivedAnyDelta = true;
            setMessages((items) => { const c = [...items]; c[c.length - 1] = { ...c[c.length - 1], content: c[c.length - 1].content + payload.data }; return c; });
          } else if (payload.type === 'tool_call') {
            setMessages((items) => { const c = [...items]; const l = c[c.length - 1]; c[c.length - 1] = { ...l, agentEvents: [...(l.agentEvents ?? []), { type: 'tool_call', label: `调用 ${payload.data.name}`, content: JSON.stringify(payload.data.arguments ?? {}) }] }; return c; });
          } else if (payload.type === 'tool_result') {
            if (payload.data.approvalRequired) continue;
            setMessages((items) => { const c = [...items]; const l = c[c.length - 1]; c[c.length - 1] = { ...l, agentEvents: [...(l.agentEvents ?? []), { type: 'tool_result', label: `${payload.data.name} 返回`, content: payload.data.content, isError: !!payload.data.isError }] }; return c; });
          } else if (payload.type === 'approval_required') {
            setMessages((items) => { const c = [...items]; const l = c[c.length - 1]; c[c.length - 1] = { ...l, agentEvents: [...(l.agentEvents ?? []), { type: 'approval_required', label: `待确认 ${payload.data.name}`, content: JSON.stringify(payload.data.arguments ?? {}), approvalId: payload.data.approvalId, status: 'pending' }] }; return c; });
          } else if (payload.type === 'done') { streamDone = true; }
          else if (payload.type === 'error') { throw new Error(payload.data); }
        }
      }
      if (!conversationId && nextConversationId) await refreshConversations();
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      if (e instanceof ApiError && e.status === 401) { router.replace('/login'); return; }
      if (receivedAnyDelta && !streamDone && nextConversationId) {
        try {
          const history = await api<ServerMsg[]>(`/chat/conversations/${nextConversationId}/messages`);
          const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant');
          if (lastAssistant?.content) {
            setMessages((items) => { const c = [...items]; c[c.length - 1] = { ...c[c.length - 1], content: lastAssistant.content }; return c; });
            setErr('网络中断，已从服务端恢复完整答复'); return;
          }
        } catch {}
      }
      setErr(e.message);
      setMessages((items) => { const c = [...items]; c[c.length - 1] = { role: 'assistant', content: `错误：${e.message}` }; return c; });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
    }
  }

  const autoResize = (el: HTMLTextAreaElement) => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 200) + 'px'; };

  return (
    <div className="grid h-[calc(100dvh-theme(spacing.14)-theme(spacing.14))] min-h-[480px] gap-0 md:grid-cols-[240px_1fr]">
      {/* 会话列表 */}
      <aside className="hidden flex-col border-r md:flex">
        <div className="space-y-2 border-b p-3">
          <Button onClick={startNew} size="sm" className="w-full gap-2">
            <Plus className="h-4 w-4" /> 新对话
          </Button>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索..."
              className="h-8 pl-8 text-xs"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        <ScrollArea className="flex-1">
          <div className="space-y-0.5 p-2">
            {searchQuery.trim() ? (
              <>
                <p className="px-2 py-1 text-[11px] text-muted-foreground">{searching ? '搜索中...' : `${searchHits.length} 条结果`}</p>
                {searchHits.map((hit, i) => (
                  <button key={`${hit.conversationId}-${hit.messageId ?? 'title'}-${i}`} onClick={() => openConversation(hit.conversationId, hit.messageId)}
                    className="block w-full rounded-md px-2 py-2 text-left text-xs hover:bg-accent">
                    <div className="flex items-center gap-1 font-medium text-foreground">
                      <span className="truncate"><Highlight text={hit.conversationTitle} needle={searchQuery} /></span>
                      {hit.matchSource === 'title' && <Badge variant="warning" className="ml-auto text-[10px]">标题</Badge>}
                      {hit.role && <Badge variant="secondary" className="ml-auto text-[10px]">{hit.role === 'user' ? '提问' : '回答'}</Badge>}
                    </div>
                    {hit.snippet && <div className="mt-0.5 line-clamp-2 text-muted-foreground"><Highlight text={hit.snippet} needle={searchQuery} /></div>}
                  </button>
                ))}
              </>
            ) : (
              conversations.map((item) => (
                <div key={item.id} className={cn('group flex rounded-md hover:bg-accent', conversationId === item.id && 'bg-primary/10 text-primary')}>
                  <button onClick={() => openConversation(item.id)} className="min-w-0 flex-1 px-2 py-2 text-left">
                    <div className="truncate text-sm">{item.title}</div>
                    <div className="text-[11px] text-muted-foreground">{new Date(item.createdAt).toLocaleDateString()}</div>
                  </button>
                  <button onClick={() => removeConversation(item.id)}
                    className="px-1.5 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100" title="删除">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
            {!searchQuery.trim() && conversations.length === 0 && (
              <p className="p-4 text-center text-xs text-muted-foreground">暂无历史会话</p>
            )}
          </div>
        </ScrollArea>
      </aside>

      {/* 聊天区 */}
      <div className="flex min-h-0 flex-col">
        {err && <div className="mx-4 mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{err}</div>}

        {/* 消息列表 */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          {messages.length === 0 && (
            <div className="flex h-full items-center justify-center">
              <p className="text-muted-foreground">开始一个新对话...</p>
            </div>
          )}
          <div className="mx-auto max-w-3xl space-y-6">
            {messages.map((msg, i) => {
              const isUser = msg.role === 'user';
              const isLastAssistant = !isUser && i === messages.length - 1;
              const showRegenerate = isLastAssistant && !loading && !!msg.content && !!conversationId;
              const isHighlighted = msg.id && msg.id === highlightMessageId;
              const hasCitations = msg.citations && msg.citations.length > 0;
              const expanded = citationsExpanded[i];

              return (
                <div key={msg.id ?? i} data-message-id={msg.id} className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
                  <div className={cn(
                    'max-w-[85%] rounded-2xl px-4 py-3 text-sm transition-shadow md:max-w-[75%]',
                    isUser ? 'bg-primary text-primary-foreground' : 'bg-muted',
                    isHighlighted && 'ring-2 ring-amber-400 ring-offset-2',
                  )}>
                    {isUser ? (
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    ) : msg.content ? (
                      <Markdown text={msg.content} citations={msg.citations} />
                    ) : (
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-primary" />
                        思考中...
                      </div>
                    )}

                    {hasCitations && (
                      <div className="mt-3 border-t border-border/50 pt-2">
                        <button onClick={() => setCitationsExpanded((s) => ({ ...s, [i]: !expanded }))}
                          className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
                          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                          {msg.citations!.length} 个来源
                        </button>
                        {expanded && (
                          <div className="mt-2 space-y-1.5">
                            {msg.citations!.map((c, ci) => (
                              <div key={c.chunkId} className="flex items-center gap-1.5 text-xs">
                                <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">{ci + 1}</span>
                                <button onClick={() => window.open(`/knowledge?doc=${c.documentId}&chunk=${c.chunkId}`, '_blank')}
                                  className="truncate text-primary hover:underline">{c.filename}</button>
                                <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">{(c.score * 100).toFixed(0)}%</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {msg.agentEvents && msg.agentEvents.length > 0 && (
                      <div className="mt-3 space-y-1.5 border-t border-border/50 pt-2 text-xs">
                        <span className="font-medium text-muted-foreground">执行轨迹</span>
                        {msg.agentEvents.map((ev, ei) => (
                          <div key={`${ev.type}-${ei}`} className="rounded-md bg-background/80 px-2 py-1.5">
                            <div className={ev.isError ? 'text-destructive' : 'text-muted-foreground'}>{ev.label}</div>
                            {ev.content && <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-[11px] text-muted-foreground">{ev.content}</pre>}
                            {ev.type === 'approval_required' && ev.approvalId && (
                              <div className="mt-2 flex justify-end">
                                <Button size="sm" variant={ev.status === 'done' ? 'outline' : 'default'}
                                  onClick={() => executeApproval(ev.approvalId!)}
                                  disabled={ev.status !== 'pending' || approvingId === ev.approvalId}
                                  className="h-7 text-xs">
                                  {ev.status === 'running' ? '执行中' : ev.status === 'done' ? '已执行' : ev.status === 'failed' ? '失败' : '确认执行'}
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {showRegenerate && (
                      <div className="mt-2 flex justify-end">
                        <Button variant="ghost" size="sm" onClick={regenerate} className="h-7 gap-1 text-xs text-muted-foreground">
                          <RotateCcw className="h-3 w-3" /> 重新生成
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* 输入区 */}
        <div className="border-t bg-card px-4 py-3">
          <div className="mx-auto max-w-3xl space-y-3">
            {!conversationId && messages.length === 0 && prompts.length > 0 && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">模板：</span>
                <select value={selectedPromptId} onChange={(e) => setSelectedPromptId(e.target.value)}
                  className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1 text-xs">
                  <option value="">默认助手</option>
                  {prompts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            )}
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={useRag} onChange={(e) => setUseRag(e.target.checked)} className="rounded" />
                RAG
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={useAgent} onChange={(e) => setUseAgent(e.target.checked)} className="rounded" />
                Agent
              </label>
            </div>
            <div className="flex items-end gap-2">
              <div className="relative flex-1">
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => { setInput(e.target.value); autoResize(e.target); }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                  rows={1}
                  className="w-full resize-none rounded-xl border border-input bg-background px-4 py-3 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="输入消息... (Enter 发送)"
                  style={{ minHeight: 44, maxHeight: 200 }}
                />
              </div>
              {loading ? (
                <Button onClick={stop} variant="destructive" size="icon" className="h-11 w-11 shrink-0 rounded-xl">
                  <Square className="h-4 w-4" />
                </Button>
              ) : (
                <Button onClick={() => send()} size="icon" className="h-11 w-11 shrink-0 rounded-xl" disabled={!input.trim()}>
                  <Send className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
