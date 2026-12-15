'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import { Button, Card, Empty } from '@/components/ui';

interface RallyResult {
  index: number;
  start: number;
  end: number;
  durationSec: number;
  hits: number;
  hitTimes?: number[];
  clip: string | null;
}

interface HeatmapResult {
  available: boolean;
  image?: string;
  samples?: number;
  nearNetPct?: number;
  midPct?: number;
  baselinePct?: number;
  leftPct?: number;
  rightPct?: number;
  note?: string;
}

interface FootworkResult {
  available: boolean;
  image?: string;
  samples?: number;
  distanceM?: number;
  zones?: Record<string, number>;
  note?: string;
}

interface PoseResult {
  available: boolean;
  note?: string;
  snapshots?: { time: number; image: string; elbowDeg: number | null }[];
  avgElbowDeg?: number | null;
}

/** F17：击球类型统计（AI 服务新增字段，旧任务没有该字段） */
interface ShotsResult {
  counts: {
    clear: number;
    smash: number;
    drop: number;
    drive: number;
    net: number;
    unknown: number;
  };
  total: number;
  events?: { t: number; type: string; speed: number; x: number; y: number }[];
}

/** F17：战术板（完成场地标定后生成，坐标已归一化到 0..1） */
interface TacticalResult {
  available: boolean;
  byType?: Record<string, { count: number; avgX: number; avgY: number }>;
  leftRight?: { leftPct: number; rightPct: number };
  frontBack?: { frontPct: number; midPct: number; backPct: number };
  note?: string;
}

interface AnalysisResult {
  detector: string;
  durationSec: number;
  fps: number;
  frames: number;
  rallyCount: number;
  totalHits: number;
  totalPlaySec: number;
  avgRallySec: number;
  longestRally: { index: number; durationSec: number } | null;
  rallies: RallyResult[];
  highlight: string | null;
  calibration?: { points: number[][]; court: { widthDm: number; lengthDm: number } };
  heatmap?: HeatmapResult;
  footwork?: FootworkResult;
  pose?: PoseResult;
  /** F17：击球类型统计（AI 服务新增字段，旧任务没有） */
  shots?: ShotsResult;
  /** F17：战术板（场地标定后生成，归一化坐标 0..1） */
  tactical?: TacticalResult;
  /** F17：标注视频文件名（如 annotated.mp4），旧任务没有 */
  annotatedVideo?: string | null;
  /** F17：标注视频是否可用 */
  annotatedAvailable?: boolean;
}

interface TaskView {
  id: string;
  filename: string;
  status: string;
  progress: number;
  result: AnalysisResult | null;
  error: string;
  createdAt?: string;
}

const CALIB_HINTS = ['① 场地左上角', '② 右上角', '③ 右下角', '④ 左下角'];

/** 仍在进行中的任务状态：需要轮询 */
const ACTIVE_STATUSES = ['QUEUED', 'DISPATCHING', 'PROCESSING'];
/** 分析中但进度这么久没变化，就怀疑 AI 中途挂了（服务端会先向 AI 确认再重新调度） */
const STALE_AFTER_MS = 120_000;
/** 排队中的任务调度失败（如 AI 未启动）后，隔多久自动重试 */
const DISPATCH_RETRY_MS = 60_000;

/** 标定进行中的标记：刷新页面后仍能正确显示「进阶复盘生成中」的进度提示 */
function calibFlag(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function setCalibFlag(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // 隐私模式下不可用：只影响进度提示文案
  }
}

/** 分析进度对应的阶段提示（标定走的是另一条 50%–90% 的进度线） */
function stageHint(progress: number, calibrating: boolean): string {
  if (calibrating) return '进阶复盘生成中（热图 / 步法 / 姿态）…';
  if (progress <= 60) return '追踪球体…';
  if (progress <= 70) return '切分回合 → 统计击球…';
  if (progress <= 95) return '切分回合片段与集锦…';
  return '生成标注视频…';
}

