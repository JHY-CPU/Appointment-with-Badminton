import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { ok, fail, rejectLargeBody, withBodyLimit, readFormData } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { isFriend } from '@/lib/social';
import { rateLimit } from '@/lib/ratelimit';
import { publishDm } from '@/lib/chat-events';
import { notify } from '@/lib/notify';
import { MEDIA_DIR } from '@/lib/ai';

type Params = { params: Promise<{ userId: string }> };

const MAX_SIZE = 5 * 1024 * 1024; // 5MB
// multipart 边界与表单字段占用余量
const MAX_BODY_SIZE = MAX_SIZE + 1024 * 1024;
const ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

/** 发送图片消息（≤5MB，存入媒体目录，仅收发双方可见） */
async function __POST(req: Request, { params }: Params) {
  const { userId: other } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (other === user.id) return fail('不能给自己发消息');
  if (!(await isFriend(user.id, other))) return fail('仅好友之间可以私聊', 403);
  if (!rateLimit(`dmimg:${user.id}`, 10, 60000)) {
    return fail('图片发送过于频繁，请稍后再试', 429);
  }

  const tooLarge = rejectLargeBody(req, MAX_BODY_SIZE);
  if (tooLarge) return tooLarge;

  let form: FormData;
  try {
    form = await readFormData(req, MAX_BODY_SIZE);
  } catch {
    return fail('请求格式错误');
  }
  const file = form.get('file');
  if (!(file instanceof File)) return fail('请选择图片文件');

  const ext = path.extname(file.name).toLowerCase() || '.png';
  if (!ALLOWED_EXT.includes(ext)) return fail('仅支持 jpg / png / webp / gif 格式');
  if (file.size > MAX_SIZE) return fail('图片不能超过 5MB');
  if (file.size === 0) return fail('文件为空');

  const msg = await db.directMessage.create({
    // content 先置空，落盘后更新为实际文件名（{msgId}{ext}），媒体路由据此取文件
    data: { senderId: user.id, receiverId: other, type: 'image', content: '' },
  });

  const dmDir = path.join(MEDIA_DIR, 'dm');
  await mkdir(dmDir, { recursive: true });
  const savePath = path.join(dmDir, `${msg.id}${ext}`);

  try {
    await pipeline(
      Readable.fromWeb(file.stream() as unknown as NodeWebReadableStream),
      createWriteStream(savePath),
    );
    await db.directMessage.update({
      where: { id: msg.id },
      data: { content: `${msg.id}${ext}` },
    });
  } catch {
    await db.directMessage.delete({ where: { id: msg.id } }).catch(() => {});
    return fail('图片保存失败，请重试');
  }

  const dto = {
    id: msg.id,
    type: 'image' as const,
    content: msg.content,
    meetupId: null,
    createdAt: msg.createdAt.toISOString(),
  };
  publishDm({ senderId: user.id, receiverId: other, message: dto });

  await notify({
    userId: other,
    type: 'DM_NEW',
    title: '收到图片消息',
    body: `${user.name} 发来一张图片`,
    link: `/chat/${user.id}`,
    dedupeKey: `dm-${msg.id}`,
  });

  return ok({ id: msg.id, image: `/api/media/dm/${msg.id}${ext}` }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
