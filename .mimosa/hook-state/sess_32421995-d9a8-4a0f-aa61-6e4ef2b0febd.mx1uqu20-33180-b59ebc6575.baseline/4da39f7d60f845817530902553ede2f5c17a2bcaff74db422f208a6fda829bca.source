import { fail } from '@/lib/api';
import { tournamentWorkbook } from '@/lib/export';

type Params = { params: Promise<{ id: string }> };

/** 赛事成绩册导出（公开，与比分墙同等可见性） */
export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  let result;
  try {
    result = await tournamentWorkbook(id);
  } catch (e) {
    return fail(e instanceof Error ? e.message : '导出失败', 404);
  }

  return new Response(new Uint8Array(result.buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="schedule.xlsx"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
    },
  });
}
