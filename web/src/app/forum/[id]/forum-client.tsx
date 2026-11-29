'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Button, Textarea } from '@/components/ui';

/** 回帖表单 */
export function ReplyForm({ postId }: { postId: string }) {
  const router = useRouter();
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      await api(`/api/forum/posts/${postId}/replies`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      setContent('');
      router.refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '回帖失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Textarea
        rows={3}
        value={content}
        maxLength={2000}
        onChange={(e) => setContent(e.target.value)}
        placeholder="友善交流，理性讨论…"
        required
      />
      {msg && <p className="text-sm text-heat">{msg}</p>}
      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={busy || !content.trim()}>
          {busy ? '发送中…' : '回帖 →'}
        </Button>
      </div>
    </form>
  );
}

/** 删除帖子按钮（作者/管理员） */
export function PostActions({ postId }: { postId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <Button
      variant="ghost"
      size="sm"
      className="!text-heat hover:!bg-heat/10"
      disabled={busy}
      onClick={async () => {
        if (!confirm('确定删除这篇帖子吗？回帖也会一并删除。')) return;
        setBusy(true);
        try {
          await api(`/api/forum/posts/${postId}`, { method: 'DELETE' });
          router.push('/forum');
          router.refresh();
        } catch (err) {
          alert(err instanceof Error ? err.message : '删除失败');
          setBusy(false);
        }
      }}
    >
      删除
    </Button>
  );
}

/** 删除回帖按钮（作者/管理员） */
export function ReplyDelete({ replyId }: { replyId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <button
      className="font-mono text-[10px] uppercase tracking-widest text-slate-600 transition-colors hover:text-heat disabled:opacity-40"
      disabled={busy}
      onClick={async () => {
        if (!confirm('确定删除这条回帖吗？')) return;
        setBusy(true);
        try {
          await api(`/api/forum/replies/${replyId}`, { method: 'DELETE' });
          router.refresh();
        } catch (err) {
          alert(err instanceof Error ? err.message : '删除失败');
        } finally {
          setBusy(false);
        }
      }}
    >
      删除
    </button>
  );
}
