import apiClient from './client';
import type { ComplaintCategory, ComplaintStatus } from './complaints';

// Module 10 (simplified): one summary endpoint, ADMIN-only on the backend.

export interface DashboardKpis {
  totalToilets: number;
  totalComplaints: number;
  openComplaints: number;
  resolvedComplaints: number;
  totalMaintenanceTasks: number;
  toiletsNeedingAttention: number;
}

export interface StatusCount {
  status: ComplaintStatus;
  count: number;
}

export interface CategoryCount {
  category: ComplaintCategory;
  count: number;
}

export interface RecentComplaint {
  id: string;
  complaintCode: string;
  toilet: { id: string; cleanConnectId: string | null; location: string };
  category: ComplaintCategory;
  status: ComplaintStatus;
  createdAt: string;
}

export interface DashboardSummary {
  kpis: DashboardKpis;
  charts: {
    complaintsByStatus: StatusCount[];
    complaintsByCategory: CategoryCount[];
  };
  recentComplaints: RecentComplaint[];
  notes: string[];
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const { data } = await apiClient.get<DashboardSummary>('/admin/dashboard');
  return data;
}
