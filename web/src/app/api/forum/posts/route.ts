import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { FORUM_CATEGORIES } from '@/lib/labels';
import { rateLimit } from '@/lib/ratelimit';

const PAGE_SIZE = 30;

/** 帖子列表（置顶优先，按最近活跃排序；?page= 分页） */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const category = url.searchParams.get('category');
  // 分页：以前固定只返回最新 50 条，更早的帖子没有入口
  const page = Math.max(1, Math.floor(Number(url.searchParams.get('page') ?? 1)) || 1);
  const where = category && FORUM_CATEGORIES.includes(category as never) ? { category } : {};
  const total = await db.post.count({ where });
  // 置顶帖只在第 1 页出现；后面的页码从非置顶帖里取，跳过第 1 页已经显示过的条数
  const pinnedCount = page > 1 ? await db.post.count({ where: { ...where, pinned: true } }) : 0;
  const posts = await db.post.findMany({
    where: page > 1 ? { ...where, pinned: false } : where,
    include: { author: { select: { id: true, name: true } } },
    orderBy: [{ pinned: 'desc' }, { lastActivityAt: 'desc' }],
    skip: page > 1 ? Math.max(0, (page - 1) * PAGE_SIZE - pinnedCount) : 0,
    take: PAGE_SIZE,
  });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return ok({
    page,
    totalPages,
    total,
    posts: posts.map((p) => ({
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
  });
}

/** 发帖 */
async function __POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 每用户每分钟最多 5 帖，防灌水刷屏
  if (!rateLimit(`forum:post:${user.id}`, 5, 60 * 1000)) {
    return fail('发帖过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const body = await readJson(req) as Record<string, unknown>;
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

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
