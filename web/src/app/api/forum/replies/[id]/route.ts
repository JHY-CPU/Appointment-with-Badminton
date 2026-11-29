import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

type Params = { params: Promise<{ id: string }> };

/** 删除回帖（作者或管理员） */
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const reply = await db.reply.findUnique({ where: { id } });
  if (!reply) return fail('回帖不存在', 404);
  if (reply.authorId !== user.id && user.role !== 'ADMIN') return fail('只能删除自己的回帖', 403);

  await db.$transaction(async (tx) => {
    await tx.reply.delete({ where: { id } });
    await tx.post.update({
      where: { id: reply.postId },
      data: { replyCount: { decrement: 1 } },
    });
  });
  return ok({ deleted: true });
}
