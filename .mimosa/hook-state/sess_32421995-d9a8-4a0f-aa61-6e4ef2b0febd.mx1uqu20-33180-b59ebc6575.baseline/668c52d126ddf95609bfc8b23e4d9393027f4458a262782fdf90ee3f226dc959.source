'use client';

/** 客户端 API 封装：统一解析 { ok, data } / { ok, error } 响应 */
export async function api<T = unknown>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    ...options,
  });
  const json = (await res.json().catch(() => ({ ok: false, error: '网络错误' }))) as {
    ok: boolean;
    data?: T;
    error?: string;
  };
  if (!json.ok) throw new Error(json.error || '请求失败');
  return json.data as T;
}
