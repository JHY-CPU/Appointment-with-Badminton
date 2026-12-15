// AI 分析服务对接：调度任务、健康检查、媒体目录
import { timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { db } from '@/lib/db';

const AI_SERVICE_URL = (process.env.AI_SERVICE_URL ?? 'http://127.0.0.1:8100').trim();
const AI_TOKEN = process.env.AI_TOKEN ?? '';
const WEB_BASE_URL = (process.env.WEB_BASE_URL ?? 'http://127.0.0.1:3100').trim();

/** 视频与媒体产物的共享目录（web 与 ai 服务指向同一位置） */
export const MEDIA_DIR = process.env.MEDIA_DIR
  ? path.resolve(process.env.MEDIA_DIR)
  : path.join(process.cwd(), 'media');

/**
 * AI 服务地址安全校验（防 SSRF）：
 * - 该 URL 来自部署者的环境变量配置，不含任何用户输入，不是用户可控的 SSRF 面；
 * - 仍做纵深防御：协议仅允许 http/https，禁止凭据/查询/锚点；
 * - host 默认仅允许本机（127.0.0.1 / localhost / ::1）——AI 服务与本应用同机部署的默认形态；
 *   跨机部署时通过 AI_ALLOWED_HOSTS 显式列出内网服务地址（如 192.168.1.20），
 *   避免攻击者篡改环境后借服务端请求探测任意内网地址。
 * - fetch 一律 redirect: 'error'，杜绝重定向绕过；请求路径硬编码，不接受外部拼接。
 */
function resolveServiceUrl(pathname: string): string {
  const u = new URL(AI_SERVICE_URL);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('AI_SERVICE_URL 仅支持 http/https 协议');
  }
  if (u.username || u.password || u.search || u.hash) {
    throw new Error('AI_SERVICE_URL 不应包含凭据、查询参数或锚点');
  }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const allowed = new Set([
    '127.0.0.1',
    'localhost',
    '::1',
    ...(process.env.AI_ALLOWED_HOSTS ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  ]);
  if (!allowed.has(host)) {
    throw new Error('AI_SERVICE_URL 的主机不在允许列表内（默认仅本机，跨机部署请配置 AI_ALLOWED_HOSTS）');
  }
  return `${u.origin}${pathname}`;
}

export interface AiHealth {
  ok: boolean;
  /** AI 服务当前正在运行的任务 ID；null 表示 AI 服务版本过旧、未上报该字段 */
  activeTaskIds: string[] | null;
}

/** AI 服务健康检查，同时带回正在运行的任务 ID（用于识别卡死的任务） */
export async function aiHealth(): Promise<AiHealth> {
  try {
    const res = await fetch(resolveServiceUrl('/healthz'), {
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return { ok: false, activeTaskIds: null };
    const data = (await res.json().catch(() => null)) as { activeTaskIds?: unknown } | null;
    const activeTaskIds = Array.isArray(data?.activeTaskIds)
      ? data.activeTaskIds.filter((x): x is string => typeof x === 'string')
      : null;
    return { ok: true, activeTaskIds };
  } catch {
    return { ok: false, activeTaskIds: null };
  }
}

export interface DispatchResult {
  dispatched: boolean;
  error?: string;
  /** true 表示 AI 确认任务仍在运行，无需（也不会）重新调度 */
  pending?: boolean;
}

/**
 * 把任务下发给 AI 服务。
 * - QUEUED / FAILED：直接调度；
 * - PROCESSING / DISPATCHING：只有 AI 服务确认该任务已不在运行（例如 AI 中途重启、回调丢失）才允许重新调度；
 * - 用「读取时状态」做原子占位，并发触发（页面自动调度 + 手动重试、多标签页）只会下发一次。
 */
export async function dispatchTask(taskId: string): Promise<DispatchResult> {
  const task = await db.analysisTask.findUnique({ where: { id: taskId } });
  if (!task || !task.filePath) return { dispatched: false, error: '任务不存在' };
  if (!['QUEUED', 'FAILED', 'PROCESSING', 'DISPATCHING'].includes(task.status)) {
    return { dispatched: false, error: '任务不在可调度状态' };
  }

  const health = await aiHealth();
  if (!health.ok) {
    return { dispatched: false, error: 'AI 服务未启动（启动方式见 docs/AI服务文档.md）' };
  }
  if (task.status === 'PROCESSING' || task.status === 'DISPATCHING') {
    if (health.activeTaskIds === null) {
      return { dispatched: false, error: 'AI 服务未上报运行状态，无法确认该任务是否仍在分析，请升级 AI 服务后重试' };
    }
    if (health.activeTaskIds.includes(taskId)) {
      // pending：任务确实还在 AI 里跑（只是当前阶段耗时较长），前端不当作故障提示
      return { dispatched: false, error: '任务仍在分析中', pending: true };
    }
  }

  const claimed = await db.analysisTask.updateMany({
    where: { id: taskId, status: task.status },
    data: { status: 'DISPATCHING', error: '' },
  });
  if (claimed.count === 0) return { dispatched: false, error: '任务状态已变化，请刷新页面' };

  try {
    const res = await fetch(resolveServiceUrl('/analyze'), {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'X-AI-Token': AI_TOKEN },
      body: JSON.stringify({
        taskId,
        videoPath: task.filePath,
        mediaDir: MEDIA_DIR,
        callbackBase: WEB_BASE_URL,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`AI 服务返回 ${res.status} ${text.slice(0, 120)}`);
    }
  } catch (e) {
    // 下发失败：回到可调度状态，页面下次加载会自动重试
    await db.analysisTask.updateMany({
      where: { id: taskId, status: 'DISPATCHING' },
      data: { status: task.status === 'PROCESSING' ? 'PROCESSING' : 'QUEUED' },
    });
    return { dispatched: false, error: e instanceof Error ? e.message : '调度失败' };
  }

  // AI 已受理：立即置为分析中，不依赖 AI 的第一条回调
  await db.analysisTask.updateMany({
    where: { id: taskId, status: 'DISPATCHING' },
    data: { status: 'PROCESSING', progress: 0 },
  });
  return { dispatched: true };
}

/** 删除分析任务的落盘文件（上传原件 + 任务媒体目录）；数据库记录由调用方删除 */
export async function removeTaskFiles(task: { id: string; filePath: string }): Promise<void> {
  const uploadsDir = path.join(MEDIA_DIR, 'uploads');
  const uploadPath = path.resolve(task.filePath);
  // 只删上传目录内的文件，防止异常的 filePath 指向别处
  if (uploadPath.startsWith(uploadsDir + path.sep)) {
    await fs.rm(uploadPath, { force: true }).catch(() => {});
  }
  await fs.rm(path.join(MEDIA_DIR, task.id), { recursive: true, force: true }).catch(() => {});
}

/** 校验 AI 回调令牌（常量时间比较，避免时序侧信道；长度不等直接返回 false，不抛错） */
export function verifyAiToken(token: string | null): boolean {
  if (!AI_TOKEN || !token) return false;
  const expected = Buffer.from(AI_TOKEN, 'utf8');
  const actual = Buffer.from(token, 'utf8');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/** 四个场地角点是否围成一个不自交、不共线的凸四边形（任一朝向均可） */
export function isValidQuad(points: [number, number][]): boolean {
  if (points.length !== 4) return false;
  let sign = 0;
  let twiceArea = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % 4];
    const [cx, cy] = points[(i + 2) % 4];
    const cross = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    // 面积过小（点几乎重合或共线）的单应性矩阵不可用
    if (Math.abs(cross) < 200) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign !== 0 && s !== sign) return false;
    sign = s;
    twiceArea += Math.abs(cross);
  }
  return twiceArea >= 2000;
}

/** 三期洞察：转发场地标定请求（4 角点，图像像素坐标） */
export async function calibrateTask(
  taskId: string,
  points: [number, number][],
): Promise<DispatchResult> {
  const task = await db.analysisTask.findUnique({ where: { id: taskId } });
  if (!task || !task.filePath) return { dispatched: false, error: '任务不存在' };
  if (task.status !== 'DONE') return { dispatched: false, error: '请先完成基础分析再进行场地标定' };
  if ((await aiHealth()).ok === false) {
    return { dispatched: false, error: 'AI 服务未启动（启动方式见 docs/AI服务文档.md）' };
  }
  try {
    const res = await fetch(resolveServiceUrl('/calibrate'), {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'X-AI-Token': AI_TOKEN },
      body: JSON.stringify({
        taskId,
        videoPath: task.filePath,
        mediaDir: MEDIA_DIR,
        callbackBase: WEB_BASE_URL,
        points,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { dispatched: false, error: `AI 服务返回 ${res.status} ${text.slice(0, 120)}` };
    }
    // 标定失败不应推翻已完成的基础分析：提交时清掉上一次的失败原因
    await db.analysisTask.updateMany({ where: { id: taskId, status: 'DONE' }, data: { error: '' } });
    return { dispatched: true };
  } catch (e) {
    return { dispatched: false, error: e instanceof Error ? e.message : '标定请求失败' };
  }
}
