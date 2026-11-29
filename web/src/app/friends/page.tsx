'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { Button, Card, Empty, Input, SectionHeader } from '@/components/ui';

interface FriendRow {
  userId: string;
  name: string;
  studentId: string | null;
  unread: number;
}
interface RequestRow {
  id: string;
  userId: string;
  name: string;
  requestMessage: string;
  createdAt: string;
}
interface SearchRow {
  id: string;
  name: string;
  studentId: string | null;
  relation: 'none' | 'friends' | 'pending_in' | 'pending_out';
}

const REL_LABEL: Record<SearchRow['relation'], { label: string; color: string }> = {
  none: { label: '+ 加好友', color: 'bg-volt text-volt-ink' },
  friends: { label: '已是好友', color: 'bg-white/10 text-slate-400' },
  pending_out: { label: '等待通过', color: 'bg-amber-400/15 text-amber-300' },
  pending_in: { label: '对方已申请', color: 'bg-flash/15 text-flash' },
};

export default function FriendsPage() {
  const router = useRouter();
  const [friends, setFriends] = useState<FriendRow[]>([]);
  const [requestsIn, setRequestsIn] = useState<RequestRow[]>([]);
  const [requestsOut, setRequestsOut] = useState<RequestRow[]>([]);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [requestMsg, setRequestMsg] = useState('');

  const refresh = useCallback(async () => {
    try {
      const d = await api<{ friends: FriendRow[]; requestsIn: RequestRow[]; requestsOut: RequestRow[] }>(
        '/api/friends',
      );
      setFriends(d.friends);
      setRequestsIn(d.requestsIn);
      setRequestsOut(d.requestsOut);
    } catch {
      // 静默
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(t);
  }, [refresh]);

  async function search() {
    if (!q.trim()) return;
    setBusy(true);
    try {
      const d = await api<{ results: SearchRow[] }>(
        `/api/friends/search?q=${encodeURIComponent(q.trim())}`,
      );
      setResults(d.results);
    } catch {
      setResults([]);
    } finally {
      setBusy(false);
    }
  }

  async function addFriend(userId: string) {
    setBusy(true);
    setMsg('');
    try {
      const r = await api<{ autoAccepted?: boolean }>('/api/friends', {
        method: 'POST',
        body: JSON.stringify({ targetUserId: userId, message: requestMsg || undefined }),
      });
      setMsg(r.autoAccepted ? '✓ 你们已成为好友，可以开始私聊' : '✓ 好友申请已发送');
      setRequestMsg('');
      await search();
      await refresh();
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  async function respond(id: string, accept: boolean) {
    setBusy(true);
    try {
      await api(`/api/friends/requests/${id}/respond`, {
        method: 'POST',
        body: JSON.stringify({ accept }),
      });
      await refresh();
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  async function removeFriend(userId: string, name: string) {
    if (!confirm(`确定删除好友「${name}」吗？`)) return;
    const deleteMessages = confirm('是否同时删除与该好友的私聊记录？\n「确定」= 删除记录，「取消」= 保留记录');
    setBusy(true);
    try {
      await api(`/api/friends/${userId}?deleteMessages=${deleteMessages}`, { method: 'DELETE' });
      await refresh();
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Friends & Chat</p>
        <h1 className="mt-1 text-2xl font-black text-white">好友 · 私信</h1>
        <p className="mt-2 text-sm text-slate-400">
          添加球友为好友后可以私聊、互发约球邀请。搜索姓名或学号即可找到同校球友。
        </p>
      </div>

      {/* 收到的好友申请 */}
      {requestsIn.length > 0 && (
        <section>
          <SectionHeader en="Requests" zh={`收到的好友申请（${requestsIn.length}）`} />
          <div className="space-y-1.5">
            {requestsIn.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 border border-flash/40 bg-flash/[0.06] px-4 py-2.5 text-sm">
                <span className="font-bold text-white">{r.name}</span>
                <span className="font-mono text-[10px] text-slate-500">请求添加你为好友</span>
                {r.requestMessage && (
                  <span className="truncate text-xs text-slate-300">附言：「{r.requestMessage}」</span>
                )}
                <span className="ml-auto flex gap-1.5">
                  <Button size="sm" onClick={() => respond(r.id, true)} disabled={busy}>
                    通过
                  </Button>
                  <Button size="sm" variant="ghost" className="!text-heat hover:!bg-heat/10" onClick={() => respond(r.id, false)} disabled={busy}>
                    拒绝
                  </Button>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 我的好友 */}
      <section>
        <SectionHeader en="My Friends" zh={`我的好友（${friends.length}）`} />
        {friends.length === 0 ? (
          <Empty>还没有好友——在下方搜索球友并添加！</Empty>
        ) : (
          <div className="space-y-1.5">
            {friends.map((f) => (
              <div key={f.userId} className="flex items-center gap-3 border border-edge bg-panel px-4 py-2.5 text-sm">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-volt/20 font-black text-volt">
                  {f.name.slice(0, 1)}
                </span>
                <Link href={`/users/${f.userId}`} className="font-bold text-white hover:text-volt">
                  {f.name}
                </Link>
                {f.studentId && <span className="font-mono text-[10px] text-slate-600">{f.studentId}</span>}
                <span className="ml-auto flex items-center gap-2">
                  {f.unread > 0 && (
                    <span className="rounded-full bg-heat px-2 py-0.5 text-[10px] font-black text-white">
                      {f.unread}
                    </span>
                  )}
                  <Link
                    href={`/chat/${f.userId}`}
                    className="clip-corner-sm bg-volt px-3.5 py-1.5 text-xs font-bold text-volt-ink transition-all hover:brightness-110"
                  >
                    私聊
                  </Link>
                  <Button variant="ghost" size="sm" className="!text-heat hover:!bg-heat/10" onClick={() => removeFriend(f.userId, f.name)} disabled={busy}>
                    删除
                  </Button>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 添加好友 */}
      <section>
        <SectionHeader en="Find Players" zh="添加好友" />
        <Card>
          <div className="flex gap-2">
            <Input
              placeholder="输入姓名或学号搜索球友"
              value={q}
              maxLength={20}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void search();
              }}
            />
            <Button onClick={search} disabled={busy || !q.trim()}>
              搜索
            </Button>
          </div>
          {results && results.some((r) => r.relation === 'none') && (
            <Input
              className="mt-3"
              placeholder="申请附言（选填）：如「周三一起打球的那个」"
              value={requestMsg}
              maxLength={100}
              onChange={(e) => setRequestMsg(e.target.value)}
            />
          )}
          {msg && <p className="mt-3 text-sm text-volt">{msg}</p>}
          {results && (
            <div className="mt-4 space-y-1.5">
              {results.length === 0 && <Empty>没有找到匹配的球友</Empty>}
              {results.map((u) => (
                <div key={u.id} className="flex items-center gap-3 border border-edge bg-black/20 px-4 py-2.5 text-sm">
                  <span className="font-bold text-white">{u.name}</span>
                  {u.studentId && <span className="font-mono text-[10px] text-slate-600">{u.studentId}</span>}
                  <span className="ml-auto">
                    <Button
                      size="sm"
                      variant={u.relation === 'none' ? 'primary' : 'ghost'}
                      className={u.relation === 'none' ? '' : '!text-slate-400'}
                      onClick={() => addFriend(u.id)}
                      disabled={busy || u.relation !== 'none'}
                    >
                      {REL_LABEL[u.relation].label}
                    </Button>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>

      {/* 我发出的申请 */}
      {requestsOut.length > 0 && (
        <section>
          <SectionHeader en="Sent" zh="我发出的申请" />
          <div className="space-y-1.5">
            {requestsOut.map((r) => (
              <div key={r.id} className="flex items-center gap-3 border border-edge bg-panel px-4 py-2.5 text-sm">
                <span className="font-bold text-white">{r.name}</span>
                <span className="font-mono text-[10px] uppercase tracking-widest text-amber-300">
                  等待对方处理
                </span>
                <span className="ml-auto">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await api(`/api/friends/${r.userId}`, { method: 'DELETE' });
                        await refresh();
                        router.refresh();
                      } catch (e) {
                        setMsg(e instanceof Error ? e.message : '撤回失败');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    disabled={busy}
                  >
                    撤回
                  </Button>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
