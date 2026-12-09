import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Film,
  Info,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest, downloadReportPdf } from '../lib/api.ts';
import {
  formatCompactNumber,
  formatCurrency,
  formatDuration,
  formatNumber,
  formatPercent,
} from '../lib/utils.ts';
import { Button, Card, EmptyState, Input, Select, SkeletonRows } from '../components/ui/primitives.tsx';
import { CsvImportModal } from '../components/analytics/CsvImportModal.tsx';
import { DataSourceBanner, type DataSourceOption } from '../components/analytics/DataSourceBanner.tsx';
import { PilotChecklistCard } from '../components/pilot/PilotChecklistCard.tsx';
import { toast } from 'sonner';

const TOOLTIP_STYLE = {
  backgroundColor: '#10172A',
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#F8FAFC',
};

export function OverviewPage() {
  const { activeWorkspace } = useAuth();
  const navigate = useNavigate();
  const [seriesId, setSeriesId] = useState<string>('');
  const [episodeId, setEpisodeId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [dataSource, setDataSource] = useState<DataSourceOption | ''>('');
  const [importId, setImportId] = useState<string>('');
  const [importOpen, setImportOpen] = useState(false);

  const queryParams = new URLSearchParams();
  if (seriesId) queryParams.set('seriesId', seriesId);
  if (episodeId) queryParams.set('episodeId', episodeId);
  if (startDate) queryParams.set('startDate', startDate);
  if (endDate) queryParams.set('endDate', endDate);
  if (dataSource) queryParams.set('dataSource', dataSource);
  if (importId) queryParams.set('importId', importId);

  const overviewQuery = useQuery({
    queryKey: ['overview', activeWorkspace?.id, seriesId, episodeId, startDate, endDate, dataSource, importId],
    queryFn: () => apiRequest<any>(`/api/dashboard/overview?${queryParams.toString()}`),
    enabled: !!activeWorkspace,
  });

  const downloadExecReport = useMutation({
    mutationFn: () =>
      apiRequest<{ report: any }>('/api/reports/generate', {
        method: 'POST',
        body: {
          reportType: 'Executive Summary',
          seriesId: seriesId ? Number(seriesId) : null,
          episodeId: episodeId ? Number(episodeId) : null,
          dataSource: dataSource || overviewQuery.data?.dataSourceMeta?.activeSource || undefined,
          importId: importId ? Number(importId) : null,
          dateRangeLabel:
            startDate || endDate
              ? `${startDate || 'Start'} to ${endDate || 'Present'}`
              : 'All Available Dates',
        },
      }),
    onSuccess: (res) => {
      downloadReportPdf(res.report);
      toast.success('Executive Summary PDF downloaded');
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to export report'),
  });

  const data = overviewQuery.data;
  const kpis = data?.kpis;
  const charts = data?.charts;
  const seriesList: any[] = data?.filters?.seriesList ?? [];
  const episodesList: any[] = data?.filters?.episodesList ?? [];
  const filteredEpisodes = seriesId
    ? episodesList.filter((e) => String(e.seriesId) === seriesId)
    : episodesList;

  const canImport = ['Owner', 'Admin', 'Analyst'].includes(activeWorkspace?.role || '');

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Executive Overview</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Track episode retention, viewer drop-offs, continuation, and monetization performance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canImport && (
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="w-4 h-4" />
              Import CSV
            </Button>
          )}
          <Button
            onClick={() => downloadExecReport.mutate()}
            disabled={downloadExecReport.isPending || !data}
          >
            <Download className="w-4 h-4" />
            {downloadExecReport.isPending ? 'Generating...' : 'Download Report'}
          </Button>
        </div>
      </div>

      {/* Explicit Data Source Indicator & Switcher */}
      <DataSourceBanner
        meta={data?.dataSourceMeta}
        selectedSource={dataSource}
        onSourceChange={setDataSource}
        selectedImportId={importId}
        onImportIdChange={setImportId}
        metricDefinitions={data?.metricDefinitions}
      />

      {/* Guided Studio Pilot Onboarding & Readiness */}
      <PilotChecklistCard defaultExpanded={false} />

      {/* Filter Bar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Series</label>
            <Select
              value={seriesId}
              onChange={(e) => {
                setSeriesId(e.target.value);
                setEpisodeId('');
              }}
            >
              <option value="">All Studio Series</option>
              {seriesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Episode</label>
            <Select value={episodeId} onChange={(e) => setEpisodeId(e.target.value)}>
              <option value="">All Episodes</option>
              {filteredEpisodes.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  Ep {String(ep.episodeNumber).padStart(2, '0')} — {ep.title}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">From Date</label>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">To Date</label>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                setSeriesId('');
                setEpisodeId('');
                setStartDate('');
                setEndDate('');
              }}
            >
              Reset Filters
            </Button>
          </div>
        </div>

        {data?.periodComparison && (
          <div className="mt-3 pt-3 border-t border-white/[0.06] flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#94A3B8]">
            <span>Period comparison ({data.periodComparison.label}):</span>
            {data.periodComparison.completionDelta !== null && (
              <span
                className={
                  data.periodComparison.completionDelta >= 0
                    ? 'text-[#21C58E] font-mono tabular-nums inline-flex items-center gap-1'
                    : 'text-[#F06464] font-mono tabular-nums inline-flex items-center gap-1'
                }
              >
                {data.periodComparison.completionDelta >= 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                Completion {data.periodComparison.completionDelta >= 0 ? '+' : ''}
                {data.periodComparison.completionDelta} pp
              </span>
            )}
            {data.periodComparison.continuationDelta !== null && (
              <span
                className={
                  data.periodComparison.continuationDelta >= 0
                    ? 'text-[#21C58E] font-mono tabular-nums inline-flex items-center gap-1'
                    : 'text-[#F06464] font-mono tabular-nums inline-flex items-center gap-1'
                }
              >
                {data.periodComparison.continuationDelta >= 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                Continuation {data.periodComparison.continuationDelta >= 0 ? '+' : ''}
                {data.periodComparison.continuationDelta} pp
              </span>
            )}
          </div>
        )}
      </Card>

      {overviewQuery.isLoading ? (
        <SkeletonRows rows={6} />
      ) : overviewQuery.isError ? (
        <Card className="p-6 text-sm text-[#F06464]">
          Unable to load overview metrics. Please refresh or check your active workspace.
        </Card>
      ) : kpis?.totalSeries === 0 ? (
        <EmptyState
          icon={<Film className="w-5 h-5" />}
          title="No series or analytics in this workspace yet"
          description="Create your first microdrama series and import a CSV analytics export to unlock retention curves, drop-off detection, and Story AI diagnostics."
          action={
            <div className="flex items-center gap-3">
              <Button onClick={() => navigate('/series')}>Create First Series</Button>
            </div>
          }
        />
      ) : (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Total Series" value={formatNumber(kpis.totalSeries)} sub="Active studio catalog" />
            <KpiCard
              label="Total Views"
              value={formatCompactNumber(kpis.totalViews)}
              sub={`${formatNumber(kpis.totalViews)} measured across ${kpis.trackedAnalyticsEpisodes ?? kpis.totalEpisodes} eps`}
            />
            <KpiCard
              label="Avg Completion Rate"
              value={formatPercent(kpis.avgCompletionRate)}
              accent="text-[#7C5CFC]"
              sub="Completed / eligible views"
            />
            <KpiCard
              label="Avg Audience Retention"
              value={formatPercent(kpis.avgRetentionPercent)}
              accent="text-[#35A7FF]"
              sub="Mean across supplied checkpoints"
            />
            <KpiCard
              label="Avg Watch Duration"
              value={formatDuration(kpis.avgWatchDurationSeconds)}
              sub="Across filtered episodes"
            />
            <KpiCard
              label="Next-Episode Continuation"
              value={formatPercent(kpis.avgContinuationRate)}
              accent="text-[#35A7FF]"
              sub="Viewers advancing episodes"
            />
            <KpiCard
              label="Paywall Conversion"
              value={formatPercent(kpis.paywallConversionRate)}
              accent="text-[#21C58E]"
              sub="Paid conversions / paywall views"
            />
            {kpis.estimatedRevenue !== null ? (
              <KpiCard
                label="Total Revenue"
                value={formatCurrency(kpis.estimatedRevenue)}
                accent="text-[#21C58E]"
                sub={data.isDemoDataset ? 'Simulated demo revenue' : 'Supplied revenue rows'}
              />
            ) : (
              <KpiCard
                label="Rewatch Rate"
                value={formatPercent(kpis.avgRewatchRate)}
                sub="Rewatches / eligible views"
              />
            )}
          </div>

          {/* Primary Charts Grid: Retention Trend + Episode Completion Comparison */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-semibold text-[#F8FAFC]">
                    Audience Retention Trend
                  </h2>
                  <p className="text-xs text-[#94A3B8] mt-0.5">
                    10-second hold, 50% midpoint, and full completion rate across episodes
                  </p>
                </div>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={charts.retentionTrend}>
                    <defs>
                      <linearGradient id="compFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#7C5CFC" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#7C5CFC" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis
                      dataKey="episodeLabel"
                      stroke="#64748B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      stroke="#64748B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      formatter={(value: any) => [`${value}%`, '']}
                    />
                    <Area
                      type="monotone"
                      dataKey="retention10s"
                      name="10s Retention"
                      stroke="#35A7FF"
                      strokeWidth={1.75}
                      fill="transparent"
                    />
                    <Area
                      type="monotone"
                      dataKey="completionRate"
                      name="Completion Rate"
                      stroke="#7C5CFC"
                      strokeWidth={2.25}
                      fill="url(#compFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-semibold text-[#F8FAFC]">
                    Episode Completion Comparison
                  </h2>
                  <p className="text-xs text-[#94A3B8] mt-0.5">
                    Color-coded by your studio’s retention thresholds ({activeWorkspace?.retentionStrongThreshold}%+ strong, &lt;{activeWorkspace?.retentionWeakThreshold}% weak)
                  </p>
                </div>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.episodeComparison}>
                    <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke="#64748B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      stroke="#64748B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      formatter={(val: any) => [`${val}%`, 'Completion Rate']}
                    />
                    <Bar dataKey="completionRate" radius={[4, 4, 0, 0]}>
                      {charts.episodeComparison.map((entry: any) => {
                        const color =
                          entry.classification === 'Strong retention'
                            ? '#21C58E'
                            : entry.classification === 'Weak retention'
                              ? '#F06464'
                              : '#7C5CFC';
                        return <Cell key={entry.episodeId} fill={color} />;
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          {/* Secondary Charts Grid: Drop-Off Windows, Continuation, Paywall */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="p-5">
              <h2 className="text-base font-semibold text-[#F8FAFC]">Viewer Drop-Off by Window</h2>
              <p className="text-xs text-[#94A3B8] mt-0.5 mb-4">
                Average percentage-point decline between timeline checkpoints
              </p>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.dropOffByWindow}>
                    <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis dataKey="window" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `-${v}%`} />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      formatter={(val: any) => [`-${val} pp`, 'Avg Drop']}
                    />
                    <Bar dataKey="averageDropPercent" fill="#F06464" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="text-base font-semibold text-[#F8FAFC]">Next-Episode Continuation</h2>
              <p className="text-xs text-[#94A3B8] mt-0.5 mb-4">
                Share of viewers continuing immediately into the following episode
              </p>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={charts.episodeComparison.filter((e: any) => e.continuationRate !== null)}
                  >
                    <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      formatter={(val: any) => [`${val}%`, 'Continuation']}
                    />
                    <Line
                      type="monotone"
                      dataKey="continuationRate"
                      stroke="#35A7FF"
                      strokeWidth={2.25}
                      dot={{ r: 3, fill: '#35A7FF' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="text-base font-semibold text-[#F8FAFC]">Paywall Performance</h2>
              <p className="text-xs text-[#94A3B8] mt-0.5 mb-4">
                Paid conversion rate across episodes with paywall gating data
              </p>
              {charts.paywallEpisodes.length === 0 ? (
                <div className="h-60 flex items-center justify-center text-xs text-[#94A3B8] text-center px-4">
                  Paywall conversion metrics are Not available in the current selection.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={charts.paywallEpisodes}>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                      <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}%`} />
                      <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        formatter={(val: any) => [`${val}%`, 'Paywall Conversion']}
                      />
                      <Bar dataKey="paywallConversionRate" fill="#21C58E" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>

          {/* Measured Intelligence Feed */}
          {data.topInsights?.length > 0 && (
            <Card className="p-5">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/[0.06]">
                <div>
                  <h2 className="text-base font-semibold text-[#F8FAFC]">
                    Measured Retention Signals
                  </h2>
                  <p className="text-xs text-[#94A3B8] mt-0.5">
                    Calculated deterministically from audience records · Zero AI speculation
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => navigate('/intelligence')}>
                  Open Full Intelligence →
                </Button>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {data.topInsights.map((ins: any) => (
                  <div
                    key={ins.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      {ins.severity === 'critical' || ins.severity === 'warning' ? (
                        <AlertTriangle
                          className={`w-4 h-4 mt-0.5 shrink-0 ${
                            ins.severity === 'critical' ? 'text-[#F06464]' : 'text-[#F5B942]'
                          }`}
                        />
                      ) : (
                        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[#35A7FF]" />
                      )}
                      <div>
                        <div className="text-sm font-medium text-[#F8FAFC]">{ins.title}</div>
                        <p className="text-xs text-[#94A3B8] mt-0.5 leading-relaxed">
                          {ins.statement}
                        </p>
                      </div>
                    </div>
                    {ins.episodeId && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigate(`/episodes/${ins.episodeId}`)}
                      >
                        Inspect Episode
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        seriesList={seriesList}
        defaultSeriesId={seriesId ? Number(seriesId) : seriesList[0]?.id}
        onImported={() => setDataSource('uploaded')}
      />
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: string;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="text-xs text-[#94A3B8] font-medium">{label}</div>
      <div
        className={`text-2xl font-semibold font-mono tabular-nums mt-2 ${accent || 'text-[#F8FAFC]'}`}
      >
        {value}
      </div>
      <div className="text-[11px] text-[#64748B] mt-1.5 truncate">{sub}</div>
    </Card>
  );
}
