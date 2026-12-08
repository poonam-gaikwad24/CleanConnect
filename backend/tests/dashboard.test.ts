// Run:  npx tsx --test tests/dashboard.test.ts
//
// HTTP-level test of the REAL Express app (routes, JWT, ADMIN authorization, controller, service)
// with ONE thing replaced: the Prisma client in src/config/db is swapped for a small in-memory
// stand-in holding a hand-designed dataset. This never touches your PostgreSQL database. It proves
// wiring, authorization and the arithmetic of every KPI/chart figure against known values — it does
// NOT prove the real Prisma/SQL returns identical rows (see docs/dashboard_crosscheck.sql for that).
//
// App code is required inside before(), AFTER the stub is installed (a static import would load the
// real db module too early).
import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

type Row = Record<string, any>;
const D = (s: string) => new Date(s);

// ── dataset ───────────────────────────────────────────────────────
// 4 toilets, deliberately exercising different health outcomes (verified below
// against the REAL calculateToiletHealth, not assumed):
//   t1: good reviews (4.67★ avg) but 3 open complaints  → NEEDS_ATTENTION
//   t2: poor reviews (1.33★ avg), both complaints RESOLVED (one verified) → NEEDS_ATTENTION
//   t3: no reviews, 1 open complaint → FAIR (limited evidence)
//   t4: no reviews, no complaints at all → unscored (not "needing attention")
const toilets: Row[] = [
  { id: 't1', cleanConnectId: 'CC-PMC-0001', location: 'Road 1', ward: 10 },
  { id: 't2', cleanConnectId: 'CC-PMC-0002', location: 'Road 2', ward: 10 },
  { id: 't3', cleanConnectId: 'CC-PMC-0003', location: 'Road 3', ward: 11 },
  { id: 't4', cleanConnectId: null, location: 'Road 4', ward: null },
];
const reviews: Row[] = [
  { id: 'rv1', toiletId: 't1', rating: 5 }, { id: 'rv2', toiletId: 't1', rating: 5 }, { id: 'rv3', toiletId: 't1', rating: 4 },
  { id: 'rv4', toiletId: 't2', rating: 1 }, { id: 'rv5', toiletId: 't2', rating: 1 }, { id: 'rv6', toiletId: 't2', rating: 2 },
];
const complaint = (id: string, n: number, status: string, category: string, toiletId: string, createdAt: string): Row => ({
  id, complaintCode: `CMP-000${n}`, toiletId, status, category, createdAt: D(createdAt),
  // must never leak into the dashboard response:
  userId: 'user-secret', description: 'PRIVATE-DESCRIPTION', imageUrl: 'http://x/private.jpg',
});
const complaints: Row[] = [
  complaint('c1', 1, 'PENDING', 'WATER_SHORTAGE', 't1', '2026-10-05T10:00:00.000Z'),
  complaint('c2', 2, 'IN_PROGRESS', 'CLEANLINESS', 't1', '2026-10-04T09:00:00.000Z'),
  complaint('c3', 3, 'RESOLVED', 'WATER_SHORTAGE', 't2', '2026-10-03T08:00:00.000Z'),
  complaint('c4', 4, 'RESOLVED', 'BROKEN_INFRASTRUCTURE', 't2', '2026-10-02T08:00:00.000Z'),
  complaint('c5', 5, 'PENDING', 'OTHER', 't3', '2026-10-01T08:00:00.000Z'),
  complaint('c6', 6, 'PENDING', 'WATER_SHORTAGE', 't1', '2026-09-30T08:00:00.000Z'), // oldest — must not appear in "recent" (limit 5)
];
const tasks: Row[] = [{ id: 'k1', complaintId: 'c3', status: 'VERIFIED' }];

