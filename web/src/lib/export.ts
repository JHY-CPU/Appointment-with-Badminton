// 数据导出：赛事成绩册 / 预约记录（ExcelJS）
import ExcelJS from 'exceljs';
import { db } from '@/lib/db';
import { loadTournamentBundle } from '@/lib/tournament/dto';
import { MATCH_STATUS_LABELS, REG_STATUS_LABELS } from '@/lib/labels';

const HEADER_FILL = {
  type: 'pattern' as const,
  pattern: 'solid' as const,
  fgColor: { argb: 'FF111827' },
};
const HEADER_FONT = { bold: true, color: { argb: 'FFD6FF3F' } };

function styleHeader(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.fill = HEADER_FILL;
    c.font = HEADER_FONT;
  });
  row.height = 22;
}

function setWidths(ws: ExcelJS.Worksheet, widths: number[]) {
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}

function scoreText(
  m: {
    status: string;
    score: { games: { a: number; b: number }[]; current: { a: number; b: number } };
  },
): string {
  if (m.status === 'WALKOVER') return '弃权';
  const done = m.score.games.map((g) => `${g.a}-${g.b}`);
  if (m.status === 'IN_PROGRESS') done.push(`${m.score.current.a}-${m.score.current.b}`);
  return done.join(' ');
}

export async function tournamentWorkbook(
  tournamentId: string,
): Promise<{ buffer: Buffer; filename: string }> {
  // 成绩册只有组织者/管理员能导出，报名名单要包含待审核的
  const bundle = await loadTournamentBundle(tournamentId, { fullRegistrations: true });
  if (!bundle) throw new Error('赛事不存在');

  const wb = new ExcelJS.Workbook();
  wb.creator = '羽你有约';

  // Sheet1 赛程
  const ws = wb.addWorksheet('赛程');
  ws.addRow(['轮次', '阶段', '组别', '场地', '主队', '客队', '比分', '状态', '胜者']);
  styleHeader(ws.getRow(1));
  for (const m of bundle.matches) {
    const winner = m.winnerTeamId
      ? m.winnerTeamId === m.homeTeamId
        ? m.homeName
        : m.awayName
      : '';
    ws.addRow([
      m.round,
      m.stage === 'KNOCKOUT'
        ? '淘汰赛'
        : m.stage === 'TEAM'
          ? '团体赛'
          : bundle.tournament.format === 'ROUND_ROBIN'
            ? '循环赛'
            : '小组赛',
      m.groupName ?? '',
      m.courtNo ?? '',
      m.homeName,
      m.awayName,
      scoreText(m),
      MATCH_STATUS_LABELS[m.status] ?? m.status,
      winner,
    ]);
  }
  setWidths(ws, [8, 10, 8, 8, 18, 18, 22, 10, 18]);

  // Sheet2 排名
  if (bundle.standings.length > 0) {
    const ws2 = wb.addWorksheet('排名');
    ws2.addRow(['组别', '名次', '队伍', '赛', '胜', '负', '局分', '净胜分']);
    styleHeader(ws2.getRow(1));
    for (const g of bundle.standings) {
      for (const r of g.rows) {
        ws2.addRow([
          g.name,
          r.rank,
          r.teamName,
          r.played,
          r.wins,
          r.losses,
          `${r.gamesWon}-${r.gamesLost}`,
          r.pointsFor - r.pointsAgainst,
        ]);
      }
    }
    setWidths(ws2, [8, 8, 18, 6, 6, 6, 10, 10]);
  }

  // Sheet3 报名名单（学号属隐私字段，成绩册不导出）
  const ws3 = wb.addWorksheet('报名名单');
  ws3.addRow(['序号', '姓名', '队伍', '水平分', '状态']);
  styleHeader(ws3.getRow(1));
  const activeRegs = bundle.registrations.filter((r) => r.status !== 'WITHDRAWN');
  activeRegs.forEach((r, i) => {
    ws3.addRow([i + 1, r.name, r.teamName ?? '', r.seedScore, REG_STATUS_LABELS[r.status] ?? r.status]);
  });
  setWidths(ws3, [8, 12, 18, 8, 10]);

  const buffer = await wb.xlsx.writeBuffer();
  const safeName = bundle.tournament.name.replace(/[\\/:*?"<>|]/g, '');
  return { buffer: Buffer.from(buffer), filename: `${safeName}-成绩册.xlsx` };
}

export async function bookingsWorkbook(): Promise<{ buffer: Buffer; filename: string }> {
  const rows = await db.booking.findMany({
    include: {
      venue: { select: { name: true } },
      user: { select: { name: true } },
    },
    orderBy: [{ date: 'desc' }, { startHour: 'asc' }],
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = '羽你有约';
  const ws = wb.addWorksheet('预约记录');
  ws.addRow(['日期', '星期', '场馆', '场地', '时段', '预约人', '备注']);
  styleHeader(ws.getRow(1));
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const pad = (n: number) => String(n).padStart(2, '0');
  for (const b of rows) {
    const wd = new Date(`${b.date}T12:00:00`);
    ws.addRow([
      b.date,
      Number.isNaN(wd.getTime()) ? '' : weekdays[wd.getDay()],
      b.venue.name,
      `${b.courtNo} 号场`,
      `${pad(b.startHour)}:00-${pad(b.endHour)}:00`,
      b.user.name,
      b.note || '',
    ]);
  }
  setWidths(ws, [14, 8, 14, 10, 20, 12, 24]);

  const buffer = await wb.xlsx.writeBuffer();
  return { buffer: Buffer.from(buffer), filename: '场地预约记录.xlsx' };
}
