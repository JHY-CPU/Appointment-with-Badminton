// 媒体文件服务：内容类型映射 + Range 断点续传（流式读取，避免大视频整文件入内存）
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import path from 'node:path';

const CONTENT_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

interface RangeSpan {
  start: number;
  end: number;
}

/**
 * 解析单段 Range（RFC 7233）：
 * - `bytes=start-end`：常规区间，end 超出文件大小时按规范截断到 size-1；
 * - `bytes=start-`：从 start 到文件末尾；
 * - `bytes=-N`：最后 N 字节（N 大于文件大小时返回整个文件）。
 * 多段/语法非法/起点越界/size 为 0 均返回 null（调用方回 416）。
 */
function parseRange(header: string, size: number): RangeSpan | null {
  if (size <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match) return null; // 多段（含逗号）或非 bytes 单位：不支持，按 416 处理
  const [, startRaw, endRaw] = match;
  if (!startRaw && !endRaw) return null;

  if (!startRaw) {
    // 后缀区间 bytes=-N
    const suffix = Number(endRaw);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(startRaw);
  if (!Number.isSafeInteger(start) || start < 0 || start >= size) return null;
  if (!endRaw) return { start, end: size - 1 }; // 开放区间 bytes=start-
  const rawEnd = Number(endRaw);
  if (!Number.isSafeInteger(rawEnd) || rawEnd < start) return null;
  return { start, end: Math.min(rawEnd, size - 1) };
}

/** Node Readable → Web ReadableStream（Route Handler 的 Response 需要 Web 流） */
function toWebStream(stream: ReturnType<typeof createReadStream>): ReadableStream {
  return Readable.toWeb(stream) as unknown as ReadableStream;
}

function notFoundResponse(): Response {
  return new Response(JSON.stringify({ ok: false, error: '文件不存在' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** 返回媒体文件响应（带 Range 断点续传）。调用方需先完成鉴权与路径校验。 */
export async function serveMediaFile(full: string, req: Request): Promise<Response> {
  let size: number;
  try {
    const info = await stat(full);
    if (!info.isFile()) return notFoundResponse();
    size = info.size;
  } catch {
    // 文件不存在 / 无权限 / stat 失败：统一 404，不向调用方抛 500
    return notFoundResponse();
  }

  const ext = path.extname(full).toLowerCase();
  const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';
  const baseHeaders: Record<string, string> = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
  };

  const rangeHeader = req.headers.get('range');
  if (!rangeHeader) {
    return new Response(size > 0 ? toWebStream(createReadStream(full)) : null, {
      headers: { ...baseHeaders, 'Content-Length': String(size) },
    });
  }

  const span = parseRange(rangeHeader, size);
  if (!span) {
    return new Response(null, {
      status: 416,
      headers: { ...baseHeaders, 'Content-Range': `bytes */${size}` },
    });
  }

  const { start, end } = span;
  return new Response(toWebStream(createReadStream(full, { start, end })), {
    status: 206,
    headers: {
      ...baseHeaders,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
    },
  });
}
