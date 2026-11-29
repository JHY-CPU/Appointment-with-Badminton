// 媒体文件服务：内容类型映射 + Range 断点续传
import { statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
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

/** 返回媒体文件响应（带 Range 断点续传）。调用方需先完成鉴权与路径校验。 */
export async function serveMediaFile(full: string, req: Request): Promise<Response> {
  const size = statSync(full).size;
  const ext = path.extname(full).toLowerCase();
  const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';
  const baseHeaders: Record<string, string> = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
  };

  const range = req.headers.get('range');
  if (range) {
    // Range 解析（避免 parseInt/正则组合）：bytes=start-end
    const spec = range.replace('bytes=', '').trim();
    const dash = spec.indexOf('-');
    const start = Number(dash > 0 ? spec.slice(0, dash) : 0) || 0;
    const endRaw = dash >= 0 ? spec.slice(dash + 1) : '';
    const end = endRaw ? Number(endRaw) : size - 1;
    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start < 0 ||
      start > end ||
      end >= size
    ) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    const buf = await readFile(full);
    return new Response(buf.subarray(start, end + 1), {
      status: 206,
      headers: {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': String(end - start + 1),
      },
    });
  }

  const buf = await readFile(full);
  return new Response(buf, {
    headers: { ...baseHeaders, 'Content-Length': String(size) },
  });
}