// ── in-memory Prisma stand-in ───────────────────────────────────────
const calls: string[] = [];
const fakePrisma = {
  __isFake: true,
  toilet: {
    count: async () => { calls.push('toilet.count'); return toilets.length; },
    findMany: async ({ take, select }: Row = {}) => {
      calls.push('toilet.findMany');
      const rows = take ? toilets.slice(0, take) : toilets;
      return select ? rows.map((t) => ({ id: t.id })) : rows;
    },
  },
  complaint: {
    count: async () => { calls.push('complaint.count'); return complaints.length; },
    groupBy: async ({ by }: Row) => {
      calls.push(`complaint.groupBy(${by.join(',')})`);
      const key = by[0];
      const groups = new Map<string, number>();
      for (const c of complaints) groups.set(c[key], (groups.get(c[key]) ?? 0) + 1);
      return [...groups.entries()].map(([val, count]) => ({ [key]: val, _count: { _all: count } }));
    },
    findMany: async ({ orderBy, take, select }: Row) => {
      calls.push('complaint.findMany');
      let rows = [...complaints];
      if (orderBy?.createdAt === 'desc') rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      if (take) rows = rows.slice(0, take);
      return rows.map((c) => ({
        id: c.id, complaintCode: c.complaintCode, category: c.category, status: c.status, createdAt: c.createdAt,
        toilet: (() => {
          const t = toilets.find((x) => x.id === c.toiletId)!;
          return { id: t.id, cleanConnectId: t.cleanConnectId, location: t.location };
        })(),
      }));
    },
  },
  maintenanceTask: {
    count: async () => { calls.push('maintenanceTask.count'); return tasks.length; },
  },
  review: {
    groupBy: async ({ where }: Row) => {
      calls.push('review.groupBy');
      const ids: string[] | undefined = where?.toiletId?.in;
      const rows = reviews.filter((r) => !ids || ids.includes(r.toiletId));
      const byToilet = new Map<string, number[]>();
      for (const r of rows) byToilet.set(r.toiletId, [...(byToilet.get(r.toiletId) ?? []), r.rating]);
      return [...byToilet.entries()].map(([toiletId, ratings]) => ({
        toiletId,
        _avg: { rating: ratings.reduce((a, b) => a + b, 0) / ratings.length },
        _count: { _all: ratings.length },
      }));
    },
  },
  // loadHealthInputs (reused from Module 9) also queries complaints with these shapes:
  // extend the complaint stand-in for groupBy with a `where` filter and findMany for open complaints.
};

// loadHealthInputs calls prisma.complaint.groupBy({ by: ['toiletId'], where }) and
// prisma.complaint.findMany({ where, select: { toiletId, category, status, maintenanceTask } }) too.
// Make the stand-ins generic enough to serve BOTH the dashboard service's calls (by status/category,
// no where) and Module 9's calls (by toiletId, with a where/select shape), without duplicating Module 9's
// own well-tested logic here.
fakePrisma.complaint.groupBy = (async (args: Row) => {
  calls.push(`complaint.groupBy(${args.by.join(',')})`);
  const where = args.where ?? {};
  let rows = complaints.filter((c) => {
    if (where.toiletId?.in && !where.toiletId.in.includes(c.toiletId)) return false;
    if (where.status && c.status !== where.status) return false;
    if (where.maintenanceTask?.is) {
      const t = tasks.find((x) => x.complaintId === c.id);
      if (!t || t.status !== where.maintenanceTask.is.status) return false;
    }
    return true;
  });
  const key = args.by[0];
  const groups = new Map<string, number>();
  for (const c of rows) groups.set(c[key], (groups.get(c[key]) ?? 0) + 1);
  return [...groups.entries()].map(([val, count]) => ({ [key]: val, _count: { _all: count } }));
}) as any;
fakePrisma.complaint.findMany = (async (args: Row) => {
  calls.push('complaint.findMany');
  const where = args.where ?? {};
  let rows = complaints.filter((c) => {
    if (where.toiletId?.in && !where.toiletId.in.includes(c.toiletId)) return false;
    if (where.status?.not && c.status === where.status.not) return false;
    return true;
  });
  if (args.orderBy?.createdAt === 'desc') rows = [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  if (args.take) rows = rows.slice(0, args.take);
  return rows.map((c) => {
    if (args.select?.toilet) {
      // dashboard shape
      const t = toilets.find((x) => x.id === c.toiletId)!;
      return { id: c.id, complaintCode: c.complaintCode, category: c.category, status: c.status, createdAt: c.createdAt, toilet: { id: t.id, cleanConnectId: t.cleanConnectId, location: t.location } };
    }
    // Module 9 health-input shape: { toiletId, category, status, maintenanceTask: { status } | null }
    const task = tasks.find((x) => x.complaintId === c.id);
    return { toiletId: c.toiletId, category: c.category, status: c.status, maintenanceTask: task ? { status: task.status } : null };
  });
}) as any;

// ── harness ───────────────────────────────────────────────────────
let baseUrl = '';
let server: import('node:http').Server;
let tokenFor: (u: { id: string; role: string }) => string;
const realConsoleError = console.error;
const ADMIN = { id: 'u-admin', role: 'ADMIN' };

async function get(path: string, user?: { id: string; role: string }) {
  const res = await fetch(baseUrl + path, { headers: user ? { Authorization: `Bearer ${tokenFor(user)}` } : {} });
  const text = await res.text();
  return { status: res.status, text, body: text ? JSON.parse(text) : null };
}

before(async () => {
  process.env.DATABASE_URL = 'postgresql://stub:stub@localhost:5432/stub'; // never connected to
  process.env.JWT_SECRET = 'test-secret-test-secret-0123456789';
  process.env.FRONTEND_URL = 'http://localhost:5173';
  const dbPath = require.resolve('../src/config/db');
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { prisma: fakePrisma }, children: [], paths: [] } as unknown as NodeJS.Module;
  assert.equal(require('../src/config/db').prisma.__isFake, true, 'Prisma stub was not installed — aborting to protect real data');
  const { app } = require('../src/app') as typeof import('../src/app');
  const { signToken } = require('../src/utils/jwt') as typeof import('../src/utils/jwt');
  tokenFor = (u) => signToken({ sub: u.id, role: u.role as never });
  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  console.error = () => undefined;
});
after(() => { console.error = realConsoleError; server?.close(); });

