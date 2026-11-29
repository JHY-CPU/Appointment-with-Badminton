// 私聊消息 SSE 实时推送：
// - 同实例新消息经 EventEmitter 秒达
// - 每 5 秒兜底轮询一次数据库（跨实例/事件丢失场景）
// - 25 秒心跳保活
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { isFriend } from '@/lib/social';
import { subscribeDm } from '@/lib/chat-events';

type Params = { params: Promise<{ userId: string }> };

export async function GET(req: Request, { params }: Params) {
  const { userId: other } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (other === user.id) return fail('非法会话', 400);
  if (!(await isFriend(user.id, other))) return fail('仅好友之间可以私聊', 403);

  const encoder = new TextEncoder();
  let lastSeen = new Date(0); // 增量游标
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };
      const heartbeat = () => {
        if (!closed) controller.enqueue(encoder.encode(': ping\n\n'));
      };

      const pushNew = async () => {
        const rows = await db.directMessage.findMany({
          where: {
            OR: [
              { senderId: other, receiverId: user.id },
              { senderId: user.id, receiverId: other },
            ],
            createdAt: { gt: lastSeen },
          },
          orderBy: { createdAt: 'asc' },
          take: 50,
        });
        if (rows.length === 0) return;
        lastSeen = rows[rows.length - 1].createdAt;
        // 推送到打开中的会话 = 用户正在看，顺手标记已读
        await db.directMessage.updateMany({
          where: { id: { in: rows.map((r) => r.id) }, senderId: other, receiverId: user.id, readAt: null },
          data: { readAt: new Date() },
        });
        send({
          messages: rows.map((r) => ({
            id: r.id,
            mine: r.senderId === user.id,
            type: r.type,
            content: r.content,
            meetupId: r.meetupId,
            createdAt: r.createdAt.toISOString(),
          })),
        });
      };

      // 实时事件（同实例新消息秒达）
      const off = subscribeDm(user.id, other, () => {
        void pushNew();
      });

      const poll = setInterval(() => {
        void pushNew();
        heartbeat();
      }, 5000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(poll);
        off();
        try {
          controller.close();
        } catch {
          // 已关闭
        }
      };
      req.signal.addEventListener('abort', cleanup);
      heartbeat();
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
