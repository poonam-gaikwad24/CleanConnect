import { ComplaintCategory, ComplaintStatus } from '@prisma/client';
import { prisma } from '../config/db';
import { getToiletHealthSummaries } from './toiletHealth.service';

// Module 10 (simplified): one read-only summary for the admin dashboard.
// Everything is computed live from existing tables — no new column, no
// stored metric, so it can never go stale and nothing needed a migration.
//
// Query cost: a fixed, small number of queries regardless of how much data
// exists (counts/groupBy are done in the database; only 5 rows are ever
// fetched in full, for "Recent Complaints").
//
// Definitions:
//  • Open complaints   = PENDING + IN_PROGRESS   (RESOLVED is excluded)
//  • Toilets needing attention = toilets whose EXISTING Module 9 health
//    score (via getToiletHealthSummaries — reused, not reimplemented) has
//    label NEEDS_ATTENTION. Toilets with too little data for a score are
//    not counted as "needing attention" — they are simply unscored.

const ALL_STATUSES: ComplaintStatus[] = ['PENDING', 'IN_PROGRESS', 'RESOLVED'];
const ALL_CATEGORIES: ComplaintCategory[] = Object.values(ComplaintCategory);
const RECENT_COMPLAINTS_LIMIT = 5;
// Health scoring is computed per toilet; for a dashboard summary we only need
// to know how many fall below the threshold, so this caps the work on very
// large toilet tables without needing a stored/cached score.
const MAX_TOILETS_FOR_HEALTH_SCAN = 2000;

export async function getDashboardSummary() {
  const [
    totalToilets,
    totalComplaints,
    statusGroups,
    categoryGroups,
    totalTasks,
    recentComplaints,
  ] = await Promise.all([
    prisma.toilet.count(),
    prisma.complaint.count(),
    prisma.complaint.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.complaint.groupBy({ by: ['category'], _count: { _all: true } }),
    prisma.maintenanceTask.count(),
    prisma.complaint.findMany({
      orderBy: { createdAt: 'desc' },
      take: RECENT_COMPLAINTS_LIMIT,
      select: {
        id: true,
        complaintCode: true,
        category: true,
        status: true,
        createdAt: true,
        toilet: { select: { id: true, cleanConnectId: true, location: true } },
      },
    }),
  ]);

  const statusCount = (s: ComplaintStatus) => statusGroups.find((g) => g.status === s)?._count._all ?? 0;
  const byStatus = ALL_STATUSES.map((status) => ({ status, count: statusCount(status) }));
  const byCategory = ALL_CATEGORIES.map((category) => ({
    category,
    count: categoryGroups.find((g) => g.category === category)?._count._all ?? 0,
  }));
  const open = statusCount('PENDING') + statusCount('IN_PROGRESS');
  const resolved = statusCount('RESOLVED');

  // Toilets needing attention, via the EXISTING Module 9 summary function —
  // the formula itself lives only in utils/toiletHealth.ts and is untouched.
  let toiletsNeedingAttention = 0;
  let healthDataLimited = false;
  const toiletIds = await prisma.toilet.findMany({
    take: MAX_TOILETS_FOR_HEALTH_SCAN + 1,
    select: { id: true },
  });
  if (toiletIds.length > MAX_TOILETS_FOR_HEALTH_SCAN) {
    healthDataLimited = true;
  }
  const scannedIds = toiletIds.slice(0, MAX_TOILETS_FOR_HEALTH_SCAN).map((t) => t.id);
  const summaries = await getToiletHealthSummaries(scannedIds);
  toiletsNeedingAttention = Object.values(summaries).filter((s) => s.label === 'NEEDS_ATTENTION').length;

  return {
    kpis: {
      totalToilets,
      totalComplaints,
      openComplaints: open,
      resolvedComplaints: resolved,
      totalMaintenanceTasks: totalTasks,
      toiletsNeedingAttention,
    },
    charts: { complaintsByStatus: byStatus, complaintsByCategory: byCategory },
    recentComplaints: recentComplaints.map((c) => ({
      id: c.id,
      complaintCode: c.complaintCode,
      toilet: { id: c.toilet.id, cleanConnectId: c.toilet.cleanConnectId, location: c.toilet.location },
      category: c.category,
      status: c.status,
      createdAt: c.createdAt,
    })),
    notes: healthDataLimited
      ? [`"Toilets needing attention" was computed from the first ${MAX_TOILETS_FOR_HEALTH_SCAN} toilets only.`]
      : [],
  };
}
