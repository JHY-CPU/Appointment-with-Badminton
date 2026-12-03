import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { FORUM_CATEGORIES } from '@/lib/labels';
import { rateLimit } from '@/lib/ratelimit';

/** 帖子列表（置顶优先，按最近活跃排序） */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const category = url.searchParams.get('category');
  const posts = await db.post.findMany({
    where: category && FORUM_CATEGORIES.includes(category as never) ? { category } : {},
    include: { author: { select: { id: true, name: true } } },
    orderBy: [{ pinned: 'desc' }, { lastActivityAt: 'desc' }],
    take: 50,
  });
  return ok(
    posts.map((p) => ({
      id: p.id,
      title: p.title,
      category: p.category,
      pinned: p.pinned,
      authorName: p.author.name,
      authorId: p.authorId,
      replyCount: p.replyCount,
      lastActivityAt: p.lastActivityAt.toISOString(),
      createdAt: p.createdAt.toISOString(),
    })),
  );
}

/** 发帖 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 每用户每分钟最多 5 帖，防灌水刷屏
  if (!rateLimit(`forum:post:${user.id}`, 5, 60 * 1000)) {
    return fail('发帖过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const title = String(body.title ?? '').trim();
  const content = String(body.content ?? '').trim();
  const category = FORUM_CATEGORIES.includes(String(body.category) as never)
    ? String(body.category)
    : '闲聊';

  if (!title || title.length > 80) return fail('标题需为 1-80 字');
  if (!content || content.length > 5000) return fail('内容需为 1-5000 字');

  const post = await db.post.create({
    data: { title, content, category, authorId: user.id },
  });
  return ok({ id: post.id }, 201);
}
