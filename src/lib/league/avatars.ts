import { prisma } from "@/lib/db";

/** Sleeper team logo (or owner's account avatar) for each roster in a league. */
export async function teamAvatars(leagueId: string): Promise<Record<number, string | null>> {
  const [rosters, users] = await Promise.all([
    prisma.roster.findMany({ where: { leagueId }, select: { rosterId: true, ownerId: true } }),
    prisma.leagueUser.findMany({ where: { leagueId }, select: { userId: true, avatar: true } }),
  ]);
  const byUser = new Map(users.map((u) => [u.userId, u.avatar]));
  return Object.fromEntries(rosters.map((r) => [r.rosterId, r.ownerId ? byUser.get(r.ownerId) ?? null : null]));
}
