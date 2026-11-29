// 约球公共工具（页面与服务端路由共用）
export const MEETUP_SKILL_LEVELS = ['不限', '新手', '进阶', '高手'] as const;

const pad = (n: number) => String(n).padStart(2, '0');

/** 约球是否已结束（结束时刻已过） */
export function meetupEnded(date: string, endHour: number): boolean {
  const end = new Date(`${date}T${pad(endHour)}:00:00`).getTime();
  return Number.isNaN(end) || end <= Date.now();
}
