import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardSummary, getDashboardSummary } from '../api/dashboard';
import { CategoryBadge, ComplaintStatusBadge } from '../components/StatusBadges';
import Alert from '../components/ui/Alert';
import BarChart from '../components/ui/BarChart';
import Card from '../components/ui/Card';
import { AlertTriangleIcon, ClipboardIcon, PinIcon, WrenchIcon } from '../components/ui/icons';
import PageContainer from '../components/ui/PageContainer';
import PageHeader from '../components/ui/PageHeader';
import { EmptyState, LoadingState } from '../components/ui/States';
import { categoryLabel, statusLabel } from '../utils/complaintLabels';

interface KpiCardProps {
  label: string;
  value: number;
  icon: JSX.Element;
  highlight?: boolean;
}

// A KPI is shown as "label: number" text; the amber highlight is only an
// extra cue for a non-zero "needs attention" count, never the only one.
function KpiCard({ label, value, icon, highlight = false }: KpiCardProps) {
  const on = highlight && value > 0;
  return (
    <Card className={on ? 'border-amber-300 bg-amber-50' : ''}>
      <div className="flex items-center gap-3">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
            on ? 'bg-amber-100 text-amber-900' : 'bg-brand-50 text-brand-700'
          }`}
        >
          {icon}
        </span>
        <div>
          <p className="text-2xl font-bold tabular-nums text-slate-900">{value}</p>
          <p className="text-sm text-slate-700">{label}</p>
        </div>
      </div>
    </Card>
  );
}

function AdminDashboard() {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    setError(null);
    getDashboardSummary()
      .then(setData)
      .catch(() => setError('Could not load the dashboard.'))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  return (
    <PageContainer size="wide">
      <PageHeader title="Admin Dashboard" subtitle="An overview of toilets, complaints and maintenance." />

      {loading && <LoadingState label="Loading dashboard…" />}

      {error && (
        <Alert tone="error">
          <p>{error}</p>
          <button type="button" onClick={load} className="btn btn-outline-danger btn-sm mt-2">
            Try again
          </button>
        </Alert>
      )}

      {data && (
        <div className="space-y-6">
          {data.notes.length > 0 && (
            <Alert tone="info">
              {data.notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </Alert>
          )}

          <section aria-label="Key figures" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <KpiCard label="Total Toilets" value={data.kpis.totalToilets} icon={<PinIcon className="h-5 w-5" />} />
            <KpiCard label="Total Complaints" value={data.kpis.totalComplaints} icon={<ClipboardIcon className="h-5 w-5" />} />
            <KpiCard label="Open Complaints" value={data.kpis.openComplaints} icon={<ClipboardIcon className="h-5 w-5" />} />
            <KpiCard label="Resolved Complaints" value={data.kpis.resolvedComplaints} icon={<ClipboardIcon className="h-5 w-5" />} />
            <KpiCard label="Total Maintenance Tasks" value={data.kpis.totalMaintenanceTasks} icon={<WrenchIcon className="h-5 w-5" />} />
            <KpiCard
              label="Toilets Needing Attention"
              value={data.kpis.toiletsNeedingAttention}
              icon={<AlertTriangleIcon className="h-5 w-5" />}
              highlight
            />
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section aria-labelledby="status-chart-heading" className="card p-5">
              <h2 id="status-chart-heading" className="mb-4 text-base font-semibold text-slate-900">
                Complaints by Status
              </h2>
              {data.kpis.totalComplaints === 0 ? (
                <p className="text-sm text-slate-700">No complaints yet.</p>
              ) : (
                <BarChart
                  caption="Number of complaints in each status"
                  data={data.charts.complaintsByStatus.map((s) => ({ label: statusLabel(s.status), count: s.count }))}
                />
              )}
            </section>

            <section aria-labelledby="category-chart-heading" className="card p-5">
              <h2 id="category-chart-heading" className="mb-4 text-base font-semibold text-slate-900">
                Complaints by Category
              </h2>
              {data.kpis.totalComplaints === 0 ? (
                <p className="text-sm text-slate-700">No complaints yet.</p>
              ) : (
                <BarChart
                  caption="Number of complaints in each category"
                  data={data.charts.complaintsByCategory.map((c) => ({ label: categoryLabel(c.category), count: c.count }))}
                />
              )}
            </section>
          </div>

          <section aria-labelledby="recent-heading" className="card">
            <h2 id="recent-heading" className="border-b border-slate-200 p-5 text-base font-semibold text-slate-900">
              Recent Complaints
            </h2>
            {data.recentComplaints.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={<ClipboardIcon className="h-5 w-5" />}
                  title="No complaints yet"
                  description="New complaints will appear here as citizens report them."
                />
              </div>
            ) : (
              <ul className="divide-y divide-slate-200">
                {data.recentComplaints.map((c) => (
                  <li key={c.id}>
                    <Link to={`/complaints/${c.id}`} className="block p-4 hover:bg-slate-50">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-mono text-xs uppercase tracking-wide text-slate-600">
                            Complaint #{c.complaintCode}
                          </p>
                          <p className="mt-0.5 break-words font-semibold text-slate-900">
                            {c.toilet.cleanConnectId ?? 'ID pending'} — {c.toilet.location}
                          </p>
                          <p className="mt-1 text-xs text-slate-600">{new Date(c.createdAt).toLocaleString()}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <CategoryBadge category={c.category} />
                          <ComplaintStatusBadge status={c.status} />
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </PageContainer>
  );
}

export default AdminDashboard;