describe('authorization: GET /api/admin/dashboard is ADMIN-only', () => {
  it('no token → 401', async () => {
    assert.equal((await get('/api/admin/dashboard')).status, 401);
  });
  it('CITIZEN → 403', async () => {
    assert.equal((await get('/api/admin/dashboard', { id: 'u-c', role: 'CITIZEN' })).status, 403);
  });
  it('STAFF → 403', async () => {
    assert.equal((await get('/api/admin/dashboard', { id: 'u-s', role: 'STAFF' })).status, 403);
  });
  it('ADMIN → 200', async () => {
    assert.equal((await get('/api/admin/dashboard', ADMIN)).status, 200);
  });
});

describe('KPI cards — exact figures from the hand-designed dataset', () => {
  it('matches the real database counts', async () => {
    const { body } = await get('/api/admin/dashboard', ADMIN);
    assert.deepEqual(body.kpis, {
      totalToilets: 4,
      totalComplaints: 6,
      openComplaints: 4, //        PENDING c1,c5,c6 (3) + IN_PROGRESS c2 (1)
      resolvedComplaints: 2, //    RESOLVED c3, c4
      totalMaintenanceTasks: 1,
      toiletsNeedingAttention: 2, //  t1 (open complaints outweigh good reviews) and t2 (poor reviews) — see the dedicated test below for the full Module 9 computation
    }, JSON.stringify(body.kpis));
  });

  it('open + resolved + (anything else) accounts for every complaint', async () => {
    const { body } = await get('/api/admin/dashboard', ADMIN);
    assert.equal(body.kpis.openComplaints + body.kpis.resolvedComplaints, body.kpis.totalComplaints);
  });
});

describe('charts — status and category distributions', () => {
  it('complaintsByStatus covers every status, zero-filled, and sums to the total', async () => {
    const { body } = await get('/api/admin/dashboard', ADMIN);
    const byStatus = Object.fromEntries(body.charts.complaintsByStatus.map((s: any) => [s.status, s.count]));
    assert.deepEqual(byStatus, { PENDING: 3, IN_PROGRESS: 1, RESOLVED: 2 });
    assert.equal(body.charts.complaintsByStatus.reduce((s: number, x: any) => s + x.count, 0), body.kpis.totalComplaints);
  });

  it('complaintsByCategory covers every category, zero-filled (OTHER present even if small), and sums to the total', async () => {
    const { body } = await get('/api/admin/dashboard', ADMIN);
    const byCategory = Object.fromEntries(body.charts.complaintsByCategory.map((c: any) => [c.category, c.count]));
    assert.deepEqual(byCategory, { CLEANLINESS: 1, WATER_SHORTAGE: 3, BROKEN_INFRASTRUCTURE: 1, OTHER: 1 });
    assert.equal(body.charts.complaintsByCategory.reduce((s: number, x: any) => s + x.count, 0), body.kpis.totalComplaints);
  });
});

describe('recent complaints — newest first, limited to 5, no private data', () => {
  it('is sorted newest-first and excludes the oldest complaint (c6) given the limit of 5', async () => {
    const { body } = await get('/api/admin/dashboard', ADMIN);
    assert.equal(body.recentComplaints.length, 5);
    assert.deepEqual(body.recentComplaints.map((c: any) => c.complaintCode), ['CMP-0001', 'CMP-0002', 'CMP-0003', 'CMP-0004', 'CMP-0005']);
    assert.equal(body.recentComplaints.some((c: any) => c.complaintCode === 'CMP-0006'), false, 'the 6th-newest complaint must not appear under a limit of 5');
  });

  it('includes toilet location/cleanConnectId for display, and the expected public fields only', async () => {
    const { body } = await get('/api/admin/dashboard', ADMIN);
    const first = body.recentComplaints[0];
    assert.equal(first.complaintCode, 'CMP-0001');
    assert.equal(first.toilet.location, 'Road 1');
    assert.equal(first.toilet.cleanConnectId, 'CC-PMC-0001');
    assert.deepEqual(Object.keys(first).sort(), ['category', 'complaintCode', 'createdAt', 'id', 'status', 'toilet']);
    assert.deepEqual(Object.keys(first.toilet).sort(), ['cleanConnectId', 'id', 'location']);
  });

  it('never exposes the complaint author, description, or photo URL', async () => {
    const { text } = await get('/api/admin/dashboard', ADMIN);
    for (const secret of ['user-secret', 'PRIVATE-DESCRIPTION', 'private.jpg', 'userId', 'description', 'imageUrl']) {
      assert.ok(!text.includes(secret), `response leaked "${secret}"`);
    }
  });
});

