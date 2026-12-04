// AI 分析服务对接：调度任务、健康检查、媒体目录
import { timingSafeEqual } from 'node:crypto';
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

export async function aiHealthz(): Promise<boolean> {
  try {
    const res = await fetch(resolveServiceUrl('/healthz'), {
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface DispatchResult {
  dispatched: boolean;
  error?: string;
}

/** 把 QUEUED 任务下发给 AI 服务（幂等：仅 QUEUED 状态可调度） */
export async function dispatchTask(taskId: string): Promise<DispatchResult> {
  const task = await db.analysisTask.findUnique({ where: { id: taskId } });
  if (!task || task.status !== 'QUEUED' || !task.filePath) {
    return { dispatched: false, error: '任务不在可调度状态' };
  }
  if (!(await aiHealthz())) {
    return { dispatched: false, error: 'AI 服务未启动（启动方式见 docs/AI服务文档.md）' };
  }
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
      return { dispatched: false, error: `AI 服务返回 ${res.status} ${text.slice(0, 120)}` };
    }
    return { dispatched: true };
  } catch (e) {
    return { dispatched: false, error: e instanceof Error ? e.message : '调度失败' };
  }
}

/** 校验 AI 回调令牌（常量时间比较，避免时序侧信道；长度不等直接返回 false，不抛错） */
export function verifyAiToken(token: string | null): boolean {
  if (!AI_TOKEN || !token) return false;
  const expected = Buffer.from(AI_TOKEN, 'utf8');
  const actual = Buffer.from(token, 'utf8');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/** 三期洞察：转发场地标定请求（4 角点，图像像素坐标） */
export async function calibrateTask(
  taskId: string,
  points: [number, number][],
): Promise<DispatchResult> {
  const task = await db.analysisTask.findUnique({ where: { id: taskId } });
  if (!task || !task.filePath) return { dispatched: false, error: '任务不存在' };
  if (!(await aiHealthz())) {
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
    return { dispatched: true };
  } catch (e) {
    return { dispatched: false, error: e instanceof Error ? e.message : '标定请求失败' };
  }
}
