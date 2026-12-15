import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { serveMediaFile } from '@/lib/media-serve';
import { MEDIA_DIR } from '@/lib/ai';

type Params = { params: Promise<{ path: string[] }> };


/** 媒体流（视频片段/集锦/图片/结果 JSON）：防路径穿越 + 归属鉴权 + Range 断点续传 */
export async function GET(req: Request, { params }: Params) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const { path: parts } = await params;
  const rel = parts.join('/');

  const base = path.resolve(MEDIA_DIR);
  const full = path.resolve(base, rel);
  if (!full.startsWith(base + path.sep)) return fail('非法路径', 403);

  // ---- 归属鉴权 ----
  if (parts[0] === 'dm') {
    // 私聊图片：/api/media/dm/{msgId}，实际文件名存于消息 content，仅收发双方
    const msgId = parts[1];
    if (!msgId) return fail('非法路径', 403);
    const msg = await db.directMessage.findUnique({
      where: { id: msgId },
      select: { senderId: true, receiverId: true, content: true },
    });
    if (!msg) return fail('文件不存在', 404);
    if (msg.senderId !== user.id && msg.receiverId !== user.id) {
      return fail('无权限访问该媒体', 403);
    }
    // content 即存储文件名（{msgId}{ext}），禁止分隔符防穿越
    if (msg.content.includes('/') || msg.content.includes('\\') || msg.content.includes('..')) {
      return fail('非法路径', 403);
    }
    return serveMediaFile(path.join(base, 'dm', msg.content), req);
  }

  const taskId =
    parts[0] === 'uploads'
      ? path.basename(parts[1] ?? '').replace(/\.[^.]+$/, '')
      : parts[0];
  if (!taskId) return fail('非法路径', 403);
  const task = await db.analysisTask.findUnique({
    where: { id: taskId },
    select: { userId: true, tournamentId: true },
  });
  if (!task) return fail('文件不存在', 404);
  const isOwnerOrAdmin = task.userId === user.id || user.role === 'ADMIN';
  // 绑定了赛事的分析 = 公开分享意图（赛事详情页可见）
  if (!isOwnerOrAdmin && !task.tournamentId) {
    return fail('无权限访问该媒体', 403);
  }

  if (!existsSync(full) || !statSync(full).isFile()) return fail('文件不存在', 404);
  return serveMediaFile(full, req);
}
