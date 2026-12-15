'use client';

import { useMemo, useState } from 'react';
import { api } from '@/lib/client';
import type { TournamentBundle } from '@/lib/tournament/dto';
import { Button, Card, Input, Select } from '@/components/ui';

const TYPES = [
  { key: 'MS', label: '男单', singles: true },
  { key: 'WS', label: '女单', singles: true },
  { key: 'MD', label: '男双', singles: false },
  { key: 'WD', label: '女双', singles: false },
  { key: 'XD', label: '混双', singles: false },
] as const;

type Side = 0 | 1 | null;

interface PlayerRow {
  userId: string;
  name: string;
  gender: string;
  side: Side;
}

/** 团体赛排兵布阵：队名 + 选手分队 + 五场排阵 */
export default function TeamSection({ bundle }: { bundle: TournamentBundle }) {
  const t = bundle.tournament;
  const [teamAName, setTeamAName] = useState(t.teamAName || 'A 队');
  const [teamBName, setTeamBName] = useState(t.teamBName || 'B 队');
  const [sides, setSides] = useState<Record<string, Side>>(() => {
    const init: Record<string, Side> = {};
    for (const r of bundle.registrations) {
      if (r.status === 'APPROVED') init[r.userId] = (r.side ?? null) as Side;
    }
    return init;
  });
  const [lineup, setLineup] = useState<Record<string, Record<string, string>>>(() => {
    const init: Record<string, Record<string, string>> = {};
    for (const ty of TYPES) {
      init[ty.key] = ty.singles ? { a: '', b: '' } : { a1: '', a2: '', b1: '', b2: '' };
    }
    // 之前保存过排阵：用五场比赛的主客队回填，重新打开后台不用从头再选一遍
    const teamById = new Map(bundle.teams.map((tm) => [tm.id, tm]));
    for (const m of bundle.matches) {
      const ty = TYPES[m.round - 1];
      const home = m.homeTeamId ? teamById.get(m.homeTeamId) : undefined;
      const away = m.awayTeamId ? teamById.get(m.awayTeamId) : undefined;
      if (m.stage !== 'TEAM' || !ty || !home || !away) continue;
      init[ty.key] = ty.singles
        ? { a: home.player1Id ?? '', b: away.player1Id ?? '' }
        : {
            a1: home.player1Id ?? '',
            a2: home.player2Id ?? '',
            b1: away.player1Id ?? '',
            b2: away.player2Id ?? '',
          };
    }
    return init;
  });
  const [msg, setMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const players: PlayerRow[] = useMemo(
    () =>
      bundle.registrations
        .filter((r) => r.status === 'APPROVED')
        .map((r) => ({
          userId: r.userId,
          name: r.name,
          gender: 'UNKNOWN',
          side: sides[r.userId] ?? null,
        })),
    [bundle.registrations, sides],
  );

  const sideAPlayers = players.filter((p) => p.side === 0);
  const sideBPlayers = players.filter((p) => p.side === 1);

  function setSide(userId: string, side: Side) {
    setSides((s) => ({ ...s, [userId]: side }));
    setOkMsg('');
  }

  function setLineupField(type: string, field: string, userId: string) {
    setLineup((l) => ({ ...l, [type]: { ...l[type], [field]: userId } }));
    setOkMsg('');
  }

  const hasScored = bundle.matches.some(
    (m) =>
      m.stage === 'TEAM' &&
      (['FINISHED', 'WALKOVER', 'IN_PROGRESS'].includes(m.status) ||
        m.score.games.length > 0 ||
        m.score.current.a + m.score.current.b > 0),
  );

  async function save(force: boolean) {
    setBusy(true);
    setMsg('');
    setOkMsg('');
    try {
      const payload = {
        teamAName,
        teamBName,
        sides: {
          A: players.filter((p) => p.side === 0).map((p) => p.userId),
          B: players.filter((p) => p.side === 1).map((p) => p.userId),
        },
        lineup: Object.fromEntries(
          TYPES.map((ty) => {
            const l = lineup[ty.key];
            if (ty.singles) {
              return [ty.key, { a: l.a, b: l.b }];
            }
            return [ty.key, { a: [l.a1, l.a2], b: [l.b1, l.b2] }];
          }),
        ),
        force,
      };
      const r = await api<{ matchCount: number }>(`/api/tournaments/${t.id}/lineup`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setOkMsg(`✓ 排阵已保存，生成 ${r.matchCount} 场比赛（A 队为五场中的主队位）`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  function playerOptions(list: PlayerRow[], exclude: string[] = []) {
    return list
      .filter((p) => !exclude.includes(p.userId))
      .map((p) => (
        <option key={p.userId} value={p.userId}>
          {p.name}
        </option>
      ));
  }

  return (
    <Card>
      <h3 className="mb-1 font-semibold text-content">🛡️ 排兵布阵（五场三胜）</h3>
      <p className="mb-4 text-xs leading-5 text-muted">
        男单 / 女单 / 男双 / 女双 / 混双 共五场，先胜三场者夺冠。A 队为五场中的主队位。
        保存后生成赛程，可在记分台逐场记分。开赛后如需紧急调阵（如选手受伤），可用「强制重排」，会清空已有比分。
      </p>

      <div className="mb-4 grid grid-cols-2 gap-4">
        <label className="block text-sm text-subtle">
          A 队名称
          <Input className="mt-1" value={teamAName} maxLength={20} onChange={(e) => setTeamAName(e.target.value)} />
        </label>
        <label className="block text-sm text-subtle">
          B 队名称
          <Input className="mt-1" value={teamBName} maxLength={20} onChange={(e) => setTeamBName(e.target.value)} />
        </label>
      </div>

      {/* 选手分队 */}
      <h4 className="mb-2 font-bold text-content">选手分队（{players.length} 人）</h4>
      {players.length === 0 ? (
        <p className="text-sm text-muted">暂无通过报名的选手</p>
      ) : (
        <div className="space-y-1.5">
          {players.map((p) => (
            <div key={p.userId} className="flex items-center gap-3 border border-edge bg-surface-soft px-3 py-2 text-sm">
              <span className="font-bold text-content">{p.name}</span>
              <span className="ml-auto flex gap-1.5">
                <Button
                  size="sm"
                  variant={p.side === 0 ? 'primary' : 'outline'}
                  onClick={() => setSide(p.userId, 0)}
                  disabled={busy}
                >
                  A 队
                </Button>
                <Button
                  size="sm"
                  variant={p.side === 1 ? 'flash' : 'outline'}
                  onClick={() => setSide(p.userId, 1)}
                  disabled={busy}
                >
                  B 队
                </Button>
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 font-numeric text-xs text-muted">
        A 队 {sideAPlayers.length} 人 · B 队 {sideBPlayers.length} 人（每队建议 5+ 人，覆盖五个类型）
      </p>

      {/* 五场排阵 */}
      <h4 className="mb-2 mt-5 font-bold text-content">五场排阵</h4>
      <div className="space-y-3">
        {TYPES.map((ty) => {
          const l = lineup[ty.key];
          const aList = ty.singles ? sideAPlayers : sideAPlayers;
          const bList = ty.singles ? sideBPlayers : sideBPlayers;
          return (
            <div key={ty.key} className="border border-edge bg-surface-soft px-4 py-3">
              <div className="mb-2 font-numeric text-xs font-semibold text-volt">
                {ty.label} · {ty.key}
              </div>
              {ty.singles ? (
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                  <Select value={l.a} onChange={(e) => setLineupField(ty.key, 'a', e.target.value)}>
                    <option value="">{teamAName} 选手…</option>
                    {playerOptions(aList)}
                  </Select>
                  <span className="font-semibold text-muted">vs</span>
                  <Select value={l.b} onChange={(e) => setLineupField(ty.key, 'b', e.target.value)}>
                    <option value="">{teamBName} 选手…</option>
                    {playerOptions(bList)}
                  </Select>
                </div>
              ) : (
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                  <div className="space-y-1.5">
                    <Select value={l.a1} onChange={(e) => setLineupField(ty.key, 'a1', e.target.value)}>
                      <option value="">{teamAName} 选手 1…</option>
                      {playerOptions(aList, l.a2 ? [l.a2] : [])}
                    </Select>
                    <Select value={l.a2} onChange={(e) => setLineupField(ty.key, 'a2', e.target.value)}>
                      <option value="">{teamAName} 选手 2…</option>
                      {playerOptions(aList, l.a1 ? [l.a1] : [])}
                    </Select>
                  </div>
                  <span className="font-semibold text-muted">vs</span>
                  <div className="space-y-1.5">
                    <Select value={l.b1} onChange={(e) => setLineupField(ty.key, 'b1', e.target.value)}>
                      <option value="">{teamBName} 选手 1…</option>
                      {playerOptions(bList, l.b2 ? [l.b2] : [])}
                    </Select>
                    <Select value={l.b2} onChange={(e) => setLineupField(ty.key, 'b2', e.target.value)}>
                      <option value="">{teamBName} 选手 2…</option>
                      {playerOptions(bList, l.b1 ? [l.b1] : [])}
                    </Select>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {msg && <p className="mt-3 text-sm text-heat">{msg}</p>}
      {okMsg && <p className="mt-3 text-sm text-volt">{okMsg}</p>}
      <div className="mt-4 flex items-center gap-3">
        <Button onClick={() => save(false)} disabled={busy || players.length === 0}>
          {busy ? '保存中…' : '保存排阵并生成比赛'}
        </Button>
        {hasScored && (
          <Button
            variant="danger"
            onClick={() => {
              if (confirm('当前已有比赛记录了比分，强制重排将清空全部比分。确定继续吗？')) {
                void save(true);
              }
            }}
            disabled={busy}
          >
            强制重排（清空比分）
          </Button>
        )}
      </div>
    </Card>
  );
}
