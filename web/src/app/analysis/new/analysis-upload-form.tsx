'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icons';
import { api } from '@/lib/client';
import { Button, Card, Empty, Select } from '@/components/ui';

const ALLOWED = ['.mp4', '.mov', '.m4v', '.avi'];
const MAX_MB = 200;

interface TournamentLite {
  id: string;
  name: string;
  /** 当前用户是否参赛（或自己组织）；接口只允许关联自己参加的赛事 */
  joined?: boolean;
}
interface MatchLite {
  id: string;
  round: number;
  stage: string;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeName: string;
  awayName: string;
  status: string;
}

export default function AnalysisUploadForm() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const aliveRef = useRef(true);
  const [file, setFile] = useState<File | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [tournaments, setTournaments] = useState<TournamentLite[]>([]);
  const [tournamentId, setTournamentId] = useState('');
  const [matches, setMatches] = useState<MatchLite[]>([]);
  const [matchId, setMatchId] = useState('');

  // 组件卸载时终止仍在进行的上传，避免卸载后 setState / router.push
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      xhrRef.current?.abort();
      xhrRef.current = null;
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        // 只列出自己参赛（或自己组织）的赛事：服务端只允许关联自己参加的赛事
        const list = await api<TournamentLite[]>('/api/tournaments');
        setTournaments(list.filter((t) => t.joined));
      } catch {
        // 未登录等场景静默
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function pickTournament(id: string) {
    setTournamentId(id);
    setMatchId('');
    setMatches([]);
    if (!id) return;
    try {
      const d = await api<{
        matches: MatchLite[];
        isOrganizer: boolean;
        viewer?: { teamIds: string[] };
      }>(`/api/tournaments/${id}`);
      // 只列出自己上场的比赛（组织者可以关联任意一场），与服务端的权限校验一致
      const mine = new Set(d.viewer?.teamIds ?? []);
      setMatches(
        d.matches.filter(
          (m) =>
            m.homeName !== '待定' &&
            m.awayName !== '待定' &&
            (d.isOrganizer || mine.has(m.homeTeamId ?? '') || mine.has(m.awayTeamId ?? '')),
        ),
      );
    } catch {
      setMatches([]);
    }
  }

  function pick(f: File | null) {
    setError('');
    if (!f) return;
    const ext = '.' + (f.name.split('.').pop() ?? '').toLowerCase();
    if (!ALLOWED.includes(ext)) {
      setError('仅支持 mp4 / mov / m4v / avi 格式');
      return;
    }
    if (f.size > MAX_MB * 1024 * 1024) {
      setError('视频文件不能超过 200MB');
      return;
    }
    setFile(f);
  }

  function upload() {
    if (!file) return;
    // 同一页面重复上传时先中断上一条请求
    xhrRef.current?.abort();
    setPercent(0);
    setError('');
    const form = new FormData();
    form.append('file', file);
    if (matchId) form.append('matchId', matchId);
    else if (tournamentId) form.append('tournamentId', tournamentId);
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open('POST', '/api/analysis/upload');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && aliveRef.current && xhrRef.current === xhr) {
        setPercent(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () => {
      // 组件已卸载 / 已被新上传替换 → 不再更新状态或跳转
      if (!aliveRef.current || xhrRef.current !== xhr) return;
      try {
        const json = JSON.parse(xhr.responseText) as { ok: boolean; data?: { id: string }; error?: string };
        if (json.ok && json.data) {
          router.push(`/analysis/${json.data.id}`);
        } else {
          setError(json.error ?? '上传失败');
          setPercent(null);
        }
      } catch {
        setError('上传失败');
        setPercent(null);
      }
    };
    xhr.onerror = () => {
      if (!aliveRef.current || xhrRef.current !== xhr) return;
      setError('网络错误，上传失败');
      setPercent(null);
    };
    xhr.send(form);
  }

  return (
    <div className="mx-auto max-w-2xl py-4">
      <h1 className="mb-6 mt-1 text-2xl font-semibold text-content">上传打球视频</h1>
      <Card className="p-7">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="clip-corner flex w-full flex-col items-center justify-center gap-3 border-2 border-dashed border-edge bg-surface-soft px-6 py-14 transition-colors hover:border-volt/60 hover:bg-volt/[0.04]"
        >
          <Icon name="upload" size={35} className="text-volt" />
          <span className="text-sm font-bold text-content">
            {file ? file.name : '点击选择视频文件'}
          </span>
          <span className="font-numeric text-xs text-muted">
            {file
              ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
              : '固定机位效果最佳 · mp4/mov · ≤ 200MB'}
          </span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".mp4,.mov,.m4v,.avi,video/mp4,video/quicktime"
          className="hidden"
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />

        {percent !== null && (
          <div className="mt-5">
            <div className="h-2 w-full overflow-hidden bg-surface-muted">
              <div className="h-full bg-volt transition-colors" style={{ width: `${percent}%` }} />
            </div>
            <p className="mt-1.5 text-center font-numeric text-xs text-subtle">
              上传中 {percent}%
            </p>
          </div>
        )}

        {error && <p role="alert" className="mt-4 border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat">{error}</p>}

        <div className="mt-6">
          {percent === null ? (
            <Button className="w-full !py-3" onClick={upload} disabled={!file}>
              开始分析 →
            </Button>
          ) : (
            <Empty>上传完成后将自动跳转到分析页</Empty>
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <label className="block text-sm text-subtle">
            关联赛事
            <Select
              className="mt-1"
              value={tournamentId}
              onChange={(e) => void pickTournament(e.target.value)}
            >
              <option value="">不关联</option>
              {tournaments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="block text-sm text-subtle">
            关联比赛
            <Select
              className="mt-1"
              value={matchId}
              onChange={(e) => setMatchId(e.target.value)}
              disabled={!tournamentId}
            >
              <option value="">整场赛事视频</option>
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  第{m.round}轮 {m.homeName} vs {m.awayName}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <p className="mt-2 font-numeric text-xs leading-4 text-muted">
          关联赛事后，技战术分析会出现在赛事详情页，所有能查看该赛事的同学都能观看（分享打法用）
        </p>

        <ul className="mt-6 space-y-1.5 font-numeric text-xs leading-5 text-muted">
          <li>· 建议使用固定机位横屏拍摄，球场背景越暗、球体越亮效果越好</li>
          <li>· 分析完成后自动切分回合、统计击球并生成集锦</li>
          <li>· 视频仅保存在学校自己的服务器上，不会上传到任何第三方</li>
        </ul>
      </Card>
    </div>
  );
}
