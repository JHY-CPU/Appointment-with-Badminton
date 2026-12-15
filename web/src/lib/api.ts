import { NextResponse } from 'next/server';

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

function tooLargeResponse(): NextResponse {
  return NextResponse.json({ ok: false, error: '请求体过大' }, { status: 413 });
}

/**
 * 请求体大小预检（提交给 Route Handler 解析前先挡掉超大请求，避免 JSON/formData
 * 把整包读进内存）。只依据 Content-Length：缺失时放行（如 chunked 请求），
 * 由 readJson / readFormData 的流式字节计数兜底。
 *
 * @returns 超限时返回 413 NextResponse；未超限/无法判断时返回 null（调用方继续处理）。
 */
export function rejectLargeBody(req: Request, maxBytes: number): NextResponse | null {
  const raw = req.headers.get('content-length');
  if (!raw) return null;
  const length = Number(raw);
  if (!Number.isFinite(length) || length < 0) return null;
  if (length <= maxBytes) return null;
  return tooLargeResponse();
}

/** 常用请求体上限：默认 JSON 写接口 1MB */
export const MAX_JSON_BODY_BYTES = 1024 * 1024;

/** 流式读取请求体时超过上限 */
export class BodyTooLargeError extends Error {
  constructor() {
    super('请求体过大');
    this.name = 'BodyTooLargeError';
  }
}

/**
 * 给请求体套一层字节计数：超过 maxBytes 立即中止读取。
 * chunked 请求没有 Content-Length，rejectLargeBody 的预检对它无效，只能靠这里兜底。
 */
function limitedBody(
  req: Request,
  maxBytes: number,
): { stream: ReadableStream<Uint8Array>; overflowed: () => boolean } | null {
  if (!req.body) return null;
  const reader = req.body.getReader();
  const state = { received: 0, overflowed: false };
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      state.received += value.byteLength;
      if (state.received > maxBytes) {
        state.overflowed = true;
        await reader.cancel().catch(() => {});
        controller.error(new BodyTooLargeError());
        return;
      }
      controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { stream, overflowed: () => state.overflowed };
}

/** 解析 JSON 请求体（流式字节计数，默认 1MB）。非法 JSON 回退为 {}。超限抛 BodyTooLargeError。 */
export async function readJson(req: Request, maxBytes = MAX_JSON_BODY_BYTES): Promise<Record<string, unknown>> {
  const body = limitedBody(req, maxBytes);
  if (!body) return {};
  let text: string;
  try {
    text = await new Response(body.stream).text();
  } catch (e) {
    if (body.overflowed() || e instanceof BodyTooLargeError) throw new BodyTooLargeError();
    throw e;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** 解析 multipart 表单（流式字节计数）。超限抛 BodyTooLargeError。 */
export async function readFormData(req: Request, maxBytes: number): Promise<FormData> {
  const body = limitedBody(req, maxBytes);
  if (!body) return new FormData();
  try {
    return await new Response(body.stream, {
      headers: { 'content-type': req.headers.get('content-type') ?? '' },
    }).formData();
  } catch (e) {
    if (body.overflowed() || e instanceof BodyTooLargeError) throw new BodyTooLargeError();
    throw e;
  }
}

/**
 * 包装 Route Handler：读取请求体时超限 → 统一返回 413，而不是抛 500。
 * 用法：`async function __POST(req) {...}` + `export const POST = withBodyLimit(__POST);`
 */
export function withBodyLimit<Req extends Request, Ctx>(handler: (req: Req, ctx: Ctx) => Promise<Response>) {
  return async (req: Req, ctx: Ctx): Promise<Response> => {
    try {
      return await handler(req, ctx);
    } catch (e) {
      if (e instanceof BodyTooLargeError) return tooLargeResponse();
      throw e;
    }
  };
}
