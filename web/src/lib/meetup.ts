// 约球公共工具（页面与服务端路由共用）
export const MEETUP_SKILL_LEVELS = ['不限', '新手', '进阶', '高手'] as const;

/** 默认约球时段为 07:00-22:00，结束时刻必须晚于开始时刻。 */
export function isValidMeetupTime(startHour: number, endHour: number): boolean {
  return (
    Number.isInteger(startHour) &&
    startHour >= 7 &&
    startHour < 22 &&
    Number.isInteger(endHour) &&
    endHour > startHour &&
    endHour <= 22
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 约球是否已结束（结束时刻已过） */
export function meetupEnded(date: string, endHour: number): boolean {
  const end = new Date(`${date}T${pad(endHour)}:00:00`).getTime();
  return Number.isNaN(end) || end <= Date.now();
}
