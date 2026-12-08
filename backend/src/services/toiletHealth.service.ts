import { ComplaintStatus, TaskStatus } from '@prisma/client';
import { prisma } from '../config/db';
import {
  assembleHealthInputs,
  calculateToiletHealth,
  summarizeHealth,
  ToiletHealth,
  ToiletHealthInput,
  ToiletHealthSummary,
} from '../utils/toiletHealth';
import { getToiletById } from './toilet.service';

// Module 9: loads the existing Review / Complaint / MaintenanceTask
// data for a set of toilets and hands it to the pure scorer in
// utils/toiletHealth.ts. No new table or column: the score is
// computed on demand from existing rows, so it can never be stale
// (same reasoning as Review's averageRating in Module 8).
//
// Query cost is FOUR queries total, however many toilets are asked
// for (the batch endpoint caps at 50), never per-toilet:
//   1. review    groupBy toiletId  → avg rating + count
//   2. complaint groupBy toiletId  → total complaints (evidence)
//   3. complaint findMany          → ONLY open complaints (+ task status)
//   4. complaint groupBy toiletId  → RESOLVED with a VERIFIED task
// All filter on toiletId / status, which are already indexed
// (@@index([toiletId]), @@index([status]) on Complaint; @@index
// ([toiletId]) on Review). Open complaints are the only rows pulled
// into Node, and they are bounded by what is currently unresolved.
//
// Exported so Module 10 (admin analytics) can reuse the exact same
// loading + scoring path instead of re-implementing it.
export async function loadHealthInputs(
  toiletIds: string[]
): Promise<Map<string, ToiletHealthInput>> {
  if (toiletIds.length === 0) return new Map();

  const [reviewGroups, complaintGroups, openComplaints, verifiedGroups] = await Promise.all([
    prisma.review.groupBy({
      by: ['toiletId'],
      where: { toiletId: { in: toiletIds } },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    prisma.complaint.groupBy({
      by: ['toiletId'],
      where: { toiletId: { in: toiletIds } },
      _count: { _all: true },
    }),
    prisma.complaint.findMany({
      where: { toiletId: { in: toiletIds }, status: { not: ComplaintStatus.RESOLVED } },
      select: {
        toiletId: true,
        category: true,
        status: true,
        maintenanceTask: { select: { status: true } },
      },
    }),
    prisma.complaint.groupBy({
      by: ['toiletId'],
      where: {
        toiletId: { in: toiletIds },
        status: ComplaintStatus.RESOLVED,
        maintenanceTask: { is: { status: TaskStatus.VERIFIED } },
      },
      _count: { _all: true },
    }),
  ]);

  return assembleHealthInputs(
    toiletIds,
    reviewGroups.map((g) => ({
      toiletId: g.toiletId,
      averageRating: g._avg.rating,
      count: g._count._all,
    })),
    complaintGroups.map((g) => ({ toiletId: g.toiletId, count: g._count._all })),
    openComplaints.map((c) => ({
      toiletId: c.toiletId,
      category: c.category,
      status: c.status,
      taskStatus: c.maintenanceTask?.status ?? null,
    })),
    verifiedGroups.map((g) => ({ toiletId: g.toiletId, count: g._count._all }))
  );
}

export interface ToiletHealthResult {
  toiletId: string;
  cleanConnectId: string | null;
  health: ToiletHealth;
}

// Accepts the Toilet id or its cleanConnectId, like every other
// toilet-scoped lookup. Throws AppError 404 if there is no such toilet.
export async function getToiletHealth(idOrCleanConnectId: string): Promise<ToiletHealthResult> {
  const toilet = await getToiletById(idOrCleanConnectId);
  const inputs = await loadHealthInputs([toilet.id]);
  const input = inputs.get(toilet.id);

  return {
    toiletId: toilet.id,
    cleanConnectId: toilet.cleanConnectId,
    health: calculateToiletHealth(input as ToiletHealthInput),
  };
}

// Lightweight scores for a list page. Keyed by Toilet.id; ids that do
// not match an existing toilet are simply omitted (never reported as
// "insufficient data", which would wrongly imply the toilet exists).
export async function getToiletHealthSummaries(
  toiletIds: string[]
): Promise<Record<string, ToiletHealthSummary>> {
  if (toiletIds.length === 0) return {};

  const existing = await prisma.toilet.findMany({
    where: { id: { in: toiletIds } },
    select: { id: true },
  });
  const existingIds = existing.map((t) => t.id);
  const inputs = await loadHealthInputs(existingIds);

  const result: Record<string, ToiletHealthSummary> = {};
  for (const id of existingIds) {
    result[id] = summarizeHealth(calculateToiletHealth(inputs.get(id) as ToiletHealthInput));
  }
  return result;
}
