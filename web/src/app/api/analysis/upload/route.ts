import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { BodyTooLargeError, ok, fail, rejectLargeBody, withBodyLimit, readFormData } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/ratelimit';
import { MEDIA_DIR, dispatchTask } from '@/lib/ai';

const MAX_SIZE = 200 * 1024 * 1024; // 200MB
// multipart 边界与表单字段占用余量
const MAX_BODY_SIZE = MAX_SIZE + 1024 * 1024;
const ALLOWED_EXT = ['.mp4', '.mov', '.m4v', '.avi'];

/** 上传打球视频并创建分析任务 */
async function __POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 上传/分析是重资源操作：每用户 10 分钟内最多 5 次
  if (!rateLimit(`analysis:upload:${user.id}`, 5, 10 * 60 * 1000)) {
    return fail('上传过于频繁，请稍后再试', 429);
  }

  const tooLarge = rejectLargeBody(req, MAX_BODY_SIZE);
  if (tooLarge) return tooLarge;

  let form: FormData;
  try {
    form = await readFormData(req, MAX_BODY_SIZE);
  } catch (e) {
    if (e instanceof BodyTooLargeError) throw e;
    return fail('请求格式错误');
  }
  const file = form.get('file');
  if (!(file instanceof File)) return fail('请选择视频文件');

  const ext = path.extname(file.name).toLowerCase() || '.mp4';
  if (!ALLOWED_EXT.includes(ext)) return fail('仅支持 mp4 / mov / m4v / avi 格式');
  if (file.size > MAX_SIZE) return fail('视频文件不能超过 200MB');
  if (file.size === 0) return fail('文件为空');

  // 可选：关联赛事/比赛（绑定后该分析在赛事详情页公开可见）。
  // 只允许关联自己参加的比赛 / 自己参赛的赛事：否则任何人都能把视频挂到别人的赛事页上。
  const isAdmin = user.role === 'ADMIN';
  const tournamentId = typeof form.get('tournamentId') === 'string' ? String(form.get('tournamentId')) : null;
  const matchId = typeof form.get('matchId') === 'string' ? String(form.get('matchId')) : null;
  let linkedTournamentId: string | null = null;
  let linkedMatchId: string | null = null;
  if (matchId) {
    const match = await db.match.findUnique({
      where: { id: matchId },
      select: {
        id: true,
        tournamentId: true,
        tournament: { select: { organizerId: true } },
        homeTeam: { select: { player1Id: true, player2Id: true } },
        awayTeam: { select: { player1Id: true, player2Id: true } },
      },
    });
    if (!match) return fail('关联的比赛不存在');
    const plays = [match.homeTeam, match.awayTeam].some(
      (team) => !!team && [team.player1Id, team.player2Id].includes(user.id),
    );
    if (!plays && !isAdmin && match.tournament.organizerId !== user.id) {
      return fail('只能关联自己参加的比赛', 403);
    }
    linkedMatchId = match.id;
    linkedTournamentId = match.tournamentId;
  } else if (tournamentId) {
    const tournament = await db.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, organizerId: true },
    });
    if (!tournament) return fail('关联赛事不存在');
    const reg = await db.registration.findUnique({
      where: { tournamentId_userId: { tournamentId: tournament.id, userId: user.id } },
      select: { status: true },
    });
    const isParticipant = reg?.status === 'APPROVED';
    if (!isParticipant && !isAdmin && tournament.organizerId !== user.id) {
      return fail('只能关联自己参赛的赛事', 403);
    }
    linkedTournamentId = tournament.id;
  }

  const task = await db.analysisTask.create({
    data: {
      userId: user.id,
      filename: file.name.slice(0, 120),
      tournamentId: linkedTournamentId,
      matchId: linkedMatchId,
    },
  });

  const uploadsDir = path.join(MEDIA_DIR, 'uploads');
  await mkdir(uploadsDir, { recursive: true });
  const savePath = path.join(uploadsDir, `${task.id}${ext}`);

  try {
    await pipeline(
      Readable.fromWeb(file.stream() as unknown as NodeWebReadableStream),
      createWriteStream(savePath),
    );
  } catch {
    await db.analysisTask.delete({ where: { id: task.id } }).catch(() => {});
    return fail('文件保存失败，请重试');
  }

  await db.analysisTask.update({ where: { id: task.id }, data: { filePath: savePath } });
  const dispatch = await dispatchTask(task.id);

  return ok({ id: task.id, dispatched: dispatch.dispatched, dispatchError: dispatch.error }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
