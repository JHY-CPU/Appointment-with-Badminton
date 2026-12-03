import { NextResponse } from 'next/server';

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

/**
 * 请求体大小预检（提交给 Route Handler 解析前先挡掉超大请求，避免 JSON/formData
 * 把整包读进内存）。只依据 Content-Length：缺失时放行（如 chunked 请求由下游自行约束）。
 *
 * @returns 超限时返回 413 NextResponse；未超限/无法判断时返回 null（调用方继续处理）。
 */
export function rejectLargeBody(req: Request, maxBytes: number): NextResponse | null {
  const raw = req.headers.get('content-length');
  if (!raw) return null;
  const length = Number(raw);
  if (!Number.isFinite(length) || length < 0) return null;
  if (length <= maxBytes) return null;
  return NextResponse.json({ ok: false, error: '请求体过大' }, { status: 413 });
}

/** 常用请求体上限：默认 JSON 写接口 1MB */
export const MAX_JSON_BODY_BYTES = 1024 * 1024;
