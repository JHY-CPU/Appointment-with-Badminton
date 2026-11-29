import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { isFriend } from '@/lib/social';
import ChatWindow from './chat-window';

export const dynamic = 'force-dynamic';

export default async function ChatPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    return (
      <p className="py-24 text-center text-sm text-slate-500">
        <Link href="/login" className="font-bold text-volt hover:underline">
          登录
        </Link>
        后使用私信
      </p>
    );
  }

  const friend = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true },
  });
  if (!friend) notFound();

  if (!(await isFriend(user.id, userId))) {
    return (
      <div className="mx-auto max-w-md py-24 text-center">
        <p className="mb-4 text-4xl">🔒</p>
        <p className="mb-2 font-black text-white">仅好友之间可以私聊</p>
        <p className="text-sm text-slate-500">
          先到
          <Link href="/friends" className="mx-1 font-bold text-volt hover:underline">
            好友页
          </Link>
          添加对方为好友
        </p>
      </div>
    );
  }

  return <ChatWindow friendId={friend.id} friendName={friend.name} meName={user.name} />;
}