describe('toilets needing attention reuses the existing Module 9 scorer (not reimplemented)', () => {
  it("each toilet's label matches calculateToiletHealth given the SAME inputs the dataset implies", () => {
    const { calculateToiletHealth } = require('../src/utils/toiletHealth') as typeof import('../src/utils/toiletHealth');
    const taskOf = (complaintId: string) => tasks.find((t) => t.complaintId === complaintId);
    const inputFor = (toiletId: string) => {
      const rv = reviews.filter((r) => r.toiletId === toiletId);
      const cs = complaints.filter((c) => c.toiletId === toiletId);
      return {
        reviewCount: rv.length,
        averageRating: rv.length ? rv.reduce((s, r) => s + r.rating, 0) / rv.length : null,
        totalComplaints: cs.length,
        openComplaints: cs.filter((c) => c.status !== 'RESOLVED').map((c) => ({
          category: c.category, status: c.status, taskStatus: taskOf(c.id)?.status ?? null,
        })),
        verifiedFixes: cs.filter((c) => c.status === 'RESOLVED' && taskOf(c.id)?.status === 'VERIFIED').length,
      };
    };
    const labels = Object.fromEntries(toilets.map((t) => [t.id, calculateToiletHealth(inputFor(t.id) as any).label]));
    assert.equal(labels.t1, 'NEEDS_ATTENTION', 'good reviews, but 3 open complaints');
    assert.equal(labels.t2, 'NEEDS_ATTENTION', 'poor reviews');
    assert.equal(labels.t3, 'FAIR', 'one open complaint, no reviews');
    assert.equal(labels.t4, null, 'no data at all — unscored, never counted as attention');
  });

  it('the dashboard KPI equals the number of toilets whose real score is NEEDS_ATTENTION', async () => {
    const { body } = await get('/api/admin/dashboard', ADMIN);
    assert.equal(body.kpis.toiletsNeedingAttention, 2);
  });
});

describe('efficiency: a small, fixed number of queries', () => {
  it('does not grow with the number of complaints or toilets', async () => {
    calls.length = 0;
    await get('/api/admin/dashboard', ADMIN);
    const firstRunQueries = calls.length;
    assert.ok(firstRunQueries > 0 && firstRunQueries <= 20, `unexpectedly many queries: ${calls.join(', ')}`);

    // The real test of "doesn't grow": double the toilet count (each with no
    // reviews/complaints, so Module 9 still has to process them) and confirm
    // the query COUNT stays the same — only row counts inside each query grow.
    const extra = Array.from({ length: 50 }, (_, i) => ({ id: `extra-${i}`, cleanConnectId: null, location: 'x', ward: null }));
    toilets.push(...extra);
    calls.length = 0;
    try {
      await get('/api/admin/dashboard', ADMIN);
    } finally {
      toilets.splice(toilets.length - extra.length, extra.length);
    }
    assert.equal(calls.length, firstRunQueries, '50 more toilets must not add extra queries');
  });
});

describe('empty dataset: zeros and empty lists, not errors', () => {
  it('returns 200 with all-zero KPIs when nothing exists', async () => {
    const savedT = [...toilets]; const savedC = [...complaints]; const savedTk = [...tasks]; const savedR = [...reviews];
    toilets.length = 0; complaints.length = 0; tasks.length = 0; reviews.length = 0;
    try {
      const { status, body } = await get('/api/admin/dashboard', ADMIN);
      assert.equal(status, 200);
      assert.deepEqual(body.kpis, {
        totalToilets: 0, totalComplaints: 0, openComplaints: 0, resolvedComplaints: 0,
        totalMaintenanceTasks: 0, toiletsNeedingAttention: 0,
      });
      assert.deepEqual(body.recentComplaints, []);
      assert.ok(body.charts.complaintsByStatus.every((s: any) => s.count === 0));
    } finally {
      toilets.push(...savedT); complaints.push(...savedC); tasks.push(...savedTk); reviews.push(...savedR);
    }
  });
});
