'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import { Icon } from '@/components/icons';
import { Button, Empty, Input, Modal } from '@/components/ui';

interface MeetupCardInfo {
  id: string;
  date: string;
  startHour: number;
  endHour: number;
  venueName: string | null;
  courtNo: number | null;
  skillLevel: string;
  joined: number;
  capacity: number;
}

interface ChatMessage {
  id: string;
  mine: boolean;
  type: 'text' | 'meetup' | 'image';
  content: string;
  meetup: MeetupCardInfo | null;
  read: boolean;
  createdAt: string;
}

interface MyMeetup {
  id: string;
  date: string;
  startHour: number;
  endHour: number;
  venueName: string | null;
  courtNo: number | null;
  joined: number;
  capacity: number;
  ended: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const EMOJIS = ['🏸', '👍', '😂', '🔥', '💪', '🎉', '😅', '🙏', '⚡', '😎', '🥲', '💯'];

function timeLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function ChatWindow({
  friendId,
  friendName,
  meName,
}: {
  friendId: string;
  friendName: string;
  meName: string;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [input, setInput] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [myMeetups, setMyMeetups] = useState<MyMeetup[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const messagesRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const historyScroll = useRef<{ messageId: string; offsetTop: number } | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const mergeMessages = useCallback((incoming: ChatMessage[]) => {
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const fresh = incoming.filter((m) => !seen.has(m.id));
      if (fresh.length === 0) return prev;
      const next = [...prev, ...fresh];
      next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return next;
    });
  }, []);

  const refresh = useCallback(async ({ reset = false }: { reset?: boolean } = {}) => {
    try {
      const d = await api<{ friend: { name: string }; messages: ChatMessage[]; hasMore: boolean }>(
        `/api/chat/${friendId}`,
      );
      if (reset) {
        setMessages(d.messages);
        setHasMore(d.hasMore);
      } else {
        // 兜底轮询只返回最近一页；保留用户已经加载的更早记录和阅读位置。
        mergeMessages(d.messages);
      }
    } catch {
      // 轮询失败静默重试
    }
  }, [friendId, mergeMessages]);

  useEffect(() => {
    const t0 = setTimeout(() => {
      void refresh({ reset: true });
    }, 0);
    return () => clearTimeout(t0);
  }, [refresh]);

  // F2：SSE 实时推送（服务端推送增量消息 + 标记已读）；断线自动重连
  useEffect(() => {
    const es = new EventSource(`/api/chat/${friendId}/stream`);
    es.onmessage = (ev) => {
      try {
        const d = JSON.parse(ev.data) as { messages: ChatMessage[] };
        if (d.messages?.length) mergeMessages(d.messages);
      } catch {
        // 忽略解析错误
      }
    };
    // EventSource 断线自动重连；每 30s 兜底全量刷新一次
    const safety = setInterval(() => {
      void refresh();
    }, 30000);
    return () => {
      es.close();
      clearInterval(safety);
    };
  }, [friendId, mergeMessages, refresh]);

  useLayoutEffect(() => {
    const list = messagesRef.current;
    if (!list) return;
    if (historyScroll.current) {
      const previous = historyScroll.current;
      const anchor = [...list.querySelectorAll<HTMLElement>('[data-message-id]')].find(
        (node) => node.dataset.messageId === previous.messageId,
      );
      if (anchor) {
        const restore = () => {
          const listTop = list.getBoundingClientRect().top;
          const currentOffsetTop = anchor.getBoundingClientRect().top - listTop;
          list.scrollTop += currentOffsetTop - previous.offsetTop;
        };
        restore();
        // Chromium may apply scroll anchoring after the layout effect. Reapply
        // once on the next frame so the message, rather than the bottom edge,
        // remains the user's visual reference point.
        requestAnimationFrame(restore);
      }
      historyScroll.current = null;
    } else if (stickToBottom.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages]);

  async function loadEarlier() {
    const earliest = messages[0];
    if (!earliest) return;
    // Clicking the history control means the user has left the live bottom.
    stickToBottom.current = false;
    setBusy(true);
    try {
      const d = await api<{ messages: ChatMessage[]; hasMore: boolean }>(
        `/api/chat/${friendId}?before=${encodeURIComponent(earliest.createdAt)}`,
      );
      const list = messagesRef.current;
      if (list) {
        const anchor = [...list.querySelectorAll<HTMLElement>('[data-message-id]')].find(
          (node) => node.dataset.messageId === earliest.id,
        );
        if (anchor) {
          historyScroll.current = {
            messageId: earliest.id,
            offsetTop: anchor.getBoundingClientRect().top - list.getBoundingClientRect().top,
          };
        }
      }
      setHasMore(d.hasMore);
      mergeMessages(d.messages);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '加载失败');
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const content = input.trim();
    if (!content) return;
    setInput('');
    setMsg('');
    try {
      await api(`/api/chat/${friendId}`, { method: 'POST', body: JSON.stringify({ content }) });
      await refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '发送失败');
    }
  }

  async function sendImage(f: File | null) {
    if (!f) return;
    setBusy(true);
    setMsg('');
    try {
      const form = new FormData();
      form.append('file', f);
      const res = await fetch(`/api/chat/${friendId}/image`, {
        method: 'POST',
        headers: { Cookie: document.cookie },
        body: form,
      });
      const json = (await res.json().catch(() => ({}))) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error ?? '图片发送失败');
      await refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '图片发送失败');
    } finally {
      setBusy(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  }

  async function openShare() {
    setShareOpen(true);
    try {
      const all = await api<MyMeetup[]>('/api/meetups?scope=upcoming');
      setMyMeetups(all.filter((m) => !m.ended));
    } catch {
      setMyMeetups([]);
    }
  }

  async function shareMeetup(meetupId: string) {
    setBusy(true);
    try {
      await api(`/api/chat/${friendId}/share`, { method: 'POST', body: JSON.stringify({ meetupId }) });
      setShareOpen(false);
      await refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '分享失败');
    } finally {
      setBusy(false);
    }
  }

