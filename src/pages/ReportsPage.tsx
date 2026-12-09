import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileBarChart2, FileSpreadsheet, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest, downloadReportCsv, downloadReportPdf } from '../lib/api.ts';
import { formatDateShort } from '../lib/utils.ts';
import { Button, Card, EmptyState, Input, Select, SkeletonRows } from '../components/ui/primitives.tsx';
import { toast } from 'sonner';

const REPORT_TYPES = [
  'Series Performance Report',
  'Episode Retention Report',
  'Drop-off Analysis Report',
  'Script Intelligence Report',
  'Experiment Results Report',
  'Executive Summary',
] as const;

export function ReportsPage() {
  const { activeWorkspace } = useAuth();
  const queryClient = useQueryClient();

  const [reportType, setReportType] = useState<string>(REPORT_TYPES[0]);
  const [seriesId, setSeriesId] = useState<string>('');
  const [dataSource, setDataSource] = useState<'uploaded' | 'demo' | ''>('');
  const [dateRangeLabel, setDateRangeLabel] = useState<string>('All Available Dates');

  const seriesQuery = useQuery({
    queryKey: ['series', activeWorkspace?.id],
    queryFn: () => apiRequest<{ series: any[] }>('/api/series'),
    enabled: !!activeWorkspace,
  });

  const datasetsQuery = useQuery({
    queryKey: ['datasets-meta', activeWorkspace?.id],
    queryFn: () => apiRequest<any>('/api/analytics/datasets'),
    enabled: !!activeWorkspace,
  });

  const reportsQuery = useQuery({
    queryKey: ['reports', activeWorkspace?.id],
    queryFn: () => apiRequest<{ reports: any[] }>('/api/reports'),
    enabled: !!activeWorkspace,
  });

  const generateMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ report: any }>('/api/reports/generate', {
        method: 'POST',
        body: {
          reportType,
          seriesId: seriesId ? Number(seriesId) : null,
          dataSource: dataSource || datasetsQuery.data?.activeSource || undefined,
          dateRangeLabel,
        },
      }),
    onSuccess: () => {
      toast.success('Report generated and archived');
      queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to generate report'),
  });

  const canGenerate = ['Owner', 'Admin', 'Analyst'].includes(activeWorkspace?.role || '');
  const list = reportsQuery.data?.reports ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Reports</h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Generate executive-ready PDF and CSV reports directly from workspace analytics and Story
          AI recommendations.
        </p>
      </div>

      {/* Report Generator Card */}
      {canGenerate && (
        <Card className="p-5">
          <h2 className="text-base font-semibold text-[#F8FAFC] mb-4">Generate New Report</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Report Type</label>
              <Select value={reportType} onChange={(e) => setReportType(e.target.value)}>
                {REPORT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Series Scope</label>
              <Select value={seriesId} onChange={(e) => setSeriesId(e.target.value)}>
                <option value="">All Studio Series</option>
                {(seriesQuery.data?.series ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Data Source</label>
              <Select
                value={dataSource || datasetsQuery.data?.activeSource || 'uploaded'}
                onChange={(e) => setDataSource(e.target.value as 'uploaded' | 'demo')}
              >
                {datasetsQuery.data?.hasUploadedData && (
                  <option value="uploaded">Uploaded Dataset</option>
                )}
                {datasetsQuery.data?.hasDemoData && (
                  <option value="demo">Simulated Demo Data</option>
                )}
                {!datasetsQuery.data?.hasUploadedData && !datasetsQuery.data?.hasDemoData && (
                  <option value="uploaded">Uploaded Dataset</option>
                )}
              </Select>
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Reporting Period Label</label>
              <Input
                value={dateRangeLabel}
                onChange={(e) => setDateRangeLabel(e.target.value)}
                placeholder="e.g., Q4 2026"
              />
            </div>
            <Button
              onClick={() => generateMutation.mutate()}
              disabled={generateMutation.isPending}
              className="w-full"
            >
              <Plus className="w-4 h-4" />
              {generateMutation.isPending ? 'Building Report...' : 'Generate Report'}
            </Button>
          </div>
        </Card>
      )}

      {/* Archived Reports List */}
      {reportsQuery.isLoading ? (
        <SkeletonRows rows={4} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<FileBarChart2 className="w-5 h-5" />}
          title="No reports generated yet"
          description="Generate a Series Performance, Episode Retention, Drop-off Analysis, or Executive Summary report to download as PDF or CSV."
        />
      ) : (
        <div className="space-y-4">
          {list.map((rep) => {
            const p = rep.payload || {};
            const kpis = p.kpis || p;
            return (
              <Card key={rep.id} className="p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div>
                    <div className="text-xs text-[#94A3B8]">
                      {rep.reportType} · {rep.dateRangeLabel} · Generated{' '}
                      {formatDateShort(rep.createdAt)} ·{' '}
                      <span className="text-[#35A7FF]">{p.dataSource || 'Workspace Data'}</span>
                    </div>
                    <h3 className="text-lg font-semibold text-[#F8FAFC] mt-1">{rep.title}</h3>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        downloadReportCsv(rep);
                        toast.success('Report CSV downloaded');
                      }}
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Download CSV
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        downloadReportPdf(rep);
                        toast.success('Report PDF downloaded');
                      }}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PDF
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-white/[0.06] text-xs font-mono tabular-nums">
                  <div>
                    <div className="font-sans text-[#64748B]">Total Views</div>
                    <div className="text-sm font-semibold text-[#F8FAFC] mt-0.5">
                      {kpis.totalViews != null ? Number(kpis.totalViews).toLocaleString() : 'N/A'}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[#64748B]">Avg Completion</div>
                    <div className="text-sm font-semibold text-[#7C5CFC] mt-0.5">
                      {kpis.avgCompletionRate != null ? `${kpis.avgCompletionRate}%` : 'N/A'}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[#64748B]">Avg Continuation</div>
                    <div className="text-sm font-semibold text-[#35A7FF] mt-0.5">
                      {kpis.avgContinuationRate != null ? `${kpis.avgContinuationRate}%` : 'N/A'}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[#64748B]">Revenue</div>
                    <div className="text-sm font-semibold text-[#21C58E] mt-0.5">
                      {kpis.totalRevenue != null
                        ? `$${Number(kpis.totalRevenue).toLocaleString()}`
                        : 'Not available'}
                    </div>
                  </div>
                </div>

                {Array.isArray(p.keyObservations) && p.keyObservations.length > 0 && (
                  <div className="pt-3 border-t border-white/[0.06] space-y-1 text-xs text-[#94A3B8]">
                    {p.keyObservations.slice(0, 3).map((obs: string, i: number) => (
                      <p key={i}>• {obs}</p>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
