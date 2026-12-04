import type { NextRequest } from 'next/server';
import ExcelJS from 'exceljs';
import { fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { computeVenueStats } from '@/lib/venue-stats';

type Params = { params: Promise<{ id: string }> };

const HEADER_FILL = {
  type: 'pattern' as const,
  pattern: 'solid' as const,
  fgColor: { argb: 'FF111827' },
};
const HEADER_FONT = { bold: true, color: { argb: 'FFD6FF3F' } };

function styleHeader(row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
  });
  row.height = 22;
}

function setWidths(ws: ExcelJS.Worksheet, widths: number[]) {
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 去掉文件名中的非法字符（含路径分隔符），并收敛空白 */
function safeFileToken(value: string): string {
  return value
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '')
    .slice(0, 40);
}

/**
 * 场馆利用率 Excel 导出（仅管理员）。
 * GET /api/venues/[id]/stats/export?from=YYYY-MM-DD&to=YYYY-MM-DD
 * 三张工作表：汇总 / 按日期 / 按时段。
 */
export async function GET(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (user.role !== 'ADMIN') return fail('仅管理员可导出场馆利用率', 403);

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const stats = await computeVenueStats(id, searchParams.get('from'), searchParams.get('to'));
  if (!stats) return fail('场馆不存在', 404);

  const venueName = stats.venue.name;
  const perDayCapacity = stats.courtCount * (stats.closeHour - stats.openHour);

  const wb = new ExcelJS.Workbook();
  wb.creator = '羽你有约';

  // Sheet1 汇总
  const summary = wb.addWorksheet('汇总');
  summary.addRow(['场馆', '统计周期', '天数', '容量小时', '已约小时', '利用率', '预约数']);
  styleHeader(summary.getRow(1));
  summary.addRow([
    venueName,
    `${stats.from} ~ ${stats.to}`,
    stats.days,
    stats.capacityHours,
    stats.bookedHours,
    `${stats.utilizationPct.toFixed(1)}%`,
    stats.totals.bookings,
  ]);
  setWidths(summary, [16, 26, 8, 12, 12, 10, 10]);

  // Sheet2 按日期（区间内每一天都有一行，补零日也保留）
  const daily = wb.addWorksheet('按日期');
  daily.addRow(['日期', '预约数', '已约小时', '容量小时', '利用率']);
  styleHeader(daily.getRow(1));
  for (const day of stats.byDate) {
    daily.addRow([
      day.date,
      day.bookings,
      day.hours,
      perDayCapacity,
      `${day.utilizationPct.toFixed(1)}%`,
    ]);
  }
  setWidths(daily, [14, 10, 12, 12, 10]);

  // Sheet3 按时段（openHour..closeHour-1 全时段补零）
  const hourly = wb.addWorksheet('按时段');
  hourly.addRow(['时段', '预约数', '已约小时', '利用率']);
  styleHeader(hourly.getRow(1));
  for (const slot of stats.byHour) {
    hourly.addRow([
      `${pad2(slot.hour)}:00-${pad2(slot.hour + 1)}:00`,
      slot.bookings,
      slot.hours,
      `${slot.utilizationPct.toFixed(1)}%`,
    ]);
  }
  setWidths(hourly, [16, 10, 12, 10]);

  const buffer = await wb.xlsx.writeBuffer();
  const safeName = safeFileToken(venueName) || '场馆';
  const filename = `${safeName}-场馆利用率-${stats.from}至${stats.to}.xlsx`;
  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="venue-stats.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}
