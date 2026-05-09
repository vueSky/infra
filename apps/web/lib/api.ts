export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

const TOKEN_KEY = 'infra.token';
const WS_KEY = 'infra.workspaceId';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const tokenStore = {
  get(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    localStorage.setItem(TOKEN_KEY, token);
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(WS_KEY);
  },
};

export const workspaceStore = {
  get(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(WS_KEY);
  },
  set(id: string) {
    localStorage.setItem(WS_KEY, id);
    // 通知所有页面 workspace 变化（同 tab 内）
    window.dispatchEvent(new Event('workspace-changed'));
  },
  clear() {
    localStorage.removeItem(WS_KEY);
  },
};

export function hasToken() {
  return Boolean(tokenStore.get());
}

export function parseApiError(text: string, fallback: string) {
  if (!text) return fallback;
  try {
    const data = JSON.parse(text);
    if (Array.isArray(data.message)) return data.message.join('；');
    if (typeof data.message === 'string') return data.message;
    if (typeof data.error === 'string') return data.error;
  } catch {
    return text;
  }
  return fallback;
}

export async function api<T>(
  path: string,
  init: RequestInit & { json?: any; skipWorkspace?: boolean } = {},
): Promise<T> {
  const { skipWorkspace, json, ...rest } = init;
  const headers = new Headers(rest.headers);
  const token = tokenStore.get();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!skipWorkspace) {
    const wsId = workspaceStore.get();
    if (wsId) headers.set('X-Workspace-Id', wsId);
  }
  if (json !== undefined) {
    headers.set('Content-Type', 'application/json');
    rest.body = JSON.stringify(json);
  }
  const res = await fetch(`${API_BASE}/api${path}`, { ...rest, headers });
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 401) tokenStore.clear();
    throw new ApiError(parseApiError(text, res.statusText), res.status);
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') ?? '';
  return ct.includes('application/json') ? res.json() : ((await res.text()) as any);
}
