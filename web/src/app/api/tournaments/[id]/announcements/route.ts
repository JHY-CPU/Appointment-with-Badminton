import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES, withBodyLimit, readJson } from '@/lib/api';
import { requireTournamentAdmin } from '@/lib/access';
import { rateLimit } from '@/lib/ratelimit';

type Params = { params: Promise<{ id: string }> };

/** 赛事公告列表（公开；置顶优先、最新在前） */
export async function GET(_req: NextRequest, { params }: Params) {
  const { id: tournamentId } = await params;
  const t = await db.tournament.findUnique({ where: { id: tournamentId }, select: { id: true } });
  if (!t) return fail('赛事不存在', 404);

  const announcements = await db.announcement.findMany({
    where: { tournamentId },
    include: { author: { select: { name: true } } },
    orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
    take: 50,
  });
  return ok(
    announcements.map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      pinned: a.pinned,
      createdAt: a.createdAt.toISOString(),
      authorName: a.author.name,
    })),
  );
}

/** 组织者/管理员：发布赛事公告，并给有效报名者写站内通知 */
async function __POST(req: NextRequest, { params }: Params) {
  const { id: tournamentId } = await params;
  const ctx = await requireTournamentAdmin(tournamentId);
  if (!ctx) return fail('无权限', 403);

  // 每用户每分钟最多 10 条公告，防止群发刷屏
  if (!rateLimit(`announce:create:${ctx.user.id}`, 10, 60 * 1000)) {
    return fail('发布过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const payload = await readJson(req) as Record<string, unknown>;
  const title = String(payload.title ?? '').trim();
  const body = String(payload.body ?? '').trim();
  const pinned = payload.pinned === true;

  if (!title || title.length > 60) return fail('标题需为 1-60 字');
  if (!body || body.length > 1000) return fail('正文需为 1-1000 字');

  const announcement = await db.announcement.create({
    data: { tournamentId, authorId: ctx.user.id, title, body, pinned },
  });

  // 群发站内通知：仅有效报名者，单次最多 200 人；通知异常不阻塞公告创建
  try {
    const regs = await db.registration.findMany({
      where: { tournamentId, status: { not: 'WITHDRAWN' } },
      select: { userId: true },
      take: 200,
    });
    const dedupeKey = `announce-${announcement.id}`;
    for (const r of regs) {
      try {
        await db.notification.create({
          data: {
            userId: r.userId,
            type: 'ANNOUNCEMENT',
            title: '赛事公告',
            body: title,
            link: `/tournaments/${tournamentId}?tab=overview`,
            dedupeKey,
          },
        });
      } catch {
        // 单条通知写入失败（如唯一键冲突）静默跳过
      }
    }
  } catch {
    // 群发异常（如查询超时）静默处理，不影响公告本身的创建
  }

  return ok({ id: announcement.id }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
