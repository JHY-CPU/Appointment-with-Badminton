// 展示用文案与格式化工具（客户端/服务端通用，禁止引入服务端依赖）
import type { MatchDTO } from '@/lib/tournament/dto';

export const STATUS_LABELS: Record<string, string> = {
  REGISTRATION: '报名中',
  GROUPING: '编组中',
  SCHEDULED: '待开赛',
  IN_PROGRESS: '进行中',
  FINISHED: '已结束',
};

export const STATUS_COLORS: Record<string, string> = {
  REGISTRATION: 'bg-volt/15 text-volt',
  GROUPING: 'bg-amber-400/15 text-amber-300',
  SCHEDULED: 'bg-flash/15 text-flash',
  IN_PROGRESS: 'bg-heat/15 text-heat',
  FINISHED: 'bg-surface-muted text-subtle',
};

export const TYPE_LABELS: Record<string, string> = {
  SINGLES: '单打',
  DOUBLES: '双打',
  MIXED: '混双',
};

export const FORMAT_LABELS: Record<string, string> = {
  ROUND_ROBIN: '单循环',
  KNOCKOUT: '单淘汰',
  GROUP_KNOCKOUT: '小组赛+淘汰赛',
  TEAM: '团体对抗赛',
};

export const MATCH_STATUS_LABELS: Record<string, string> = {
  PENDING: '待前序',
  READY: '待开赛',
  IN_PROGRESS: '进行中',
  FINISHED: '已结束',
  WALKOVER: '判负',
};

export const REG_STATUS_LABELS: Record<string, string> = {
  PENDING: '待审核',
  APPROVED: '已通过',
  WITHDRAWN: '已撤销',
};

export const FORUM_CATEGORIES = ['约球', '装备', '赛事', '教学', '闲聊'] as const;

export function rulesLabel(rulesId: string): string {
  return rulesId === 'BWF_15' ? '3×15 新规' : '3×21 旧规';
}

/** 比分摘要：完成局 + 进行中当前局（主队分在前） */
export function formatScore(m: MatchDTO): string {
  const parts = m.score.games.map((g) => `${g.a}-${g.b}`);
  if (m.status === 'IN_PROGRESS') parts.push(`${m.score.current.a}-${m.score.current.b}`);
  return parts.join('  ');
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '待定';
  const d = new Date(iso);
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** 淘汰赛轮次命名：最后一轮=决赛，倒数第二=半决赛，再往前=1/4决赛 */
export function knockoutRoundLabel(round: number, minRound: number, maxRound: number): string {
  const fromEnd = maxRound - round;
  if (fromEnd === 0) return '决赛';
  if (fromEnd === 1) return '半决赛';
  if (fromEnd === 2) return '1/4 决赛';
  return `第 ${round - minRound + 1} 轮`;
}
