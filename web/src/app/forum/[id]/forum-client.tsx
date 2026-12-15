'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Button, Field, Input, Textarea } from '@/components/ui';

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
      className="font-numeric text-xs text-muted transition-colors hover:text-heat disabled:opacity-40"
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

/** 帖子标题与正文；作者/管理员可以就地编辑 */
export function PostBody({
  postId,
  title,
  content,
  canEdit,
  children,
}: {
  postId: string;
  title: string;
  content: string;
  canEdit: boolean;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);
  const [draftContent, setDraftContent] = useState(content);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      await api(`/api/forum/posts/${postId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: draftTitle.trim(), content: draftContent.trim() }),
      });
      setEditing(false);
      router.refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  if (editing) {
    return (
      <form onSubmit={save} className="mt-5 space-y-3">
        <Field label="标题">
          <Input value={draftTitle} maxLength={80} onChange={(e) => setDraftTitle(e.target.value)} />
        </Field>
        <Field label="内容">
          <Textarea
            rows={10}
            value={draftContent}
            maxLength={5000}
            onChange={(e) => setDraftContent(e.target.value)}
          />
        </Field>
        {msg && <p className="text-sm text-heat">{msg}</p>}
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={busy || !draftTitle.trim() || !draftContent.trim()}>
            {busy ? '保存中…' : '保存修改'}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={busy}>
            取消
          </Button>
        </div>
      </form>
    );
  }

  return (
    <>
      <h1 className="mt-3 text-xl font-semibold leading-snug text-content">{title}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {children}
        {canEdit && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
            编辑
          </Button>
        )}
      </div>
      <div className="mt-5 whitespace-pre-wrap break-words text-sm leading-7 text-subtle">{content}</div>
    </>
  );
}

/** 管理员：置顶 / 取消置顶 */
export function PinButton({ postId, pinned }: { postId: string; pinned: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api(`/api/forum/posts/${postId}`, {
            method: 'PATCH',
            body: JSON.stringify({ pinned: !pinned }),
          });
          router.refresh();
        } catch (err) {
          alert(err instanceof Error ? err.message : '操作失败');
        } finally {
          setBusy(false);
        }
      }}
    >
      {pinned ? '取消置顶' : '置顶'}
    </Button>
  );
}

/** 举报帖子：通知全部管理员 */
export function ReportButton({ postId }: { postId: string }) {
  const [busy, setBusy] = useState(false);

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={busy}
      onClick={async () => {
        const reason = prompt('请简要说明举报原因（如广告、辱骂、人身攻击等）');
        if (!reason?.trim()) return;
        setBusy(true);
        try {
          await api(`/api/forum/posts/${postId}/report`, {
            method: 'POST',
            body: JSON.stringify({ reason }),
          });
          alert('已举报，管理员会尽快处理');
        } catch (err) {
          alert(err instanceof Error ? err.message : '举报失败');
        } finally {
          setBusy(false);
        }
      }}
    >
      举报
    </Button>
  );
}
