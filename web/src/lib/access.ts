import type { Tournament, User } from '@prisma/client';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export interface TournamentAdminContext {
  user: User;
  tournament: Tournament;
}

/** 获取当前用户；未登录返回 null */
export async function requireUser(): Promise<User | null> {
  return getCurrentUser();
}

/** 校验当前用户是否为该赛事的组织者（或系统管理员） */
export async function requireTournamentAdmin(
  tournamentId: string,
): Promise<TournamentAdminContext | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const tournament = await db.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament) return null;
  if (user.role !== 'ADMIN' && tournament.organizerId !== user.id) return null;
  return { user, tournament };
}

export function isTournamentAdmin(tournament: Tournament, user: User | null): boolean {
  if (!user) return false;
  return user.role === 'ADMIN' || tournament.organizerId === user.id;
}