/** 击球类型中文映射 + 条形图配色（Tailwind 类名必须是完整字面量） */
const SHOT_TYPES = [
  { key: 'clear', label: '高远', bar: 'bg-flash', dot: '#3cdcff' },
  { key: 'smash', label: '杀球', bar: 'bg-heat', dot: '#ff4d5e' },
  { key: 'drop', label: '吊球', bar: 'bg-volt', dot: '#d6ff3f' },
  { key: 'drive', label: '平抽', bar: 'bg-amber-400', dot: '#fbbf24' },
  { key: 'net', label: '网前', bar: 'bg-violet-400', dot: '#a78bfa' },
  { key: 'unknown', label: '未识别', bar: 'bg-slate-500', dot: '#94a3b8' },
] as const;

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.round(Math.max(0, Math.min(100, value * 100)) * 10) / 10;
}

/** 占比条：标签 + 进度条 + 百分比 */
function RatioBar({ label, pct, bar }: { label: string; pct: number; bar: string }) {
  const value = Number.isFinite(pct) ? Math.max(0, Math.min(100, Math.round(pct))) : 0;
  return (
    <div className="flex items-center gap-2">
      <span className="w-14 shrink-0 text-xs text-subtle">{label}</span>
      <div className="h-2 flex-1 overflow-hidden bg-surface-muted">
        <div className={`h-full ${bar}`} style={{ width: `${value}%` }} />
      </div>
      <span className="w-10 shrink-0 text-right font-numeric text-xs text-subtle">{value}%</span>
    </div>
  );
}

/** F17：击球类型分布卡片（横向条形图） */
function ShotTypeCard({ shots }: { shots: ShotsResult }) {
  const total = Math.max(0, shots.total);
  const eventCount = shots.events?.length ?? 0;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-content">击球类型</h3>
        <span className="font-numeric text-xs text-muted">
          共 {total} 次击球
        </span>
      </div>
      {total === 0 ? (
        <p className="text-sm text-muted">未识别到击球——建议使用固定机位、光线充足的视频重试</p>
      ) : (
        <div className="space-y-2.5">
          {SHOT_TYPES.map((shot) => {
            const count = shots.counts[shot.key];
            const pct = Math.round((count / total) * 100);
            return (
              <div key={shot.key} className="flex items-center gap-2.5">
                <span className="w-14 shrink-0 text-xs font-bold text-subtle">{shot.label}</span>
                <div className="h-2.5 flex-1 overflow-hidden bg-surface-muted">
                  <div className={`h-full ${shot.bar}`} style={{ width: `${pct}%` }} />
                </div>
                <span className="w-12 shrink-0 text-right font-numeric text-xs text-subtle">
                  {count} 次
                </span>
                <span className="w-10 shrink-0 text-right font-numeric text-xs text-muted">
                  {pct}%
                </span>
              </div>
            );
          })}
        </div>
      )}
      {eventCount > 0 && (
        <p className="mt-3 font-numeric text-xs text-muted">
          已记录 {eventCount} 个击球事件（含球速与落点坐标）
        </p>
      )}
    </Card>
  );
}

