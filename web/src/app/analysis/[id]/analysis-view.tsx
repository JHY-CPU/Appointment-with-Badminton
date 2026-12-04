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
      <span className="w-14 shrink-0 text-xs text-slate-400">{label}</span>
      <div className="h-2 flex-1 overflow-hidden bg-white/10">
        <div className={`h-full ${bar}`} style={{ width: `${value}%` }} />
      </div>
      <span className="w-10 shrink-0 text-right font-mono text-xs text-slate-300">{value}%</span>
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
        <h3 className="font-black text-white">🎯 击球类型</h3>
        <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
          共 {total} 次击球
        </span>
      </div>
      {total === 0 ? (
        <p className="text-sm text-slate-500">未识别到击球——建议使用固定机位、光线充足的视频重试</p>
      ) : (
        <div className="space-y-2.5">
          {SHOT_TYPES.map((shot) => {
            const count = shots.counts[shot.key];
            const pct = Math.round((count / total) * 100);
            return (
              <div key={shot.key} className="flex items-center gap-2.5">
                <span className="w-14 shrink-0 text-xs font-bold text-slate-300">{shot.label}</span>
                <div className="h-2.5 flex-1 overflow-hidden bg-white/10">
                  <div className={`h-full ${shot.bar}`} style={{ width: `${pct}%` }} />
                </div>
                <span className="w-12 shrink-0 text-right font-mono text-xs text-slate-300">
                  {count} 次
                </span>
                <span className="w-10 shrink-0 text-right font-mono text-[10px] text-slate-500">
                  {pct}%
                </span>
              </div>
            );
          })}
        </div>
      )}
      {eventCount > 0 && (
        <p className="mt-3 font-mono text-[10px] text-slate-600">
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
        <h3 className="mb-1 font-black text-white">🧭 战术板</h3>
        <p className="text-sm leading-6 text-slate-400">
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
        <h3 className="font-black text-white">🧭 战术板</h3>
        {tactical.note && (
          <span className="font-mono text-[10px] text-slate-500">{tactical.note}</span>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        {tactical.leftRight && (
          <div className="space-y-2">
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
              左右半场
            </div>
            <RatioBar label="左半场" pct={tactical.leftRight.leftPct} bar="bg-flash" />
            <RatioBar label="右半场" pct={tactical.leftRight.rightPct} bar="bg-volt" />
          </div>
        )}
        {tactical.frontBack && (
          <div className="space-y-2">
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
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
            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
              击球平均位置 · 首帧叠加
            </span>
            <span className="font-mono text-[10px] text-slate-600">圆点大小随击球次数</span>
          </div>
          <div className="relative overflow-hidden border border-edge">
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
              <span key={s.key} className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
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
  const dispatchTriedRef = useRef(false);
  const [dispatchError, setDispatchError] = useState('');
  const router = useRouter();

  // 三期：场地标定
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [calibPoints, setCalibPoints] = useState<[number, number][]>([]);
  const [calibBusy, setCalibBusy] = useState(false);
  const [calibMsg, setCalibMsg] = useState('');

  const refresh = useCallback(async () => {
    try {
      setTask(await api<TaskView>(`/api/analysis/${initial.id}`));
    } catch {
      // 轮询失败静默重试
    }
  }, [initial.id]);

  useEffect(() => {
    if (task.status !== 'QUEUED' && task.status !== 'PROCESSING') return;
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [task.status, refresh]);

  // QUEUED 状态自动尝试调度一次（AI 服务上线后自愈）
  useEffect(() => {
    if (task.status !== 'QUEUED' || dispatchTriedRef.current) return;
    const t = setTimeout(async () => {
      dispatchTriedRef.current = true;
      try {
        const r = await api<{ dispatched: boolean; error?: string }>(`/api/analysis/${initial.id}/dispatch`, {
          method: 'POST',
        });
        if (!r.dispatched && r.error) setDispatchError(r.error);
      } catch {
        // 静默，轮询会继续
      }
      void refresh();
    }, 500);
    return () => clearTimeout(t);
  }, [task.status, initial.id, refresh]);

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
        setCalibPoints([]);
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

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/analysis" className="inline-block font-mono text-xs text-slate-500 hover:text-volt">
        ← 返回任务列表
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Analysis</p>
          <h1 className="mt-1 text-xl font-black text-white">{task.filename || '未命名视频'}</h1>
          {task.createdAt && (
            <p className="mt-1 font-mono text-xs text-slate-600">
              上传于 {new Date(task.createdAt).toLocaleString('zh-CN')}
            </p>
          )}
        </div>
      </div>

      {/* 状态区 */}
      {task.status === 'QUEUED' && (
        <Card>
          <div className="flex items-center gap-3">
            <span className="live-dot inline-block h-2.5 w-2.5 rounded-full bg-flash" />
            <div>
              <p className="font-black text-white">排队等待分析…</p>
              <p className="mt-1 font-mono text-xs text-slate-500">
                {dispatchError || '已加入队列，AI 服务就绪后自动开始'}
              </p>
            </div>
          </div>
        </Card>
      )}

      {task.status === 'PROCESSING' && (
        <Card>
          <p className="font-black text-white">
            <span className="live-dot mr-2 inline-block h-2.5 w-2.5 rounded-full bg-heat" />
            正在分析（{task.progress}%）
          </p>
          <div className="mt-3 h-2 w-full overflow-hidden bg-white/10">
            <div className="h-full bg-volt transition-all" style={{ width: `${task.progress}%` }} />
          </div>
          <p className="mt-2 font-mono text-xs text-slate-500">
            {task.progress > 45 ? '三期洞察生成中（热图 / 步法 / 姿态）…' : '追踪球体 → 切分回合 → 统计击球 → 生成集锦'}
            ，本页每 3 秒自动刷新
          </p>
        </Card>
      )}

      {task.status === 'FAILED' && (
        <Card className="border-heat/40">
          <p className="font-black text-heat">分析失败</p>
          <p className="mt-2 break-all font-mono text-xs leading-5 text-slate-400">{task.error || '未知错误'}</p>
          <p className="mt-3 text-xs text-slate-500">
            常见原因：视频编码异常 / 文件损坏。可尝试转码为 mp4 后重新上传。
          </p>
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
                <div className="font-mono text-3xl font-black tabular-nums text-volt">
                  {s.n}
                  {s.unit && <span className="text-sm text-slate-500">{s.unit}</span>}
                </div>
                <div className="mt-1 text-xs font-bold text-slate-300">{s.label}</div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-slate-600">{s.en}</div>
              </Card>
            ))}
          </div>

          <p className="font-mono text-xs text-slate-500">
            视频 {result.durationSec}s · {result.fps}fps · {result.frames} 帧 · 追踪器{' '}
            <span className="font-bold text-flash">{result.detector}</span> · 有效对打 {result.totalPlaySec}s
          </p>

          {/* 集锦 */}
          {result.highlight && (
            <section>
              <h2 className="mb-3 font-black text-white">🎬 精彩集锦</h2>
              <Card className="!p-3">
                <video className="w-full" src={`${mediaBase}/highlight.mp4`} controls preload="metadata" />
              </Card>
            </section>
          )}

          {/* F17：AI 标注视频（旧任务无该字段则隐藏） */}
          {annotatedVideo && (
            <section>
              <h2 className="mb-3 font-black text-white">🎬 标注视频</h2>
              <Card className="!p-3">
                <video
                  className="w-full"
                  src={`${mediaBase}/${annotatedVideo}`}
                  controls
                  preload="metadata"
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="font-mono text-[10px] text-slate-500">
                    AI 已叠加击球轨迹与类型标注
                  </span>
                  <a
                    href={`${mediaBase}/${annotatedVideo}`}
                    download={annotatedVideo}
                    className="clip-corner-sm border border-volt/50 bg-volt/10 px-3.5 py-1.5 text-xs font-bold text-volt transition-colors hover:bg-volt/20"
                  >
                    ⬇ 下载标注视频
                  </a>
                </div>
              </Card>
            </section>
          )}

          {/* 三期洞察：热图 / 步法 / 姿态 */}
          {hasInsights && (
            <section className="space-y-4">
              <h2 className="font-black text-white">🧠 三期洞察</h2>

              {result.heatmap?.available && (
                <Card>
                  <h3 className="mb-3 font-black text-white">📍 落点热图</h3>
                  <img src={`${mediaBase}/${result.heatmap.image}`} alt="落点热图" className="mx-auto max-w-full border border-edge" />
                  <div className="mt-4 space-y-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-16 shrink-0 text-slate-400">近网</span>
                      <div className="h-2 flex-1 bg-white/10">
                        <div className="h-full bg-flash" style={{ width: `${result.heatmap.nearNetPct}%` }} />
                      </div>
                      <span className="w-10 shrink-0 text-right font-mono text-slate-300">{result.heatmap.nearNetPct}%</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-16 shrink-0 text-slate-400">中场</span>
                      <div className="h-2 flex-1 bg-white/10">
                        <div className="h-full bg-volt" style={{ width: `${result.heatmap.midPct}%` }} />
                      </div>
                      <span className="w-10 shrink-0 text-right font-mono text-slate-300">{result.heatmap.midPct}%</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-16 shrink-0 text-slate-400">底线</span>
                      <div className="h-2 flex-1 bg-white/10">
                        <div className="h-full bg-heat" style={{ width: `${result.heatmap.baselinePct}%` }} />
                      </div>
                      <span className="w-10 shrink-0 text-right font-mono text-slate-300">{result.heatmap.baselinePct}%</span>
                    </div>
                    <p className="mt-2 font-mono text-[10px] text-slate-500">
                      左半场 {result.heatmap.leftPct}% · 右半场 {result.heatmap.rightPct}% · 样本 {result.heatmap.samples}
                    </p>
                  </div>
                </Card>
              )}

              {result.footwork?.available && (
                <Card>
                  <h3 className="mb-1 font-black text-white">👟 步法覆盖</h3>
                  <p className="mb-3 font-mono text-[10px] text-slate-500">{result.footwork.note}</p>
                  <img src={`${mediaBase}/${result.footwork.image}`} alt="步法覆盖" className="mx-auto max-w-full border border-edge" />
                  <div className="mt-4 grid grid-cols-3 gap-1.5 text-center text-xs">
                    {Object.entries(result.footwork.zones ?? {}).map(([zone, pct]) => (
                      <div key={zone} className="border border-edge bg-black/20 px-2 py-1.5">
                        <div className="font-mono font-bold text-slate-200">{pct}%</div>
                        <div className="text-[10px] text-slate-500">{zone}</div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 font-mono text-xs text-slate-400">
                    估算移动距离 <span className="font-bold text-volt">{result.footwork.distanceM}m</span>
                  </p>
                </Card>
              )}

              {result.pose && (
                <Card>
                  <h3 className="mb-1 font-black text-white">🤸 姿态分析</h3>
                  <p className="mb-3 font-mono text-[10px] text-slate-500">{result.pose.note}</p>
                  {result.pose.available && (result.pose.snapshots?.length ?? 0) > 0 ? (
                    <>
                      <div className="flex gap-3 overflow-x-auto pb-2">
                        {result.pose.snapshots?.map((s) => (
                          <div key={s.image} className="shrink-0 text-center">
                            <img
                              src={`${mediaBase}/${s.image}`}
                              alt={`击球瞬间 ${s.time}s`}
                              className="h-40 border border-edge"
                            />
                            <p className="mt-1 font-mono text-[10px] text-slate-400">
                              {s.time}s{result.pose?.avgElbowDeg ? '' : ''}
                            </p>
                          </div>
                        ))}
                      </div>
                      {result.pose.avgElbowDeg != null && (
                        <p className="mt-2 font-mono text-xs text-slate-400">
                          击球瞬间持拍侧肘关节平均角度{' '}
                          <span className="font-bold text-volt">{result.pose.avgElbowDeg}°</span>
                          （一般高远球击球点肘关节接近伸直，约 150°–180°）
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-slate-500">{result.pose.note ?? '未能生成姿态快照'}</p>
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

          {/* 场地标定（三期洞察入口） */}
          {!hasInsights && (
            <Card className="border-l-2 border-l-flash">
              <h3 className="font-black text-white">🧠 解锁三期洞察：场地标定</h3>
              <p className="mt-2 text-sm leading-6 text-slate-400">
                在下方首帧上<strong className="text-flash">依次点击场地的四个角</strong>
                （左上 → 右上 → 右下 → 左下），系统据此把球与人的活动映射到标准球场坐标系，
                生成落点热图、步法覆盖与姿态快照。
              </p>
              <div
                className="relative mt-4 cursor-crosshair select-none"
                onClick={handleFrameClick}
              >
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
                      className="pointer-events-none absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-volt text-[11px] font-black text-volt-ink"
                      style={{ left: `${(p[0] / imgSize.w) * 100}%`, top: `${(p[1] / imgSize.h) * 100}%` }}
                    >
                      {i + 1}
                    </span>
                  ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span className="font-mono text-xs text-slate-400">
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
              </div>
              {calibMsg && <p className="mt-3 text-sm text-heat">{calibMsg}</p>}
              <p className="mt-3 font-mono text-[10px] leading-4 text-slate-600">
                提示：点击场地两条边线与底线的四个交点，尽量贴近线的外角；标定后随时可重新标定
              </p>
            </Card>
          )}
          {hasInsights && result.calibration && (
            <p className="font-mono text-[10px] text-slate-600">
              已标定（[{result.calibration.points.map((p) => p.map(Math.round).join(',')).join('] [')}]）·
              如需重新标定，重新上传视频即可
            </p>
          )}

          {/* 回合列表 */}
          <section>
            <h2 className="mb-3 font-black text-white">回合明细（{result.rallies.length}）</h2>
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
                      <span className="font-mono text-xs font-black text-volt">
                        R{String(r.index).padStart(2, '0')}
                      </span>
                      <span className="font-mono text-xs text-slate-400">
                        {r.start}s - {r.end}s
                      </span>
                      <span className="text-slate-300">
                        击球 <span className="font-mono font-bold text-white">{r.hits}</span>
                      </span>
                      <span className="text-slate-500">{r.durationSec}s</span>
                      {r.clip && (
                        <span className="ml-auto font-mono text-[10px] uppercase tracking-widest text-flash">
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
        <div className="text-center">
          <Button variant="outline" onClick={() => router.push('/analysis/new')}>
            再分析一段视频
          </Button>
        </div>
      )}
    </div>
  );
}