  function mediaUrl(m: ChatMessage): string {
    return `/api/media/dm/${m.id}`;
  }

  return (
    <div className="chat-shell mx-auto flex max-w-3xl flex-col">
      {/* 头部 */}
      <div className="flex shrink-0 items-center gap-3 border-b border-edge pb-3">
        <Link href="/friends" className="icon-button" aria-label="返回好友列表">
          <Icon name="back" size={18} />
        </Link>
        <Link href={`/users/${friendId}`} className="text-lg font-semibold text-content hover:text-volt">
          {friendName}
        </Link>
        <Link
          href={`/users/${friendId}`}
          className="ml-auto font-numeric text-xs text-muted hover:text-volt"
        >
          主页 →
        </Link>
      </div>

      {/* 消息区 */}
      <div
        ref={messagesRef}
        className="chat-message-list min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain py-4"
        role="log"
        aria-label="聊天消息"
        onScroll={(e) => {
          const list = e.currentTarget;
          stickToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
        }}
        onLoadCapture={() => {
          const list = messagesRef.current;
          if (list && stickToBottom.current) list.scrollTop = list.scrollHeight;
        }}
      >
        {hasMore && (
          <div className="text-center">
            <Button variant="ghost" size="sm" onClick={loadEarlier} disabled={busy}>
              ⬆ 加载更早的消息
            </Button>
          </div>
        )}
        {messages.length === 0 && <Empty>还没有消息。打个招呼，约一场球！</Empty>}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <div data-message-id={m.id} className="chat-message max-w-[85%] sm:max-w-[75%]">
              {m.type === 'meetup' && m.meetup ? (
                <div
                  className={`clip-corner border p-3.5 ${
                    m.mine ? 'border-volt/50 bg-volt/10' : 'border-flash/40 bg-flash/[0.07]'
                  }`}
                >
                  <p className="mb-1 text-xs font-semibold text-flash">
                    <Icon name="racket" size={19} /> 约球邀请
                  </p>
                  <p className="font-numeric text-sm font-semibold text-content">
                    {m.meetup.date.slice(5)} {pad(m.meetup.startHour)}:00-{pad(m.meetup.endHour)}:00
                  </p>
                  <p className="mt-1 text-xs text-subtle">
                    {m.meetup.venueName ?? '场地待定'}
                    {m.meetup.courtNo ? ` ${m.meetup.courtNo} 号场` : ''} · {m.meetup.skillLevel}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {m.meetup.joined}/{m.meetup.capacity} 人已集结
                  </p>
                  <Link
                    href={`/meetups/${m.meetup.id}`}
                    className="mt-2 inline-block text-xs font-bold text-flash hover:underline"
                  >
                    查看约球 →
                  </Link>
                </div>
              ) : m.type === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element -- 私聊图片来自按会话鉴权的媒体路由，不走 Next 图片优化器
                <img
                  src={mediaUrl(m)}
                  alt="图片消息"
                  className="max-w-full rounded-2xl border border-edge"
                />
              ) : (
                <div
                  className={`rounded-2xl px-4 py-2.5 text-sm leading-6 ${
                    m.mine ? 'bg-volt text-volt-ink' : 'border border-edge bg-panel text-content'
                  }`}
                >
                  {m.content}
                </div>
              )}
              <p className={`mt-1 font-numeric text-xs text-muted ${m.mine ? 'text-right' : ''}`}>
                {timeLabel(m.createdAt)}
                {m.mine && (m.read ? ' · 已读' : ' · 未读')}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* 输入区 */}
      <div className="shrink-0 border-t border-edge pt-3">
        {msg && <p className="mb-2 text-sm text-heat">{msg}</p>}
        {emojiOpen && (
          <div className="mb-2 flex flex-wrap gap-1.5 border border-edge bg-panel p-2.5">
            {EMOJIS.map((e) => (
              <button
                key={e}
                className="min-h-11 min-w-11 rounded px-1.5 py-0.5 text-lg transition-colors hover:bg-surface-muted"
                onClick={() => {
                  setInput((v) => v + e);
                  setEmojiOpen(false);
                }}
              >
                {e}
              </button>
            ))}
          </div>
        )}
        <div className="chat-compose">
          <div className="chat-compose-tools">
          <Button variant="outline" onClick={() => setEmojiOpen((v) => !v)} title="表情" aria-label="选择表情" aria-expanded={emojiOpen}>
            <Icon name="smile" size={19} />
          </Button>
          <Button
            variant="outline"
            onClick={() => imageInputRef.current?.click()}
            disabled={busy}
            title="发送图片" aria-label="发送图片"
          >
            <Icon name="image" size={19} />
          </Button>
          <Button variant="outline" onClick={openShare} disabled={busy} title="分享约球邀请" aria-label="分享约球邀请">
            <Icon name="racket" size={19} />
          </Button>
          </div>
          <Input
            className="min-w-0 flex-1"
            aria-label="消息内容"
            placeholder="发消息…（Enter 发送）"
            value={input}
            maxLength={1000}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <Button onClick={send} disabled={busy || !input.trim()}>
            发送
          </Button>
        </div>
        <input
          ref={imageInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,.gif,image/*"
          className="hidden"
          onChange={(e) => void sendImage(e.target.files?.[0] ?? null)}
        />
        <p className="mt-1.5 font-numeric text-xs text-muted">
          私信仅限好友之间 · {meName} · 消息实时送达
        </p>
      </div>

      {/* 约球分享 Modal */}
      <Modal open={shareOpen} onClose={() => setShareOpen(false)} title="分享约球邀请" aria-label="分享约球邀请">
        {myMeetups.length === 0 ? (
          <Empty>你还没有进行中的约球——先去「约球」页发起一个吧！</Empty>
        ) : (
          <div className="space-y-1.5">
            {myMeetups.map((m) => (
              <button
                key={m.id}
                onClick={() => void shareMeetup(m.id)}
                disabled={busy}
                className="flex w-full items-center gap-3 border border-edge bg-surface-soft px-4 py-2.5 text-left text-sm transition-colors hover:border-volt/60"
              >
                <span className="font-numeric text-xs text-subtle">{m.date.slice(5)}</span>
                <span className="font-bold text-content">{m.venueName ?? '场地待定'}</span>
                <span className="font-numeric text-xs text-volt">
                  {pad(m.startHour)}:00-{pad(m.endHour)}:00
                </span>
                <span className="ml-auto font-numeric text-xs text-muted">
                  {m.joined}/{m.capacity} 人
                </span>
              </button>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