/** F17：战术板卡片（左右/前后占比 + 首帧击球平均位置叠加） */
function TacticalCard({ tactical, mediaBase }: { tactical: TacticalResult; mediaBase: string }) {
  if (!tactical.available) {
    return (
      <Card>
        <h3 className="mb-1 font-semibold text-content">战术板</h3>
        <p className="text-sm leading-6 text-subtle">
          完成场地标定/分析后可解锁左右半场、前后场占比与击球平均位置。
        </p>
      </Card>
    );
  }

  const byType = tactical.byType ?? {};
  const hasByType = Object.keys(byType).length > 0;

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-content">战术板</h3>
        {tactical.note && (
          <span className="font-numeric text-xs text-muted">{tactical.note}</span>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        {tactical.leftRight && (
          <div className="space-y-2">
            <div className="font-numeric text-xs font-bold text-muted">
              左右半场
            </div>
            <RatioBar label="左半场" pct={tactical.leftRight.leftPct} bar="bg-flash" />
            <RatioBar label="右半场" pct={tactical.leftRight.rightPct} bar="bg-volt" />
          </div>
        )}
        {tactical.frontBack && (
          <div className="space-y-2">
            <div className="font-numeric text-xs font-bold text-muted">
              前中后场
            </div>
            <RatioBar label="前场" pct={tactical.frontBack.frontPct} bar="bg-heat" />
            <RatioBar label="中场" pct={tactical.frontBack.midPct} bar="bg-amber-400" />
            <RatioBar label="后场" pct={tactical.frontBack.backPct} bar="bg-flash" />
          </div>
        )}
      </div>

      {hasByType && (
        <div className="mt-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
            <span className="font-numeric text-xs font-bold text-muted">
              击球平均位置 · 首帧叠加
            </span>
            <span className="font-numeric text-xs text-muted">圆点大小随击球次数</span>
          </div>
          <div className="relative overflow-hidden border border-edge">
            {/* eslint-disable-next-line @next/next/no-img-element -- 图片来自按任务鉴权的媒体路由，Next 图片优化器不适用 */}
            <img
              src={`${mediaBase}/first-frame.jpg`}
              alt="击球平均位置（叠加在视频首帧上）"
              className="w-full"
            />
            {Object.entries(byType).map(([type, pos]) => {
              const meta = SHOT_TYPES.find((s) => s.key === type);
              const size = Math.max(14, Math.min(30, 14 + pos.count));
              return (
                <span
                  key={type}
                  title={`${meta?.label ?? type} · ${pos.count} 次`}
                  className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black/60"
                  style={{
                    left: `${clampPct(pos.avgX)}%`,
                    top: `${clampPct(pos.avgY)}%`,
                    width: size,
                    height: size,
                    backgroundColor: meta?.dot ?? '#94a3b8',
                  }}
                />
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {SHOT_TYPES.filter((s) => (byType[s.key]?.count ?? 0) > 0).map((s) => (
              <span key={s.key} className="flex items-center gap-1.5 font-numeric text-xs text-subtle">
                <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: s.dot }} />
                {s.label}
              </span>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

export default function AnalysisView({ initial }: { initial: TaskView }) {
  const [task, setTask] = useState<TaskView>(initial);
  const [openRally, setOpenRally] = useState<number | null>(null);
  const [dispatchError, setDispatchError] = useState('');
  /** 删除任务等操作的失败提示（已完成状态下也要有地方显示） */
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  // 三期：场地标定
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [calibPoints, setCalibPoints] = useState<[number, number][]>([]);
  const [calibBusy, setCalibBusy] = useState(false);
  const [calibMsg, setCalibMsg] = useState('');
  /** 已有洞察结果时默认收起标定卡片，点「重新标定」再展开 */
  const [recalibrating, setRecalibrating] = useState(false);
  /** 提交过标定后为 true：期间的 50%–90% 进度属于标定而不是基础分析 */
  const [calibrating, setCalibrating] = useState(false);
  const calibKey = `analysis:calibrating:${initial.id}`;
  /** 进度多久没变：用于识别 AI 中途挂掉的任务 */
  // since 为 0 表示还没开始计时（渲染期间不调用 Date.now()，首次进入分析中状态时在 effect 里记起点）
  const staleRef = useRef({ progress: initial.progress, since: 0, tried: false });

  const refresh = useCallback(async () => {
    try {
      const data = await api<TaskView>(`/api/analysis/${initial.id}`);
      setTask(data);
      // 回到已完成状态：标定流程结束，清掉「标定进行中」的标记
      if (data.status === 'DONE') setCalibFlag(calibKey, null);
    } catch {
      // 轮询失败静默重试
    }
  }, [initial.id, calibKey]);

  const tryDispatch = useCallback(async () => {
    try {
      const r = await api<{ dispatched: boolean; error?: string; pending?: boolean }>(
        `/api/analysis/${initial.id}/dispatch`,
        { method: 'POST' },
      );
      // pending：AI 确认任务仍在运行（只是当前阶段耗时较长），不是故障，不提示
      if (!r.dispatched && r.error && !r.pending) setDispatchError(r.error);
    } catch (e) {
      setDispatchError(e instanceof Error ? e.message : '调度失败');
    }
  }, [initial.id]);

  const progress = task.progress;

  useEffect(() => {
    if (!ACTIVE_STATUSES.includes(task.status)) return;
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [task.status, refresh]);

  // QUEUED（或下发途中断开的 DISPATCHING）状态自动尝试调度；AI 未启动时定时重试，服务上线后自愈。
  // 重复触发是安全的：服务端用「读取时状态」原子占位，同一任务只会下发一次。
  useEffect(() => {
    if (!['QUEUED', 'DISPATCHING'].includes(task.status)) return;
    let disposed = false;
    const attempt = async () => {
      await tryDispatch();
      if (!disposed) void refresh();
    };
    const first = setTimeout(attempt, 500);
    const retry = setInterval(attempt, DISPATCH_RETRY_MS);
    return () => {
      disposed = true;
      clearTimeout(first);
      clearInterval(retry);
    };
  }, [task.status, tryDispatch, refresh]);

  // 分析中但进度长时间不动：可能是 AI 中途重启或回调丢失。尝试重新调度——
  // 服务端会先向 AI 确认该任务确实不在运行，仍在分析的不会被重复下发。
  useEffect(() => {
    if (task.status !== 'PROCESSING') return;
    if (staleRef.current.progress !== progress || staleRef.current.since === 0) {
      staleRef.current = { progress, since: Date.now(), tried: false };
      setDispatchError('');
      return;
    }
    if (staleRef.current.tried) return;
    const wait = STALE_AFTER_MS - (Date.now() - staleRef.current.since);
    const t = setTimeout(async () => {
      staleRef.current.tried = true;
      await tryDispatch();
      void refresh();
    }, Math.max(0, wait));
    return () => clearTimeout(t);
  }, [task.status, progress, tryDispatch, refresh]);

  // 标定进行中刷新页面会丢失 calibrating 状态：挂载后从 sessionStorage 恢复。
  // 标记在任务回到已完成状态时由 refresh 清除；之后只有再次提交标定才会重新进入分析中
  useEffect(() => {
    const t = setTimeout(() => {
      if (calibFlag(calibKey) === '1') setCalibrating(true);
    }, 0);
    return () => clearTimeout(t);
  }, [calibKey]);

  /** 重新分析：QUEUED / FAILED 直接下发；卡住的任务由服务端确认后重新下发 */
  async function redispatch() {
    setBusy(true);
    setDispatchError('');
    setActionError('');
    try {
      await tryDispatch();
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  /** 删除任务：连同上传的视频和分析产物一起清除（AI 仍在分析时服务端会拒绝） */
  async function removeTask() {
    if (!confirm('删除后上传的视频和分析结果都会被清除，无法恢复。确定删除这个任务吗？')) return;
    setBusy(true);
    try {
      await api(`/api/analysis/${initial.id}`, { method: 'DELETE' });
      router.push('/analysis');
      return;
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '删除失败');
    } finally {
      setBusy(false);
    }
  }

  function handleFrameClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!imgSize || calibPoints.length >= 4) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * imgSize.w);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * imgSize.h);
    setCalibPoints((pts) => [...pts, [x, y]]);
  }

  async function submitCalibration() {
    if (calibPoints.length !== 4) return;
    setCalibBusy(true);
    setCalibMsg('');
    try {
      const r = await api<{ dispatched: boolean; error?: string }>(`/api/analysis/${initial.id}/calibrate`, {
        method: 'POST',
        body: JSON.stringify({ points: calibPoints }),
      });
      if (!r.dispatched) {
        setCalibMsg(r.error ?? '提交失败');
      } else {
        setCalibrating(true);
        setCalibFlag(calibKey, '1');
        setCalibPoints([]);
        setCalibMsg('');
        await refresh();
      }
    } catch (e) {
      setCalibMsg(e instanceof Error ? e.message : '提交失败');
    } finally {
      setCalibBusy(false);
    }
  }

  const terminal = task.status === 'DONE' || task.status === 'FAILED';
  const result = task.status === 'DONE' ? task.result : null;
  const hasInsights = Boolean(result?.heatmap?.available || result?.footwork?.available || result?.pose?.available);
  const mediaBase = `/api/media/${task.id}`;
  // F17：AI 服务新增字段（旧任务没有，缺失时整块隐藏）
  const shots = result?.shots ?? null;
  const tactical = result?.tactical ?? null;
  const annotatedVideo = result?.annotatedAvailable && result.annotatedVideo ? result.annotatedVideo : null;
  // 没有洞察结果时展开标定卡片；已有结果时收起，点「重新标定」再展开
  const showCalibration = Boolean(result) && (!hasInsights || recalibrating);
  // 未完成任务的通用操作：重新分析 + 删除任务；两类失败原因
  const taskActions = (
    <div className="mt-3 flex flex-wrap gap-2">
      <Button size="sm" onClick={redispatch} disabled={busy}>
        {busy ? '处理中…' : '重新分析'}
      </Button>
      <Button variant="ghost" size="sm" onClick={removeTask} disabled={busy}>
        删除任务
      </Button>
    </div>
  );
  const taskErrors = (
    <>
      {dispatchError && <p className="mt-2 text-sm text-heat">{dispatchError}</p>}
      {actionError && <p className="mt-2 text-sm text-heat">{actionError}</p>}
    </>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/analysis" className="inline-block font-numeric text-xs text-muted hover:text-volt">
        ← 返回任务列表
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="mt-1 text-xl font-semibold text-content">{task.filename || '未命名视频'}</h1>
          {task.createdAt && (
            <p className="mt-1 font-numeric text-xs text-muted">
              上传于 {new Date(task.createdAt).toLocaleString('zh-CN')}
            </p>
          )}
        </div>
      </div>

      {/* 标定失败不会推翻已完成的基础分析：这里提示进阶复盘未生成，可重新标定 */}
      {task.status === 'DONE' && task.error && (
        <Card className="border-heat/40">
          <p className="font-semibold text-heat">进阶复盘未能生成</p>
          <p className="mt-2 break-all font-numeric text-xs leading-5 text-subtle">
            {task.error.replace('进阶复盘生成失败：', '')}
          </p>
          <p className="mt-3 text-xs text-muted">基础分析与回合数据不受影响，可在下方重新标定。</p>
        </Card>
      )}

      {/* 状态区 */}
      {['QUEUED', 'DISPATCHING'].includes(task.status) && (
        <Card>
          <div className="flex items-center gap-3">
            <span className="live-dot inline-block h-2.5 w-2.5 rounded-full bg-flash" />
            <p className="font-semibold text-content">排队等待分析…</p>
          </div>
          <p className="mt-1 font-numeric text-xs text-muted">
            已加入队列，分析服务就绪后自动开始（每分钟自动重试）
          </p>
          {taskErrors}
          {taskActions}
        </Card>
      )}

      {task.status === 'PROCESSING' && (
        <Card>
          <p className="font-semibold text-content">
            <span className="live-dot mr-2 inline-block h-2.5 w-2.5 rounded-full bg-heat" />
            正在分析（{task.progress}%）
          </p>
          <div className="mt-3 h-2 w-full overflow-hidden bg-surface-muted">
            <div className="h-full bg-volt transition-colors" style={{ width: `${task.progress}%` }} />
          </div>
          <p className="mt-2 font-numeric text-xs text-muted">
            {stageHint(task.progress, calibrating)}，本页每 3 秒自动刷新
          </p>
          {/* 进度长时间不动且重新调度失败（如 AI 服务未启动）时才出现操作按钮 */}
          {dispatchError && (
            <>
              {taskErrors}
              {taskActions}
            </>
          )}
        </Card>
      )}

      {task.status === 'FAILED' && (
        <Card className="border-heat/40">
          <p className="font-semibold text-heat">分析失败</p>
          <p className="mt-2 break-all font-numeric text-xs leading-5 text-subtle">{task.error || '未知错误'}</p>
          <p className="mt-3 text-xs text-muted">
            常见原因：视频编码异常 / 文件损坏 / 超出时长上限。可尝试转码为 mp4 或剪辑后重新上传。
          </p>
          {taskErrors}
          {taskActions}
        </Card>
      )}

      {/* 结果区 */}
      {result && (
        <>
          {/* 统计卡片 */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { n: result.rallyCount, label: '回合数', en: 'Rallies' },
              { n: result.totalHits, label: '总击球', en: 'Hits' },
              { n: result.longestRally?.durationSec ?? 0, label: '最长回合', en: 'Longest', unit: 's' },
              { n: result.avgRallySec, label: '场均回合', en: 'Avg', unit: 's' },
            ].map((s) => (
              <Card key={s.en} className="text-center">
                <div className="font-numeric text-3xl font-semibold tabular-nums text-volt">
                  {s.n}
                  {s.unit && <span className="text-sm text-muted">{s.unit}</span>}
                </div>
                <div className="mt-1 text-xs font-bold text-subtle">{s.label}</div>
                <div className="font-numeric text-xs text-muted">{s.en}</div>
              </Card>
            ))}
          </div>

          <p className="font-numeric text-xs text-muted">
            视频 {result.durationSec}s · {result.fps}fps · {result.frames} 帧 · 追踪器{' '}
            <span className="font-bold text-flash">{result.detector}</span> · 有效对打 {result.totalPlaySec}s
          </p>

          {/* 集锦 */}
          {result.highlight && (
            <section>
              <h2 className="mb-3 font-semibold text-content">精彩集锦</h2>
              <Card className="!p-3">
                <video className="w-full" src={`${mediaBase}/highlight.mp4`} controls preload="metadata" />
              </Card>
            </section>
          )}

          {/* F17：AI 标注视频（旧任务无该字段则隐藏） */}
          {annotatedVideo && (
            <section>
              <h2 className="mb-3 font-semibold text-content">标注视频</h2>
              <Card className="!p-3">
                <video
                  className="w-full"
                  src={`${mediaBase}/${annotatedVideo}`}
                  controls
                  preload="metadata"
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="font-numeric text-xs text-muted">
                    AI 已叠加击球轨迹与类型标注
                  </span>
                  <a
                    href={`${mediaBase}/${annotatedVideo}`}
                    download={annotatedVideo}
                    className="button-link border border-volt/50 bg-volt/10 px-3.5 py-1.5 text-xs font-bold text-volt transition-colors hover:bg-volt/20"
                  >
                    下载标注视频
                  </a>
                </div>
              </Card>
            </section>
          )}

          {/* 进阶复盘：热图 / 步法 / 姿态 */}
          {hasInsights && (
            <section className="space-y-4">
              <h2 className="font-semibold text-content">进阶复盘</h2>

              {result.heatmap?.available && (
                <Card>
                  <h3 className="mb-3 font-semibold text-content">📍 落点热图</h3>
                  {/* eslint-disable-next-line @next/next/no-img-element -- 图片来自按任务鉴权的媒体路由，Next 图片优化器不适用 */}
                  <img src={`${mediaBase}/${result.heatmap.image}`} alt="落点热图" className="mx-auto max-w-full border border-edge" />
                  <div className="mt-4 space-y-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-16 shrink-0 text-subtle">近网</span>
                      <div className="h-2 flex-1 bg-surface-muted">
                        <div className="h-full bg-flash" style={{ width: `${result.heatmap.nearNetPct}%` }} />
                      </div>
                      <span className="w-10 shrink-0 text-right font-numeric text-subtle">{result.heatmap.nearNetPct}%</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-16 shrink-0 text-subtle">中场</span>
                      <div className="h-2 flex-1 bg-surface-muted">
                        <div className="h-full bg-volt" style={{ width: `${result.heatmap.midPct}%` }} />
                      </div>
                      <span className="w-10 shrink-0 text-right font-numeric text-subtle">{result.heatmap.midPct}%</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-16 shrink-0 text-subtle">底线</span>
                      <div className="h-2 flex-1 bg-surface-muted">
                        <div className="h-full bg-heat" style={{ width: `${result.heatmap.baselinePct}%` }} />
                      </div>
                      <span className="w-10 shrink-0 text-right font-numeric text-subtle">{result.heatmap.baselinePct}%</span>
                    </div>
                    <p className="mt-2 font-numeric text-xs text-muted">
                      左半场 {result.heatmap.leftPct}% · 右半场 {result.heatmap.rightPct}% · 样本 {result.heatmap.samples}
                    </p>
                  </div>
                </Card>
              )}

              {result.footwork?.available && (
                <Card>
                  <h3 className="mb-1 font-semibold text-content">步法覆盖</h3>
                  <p className="mb-3 font-numeric text-xs text-muted">{result.footwork.note}</p>
                  {/* eslint-disable-next-line @next/next/no-img-element -- 图片来自按任务鉴权的媒体路由，Next 图片优化器不适用 */}
                  <img src={`${mediaBase}/${result.footwork.image}`} alt="步法覆盖" className="mx-auto max-w-full border border-edge" />
                  <div className="mt-4 grid grid-cols-3 gap-1.5 text-center text-xs">
                    {Object.entries(result.footwork.zones ?? {}).map(([zone, pct]) => (
                      <div key={zone} className="border border-edge bg-surface-soft px-2 py-1.5">
                        <div className="font-numeric font-bold text-content">{pct}%</div>
                        <div className="text-xs text-muted">{zone}</div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 font-numeric text-xs text-subtle">
                    估算移动距离 <span className="font-bold text-volt">{result.footwork.distanceM}m</span>
                  </p>
                </Card>
              )}

              {result.pose && (
                <Card>
                  <h3 className="mb-1 font-semibold text-content">姿态分析</h3>
                  <p className="mb-3 font-numeric text-xs text-muted">{result.pose.note}</p>
                  {result.pose.available && (result.pose.snapshots?.length ?? 0) > 0 ? (
                    <>
                      <div className="flex gap-3 overflow-x-auto pb-2">
                        {result.pose.snapshots?.map((s) => (
                          <div key={s.image} className="shrink-0 text-center">
                            {/* eslint-disable-next-line @next/next/no-img-element -- 图片来自按任务鉴权的媒体路由，Next 图片优化器不适用 */}
                            <img
                              src={`${mediaBase}/${s.image}`}
                              alt={`击球瞬间 ${s.time}s`}
                              className="h-40 border border-edge"
                            />
                            <p className="mt-1 font-numeric text-xs text-subtle">
                              {s.time}s{result.pose?.avgElbowDeg ? '' : ''}
                            </p>
                          </div>
                        ))}
                      </div>
                      {result.pose.avgElbowDeg != null && (
                        <p className="mt-2 font-numeric text-xs text-subtle">
                          击球瞬间持拍侧肘关节平均角度{' '}
                          <span className="font-bold text-volt">{result.pose.avgElbowDeg}°</span>
                          （一般高远球击球点肘关节接近伸直，约 150°–180°）
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-muted">{result.pose.note ?? '未能生成姿态快照'}</p>
                  )}
                </Card>
              )}
            </section>
          )}

          {/* F17：击球类型 / 战术板（AI 服务新字段；旧任务没有则整块隐藏） */}
          {shots && <ShotTypeCard shots={shots} />}
          {tactical && (tactical.available || hasInsights) && (
            <TacticalCard tactical={tactical} mediaBase={mediaBase} />
          )}

          {/* 场地标定（进阶复盘入口）：没有洞察结果时展开；已有结果时收起，点「重新标定」再展开 */}
          {showCalibration && (
            <Card className="border-flash/25 bg-flash/[0.03]">
              <h3 className="font-semibold text-content">
                {hasInsights ? '重新标定场地' : '解锁进阶复盘：场地标定'}
              </h3>
              <p className="mt-2 text-sm leading-6 text-subtle">
                在下方首帧上<strong className="text-flash">依次点击场地的四个角</strong>
                （左上 → 右上 → 右下 → 左下），系统据此把球与人的活动映射到标准球场坐标系，
                生成落点热图、步法覆盖与姿态快照。
              </p>
              <div
                className="relative mt-4 cursor-crosshair select-none"
                onClick={handleFrameClick}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- 图片来自按任务鉴权的媒体路由，Next 图片优化器不适用 */}
                <img
                  src={`${mediaBase}/first-frame.jpg`}
                  alt="视频首帧"
                  className="w-full border border-edge"
                  onLoad={(e) =>
                    setImgSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                  }
                  draggable={false}
                />
                {imgSize &&
                  calibPoints.map((p, i) => (
                    <span
                      key={i}
                      className="pointer-events-none absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-volt text-xs font-semibold text-volt-ink"
                      style={{ left: `${(p[0] / imgSize.w) * 100}%`, top: `${(p[1] / imgSize.h) * 100}%` }}
                    >
                      {i + 1}
                    </span>
                  ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span className="font-numeric text-xs text-subtle">
                  {calibPoints.length < 4
                    ? `下一个点：${CALIB_HINTS[calibPoints.length]}`
                    : '四个点已选定 ✓'}
                </span>
                {calibPoints.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={() => setCalibPoints([])} disabled={calibBusy}>
                    重选
                  </Button>
                )}
                {calibPoints.length === 4 && (
                  <Button onClick={submitCalibration} disabled={calibBusy}>
                    {calibBusy ? '提交中…' : '生成洞察 →'}
                  </Button>
                )}
                {hasInsights && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={calibBusy}
                    onClick={() => {
                      setRecalibrating(false);
                      setCalibPoints([]);
                      setCalibMsg('');
                    }}
                  >
                    取消
                  </Button>
                )}
              </div>
              {calibMsg && <p className="mt-3 text-sm text-heat">{calibMsg}</p>}
              <p className="mt-3 font-numeric text-xs leading-4 text-muted">
                提示：点击场地两条边线与底线的四个交点，尽量贴近线的外角
              </p>
            </Card>
          )}
          {hasInsights && !recalibrating && (
            <p className="font-numeric text-xs text-muted">
              {result.calibration &&
                `已标定（[${result.calibration.points.map((p) => p.map(Math.round).join(',')).join('] [')}]）· `}
              <button
                type="button"
                className="text-flash hover:underline"
                onClick={() => setRecalibrating(true)}
              >
                重新标定
              </button>
            </p>
          )}

          {/* 回合列表 */}
          <section>
            <h2 className="mb-3 font-semibold text-content">回合明细（{result.rallies.length}）</h2>
            {result.rallies.length === 0 ? (
              <Empty>未检测到明显回合——建议使用固定机位、球场背景较暗的视频重新拍摄</Empty>
            ) : (
              <div className="space-y-2">
                {result.rallies.map((r) => (
                  <div key={r.index} className="border border-edge bg-panel">
                    <button
                      className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-volt/[0.04]"
                      onClick={() => setOpenRally(openRally === r.index ? null : r.index)}
                    >
                      <span className="font-numeric text-xs font-semibold text-volt">
                        R{String(r.index).padStart(2, '0')}
                      </span>
                      <span className="font-numeric text-xs text-subtle">
                        {r.start}s - {r.end}s
                      </span>
                      <span className="text-subtle">
                        击球 <span className="font-numeric font-bold text-content">{r.hits}</span>
                      </span>
                      <span className="text-muted">{r.durationSec}s</span>
                      {r.clip && (
                        <span className="ml-auto font-numeric text-xs text-flash">
                          {openRally === r.index ? '收起 ▲' : '回放 ▼'}
                        </span>
                      )}
                    </button>
                    {openRally === r.index && r.clip && (
                      <div className="border-t border-edge p-3">
                        <video className="w-full" src={`${mediaBase}/${r.clip}`} controls preload="metadata" />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {terminal && task.status === 'DONE' && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button variant="outline" onClick={() => router.push('/analysis/new')}>
            再分析一段视频
          </Button>
          <Button variant="ghost" onClick={removeTask} disabled={busy}>
            删除任务
          </Button>
        </div>
      )}
      {task.status === 'DONE' && actionError && (
        <p className="text-center text-sm text-heat">{actionError}</p>
      )}
    </div>
  );
}
