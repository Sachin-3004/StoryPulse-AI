import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Download, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest, downloadAuthenticatedCsv } from '../lib/api.ts';
import {
  formatDuration,
  formatNumber,
  formatPercent,
  padEpisode,
} from '../lib/utils.ts';
import { Button, Card, EmptyState, Select, SkeletonRows } from '../components/ui/primitives.tsx';
import { CsvImportModal } from '../components/analytics/CsvImportModal.tsx';
import { DataSourceBanner, type DataSourceOption } from '../components/analytics/DataSourceBanner.tsx';
import { toast } from 'sonner';

const COMPARE_COLORS = ['#7C5CFC', '#35A7FF', '#21C58E', '#F5B942'];

export function EpisodeAnalyticsPage() {
  const { activeWorkspace } = useAuth();
  const navigate = useNavigate();
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  const [dataSource, setDataSource] = useState<DataSourceOption | ''>('');
  const [importId, setImportId] = useState<string>('');
  const [comparedEpIds, setComparedEpIds] = useState<number[]>([]);
  const [importOpen, setImportOpen] = useState(false);

  const seriesQuery = useQuery({
    queryKey: ['series', activeWorkspace?.id],
    queryFn: () => apiRequest<{ series: any[] }>('/api/series'),
    enabled: !!activeWorkspace,
  });

  const seriesList = seriesQuery.data?.series ?? [];
  const effectiveSeriesId = selectedSeriesId || (seriesList[0]?.id ? String(seriesList[0].id) : '');

  const analyticsParams = new URLSearchParams();
  if (dataSource) analyticsParams.set('dataSource', dataSource);
  if (importId) analyticsParams.set('importId', importId);

  const analyticsQuery = useQuery({
    queryKey: ['series-analytics', activeWorkspace?.id, effectiveSeriesId, dataSource, importId],
    queryFn: () =>
      apiRequest<any>(
        `/api/analytics/series/${effectiveSeriesId}${
          analyticsParams.toString() ? `?${analyticsParams.toString()}` : ''
        }`
      ),
    enabled: !!activeWorkspace && !!effectiveSeriesId,
  });

  const episodes: any[] = analyticsQuery.data?.episodes ?? [];

  // Default to comparing 3 contrasting episodes (e.g., Ep 01, Ep 04, Ep 09 in demo)
  useEffect(() => {
    if (episodes.length > 0) {
      setComparedEpIds((prev) => {
        const valid = prev.filter((id) => episodes.some((e) => e.episodeId === id));
        if (valid.length > 0) return valid;
        const preferred = episodes.filter((e) => [1, 4, 9].includes(e.episodeNumber));
        if (preferred.length >= 2) return preferred.map((e) => e.episodeId);
        return episodes.slice(0, Math.min(3, episodes.length)).map((e) => e.episodeId);
      });
    }
  }, [episodes]);

  const toggleEpisodeCompare = (epId: number) => {
    setComparedEpIds((prev) => {
      if (prev.includes(epId)) {
        if (prev.length === 1) return prev;
        return prev.filter((id) => id !== epId);
      }
      if (prev.length >= 4) {
        toast.info('Compare up to 4 episodes simultaneously');
        return [...prev.slice(1), epId];
      }
      return [...prev, epId];
    });
  };

  const selectedEpisodes = episodes.filter((e) => comparedEpIds.includes(e.episodeId));

  // Merge timeline labels for multi-episode comparison chart
  const timelineLabels = ['0s', '10s', '25%', '50%', '75%', '100%'];
  const chartData = timelineLabels.map((label) => {
    const row: Record<string, any> = { label };
    for (const ep of selectedEpisodes) {
      const pt = ep.retentionPoints?.find((p: any) => p.label === label);
      row[`ep_${ep.episodeId}`] = pt ? pt.retentionPercent : null;
    }
    return row;
  });

  const primaryEp = selectedEpisodes[0] ?? episodes[0] ?? null;
  const canImport = ['Owner', 'Admin', 'Analyst'].includes(activeWorkspace?.role || '');

  const handleExportCsv = async () => {
    try {
      const qs = new URLSearchParams();
      if (effectiveSeriesId) qs.set('seriesId', effectiveSeriesId);
      if (dataSource) qs.set('dataSource', dataSource);
      await downloadAuthenticatedCsv(
        `/api/analytics/export-csv${qs.toString() ? `?${qs.toString()}` : ''}`,
        'storypulse_episode_analytics.csv'
      );
      toast.success('Analytics CSV exported');
    } catch (err: any) {
      toast.error(err?.message || 'Export failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Episode Analytics</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Compare timestamp retention curves, quantify drop-off intervals, and review episode
            engagement metrics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-56">
            <Select
              value={effectiveSeriesId}
              onChange={(e) => {
                setSelectedSeriesId(e.target.value);
                setComparedEpIds([]);
              }}
            >
              {seriesList.length === 0 && <option value="">No series available</option>}
              {seriesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          </div>
          <Button variant="outline" onClick={handleExportCsv} disabled={episodes.length === 0}>
            <Download className="w-4 h-4" />
            Export CSV
          </Button>
          {canImport && (
            <Button onClick={() => setImportOpen(true)}>
              <Upload className="w-4 h-4" />
              Import CSV
            </Button>
          )}
        </div>
      </div>

      <DataSourceBanner
        meta={analyticsQuery.data?.dataSourceMeta}
        selectedSource={dataSource}
        onSourceChange={setDataSource}
        selectedImportId={importId}
        onImportIdChange={setImportId}
        metricDefinitions={analyticsQuery.data?.metricDefinitions}
      />

      {seriesQuery.isLoading || analyticsQuery.isLoading ? (
        <SkeletonRows rows={6} />
      ) : episodes.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title="No episode analytics available for this series"
          description="Upload a CSV export with views, retention checkpoints, and completion rates to inspect drop-offs and multi-episode curves."
          action={
            canImport ? (
              <Button onClick={() => setImportOpen(true)}>Import Analytics CSV</Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Episode Comparison Selector Strip */}
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="text-xs font-medium text-[#94A3B8]">
                Select 1–4 episodes to overlay on the retention curve comparison
              </div>
              <div className="text-xs text-[#64748B]">
                Workspace thresholds: Strong ≥ {analyticsQuery.data?.thresholds?.strong}% · Weak &lt;{' '}
                {analyticsQuery.data?.thresholds?.weak}% (configurable in Settings)
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {episodes.map((ep) => {
                const idx = comparedEpIds.indexOf(ep.episodeId);
                const active = idx !== -1;
                return (
                  <button
                    key={ep.episodeId}
                    type="button"
                    onClick={() => toggleEpisodeCompare(ep.episodeId)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border whitespace-nowrap ${
                      active
                        ? 'bg-[#7C5CFC]/20 text-white border-[#7C5CFC]'
                        : 'bg-[#0B1020] text-[#94A3B8] border-white/[0.08] hover:text-white'
                    }`}
                  >
                    <span className="font-mono mr-1.5">{padEpisode(ep.episodeNumber)}</span>
                    {ep.episodeTitle}
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Multi-Episode Retention Curve + Drop-Off Breakdown */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <Card className="xl:col-span-8 p-5">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-[#F8FAFC]">
                  Multi-Episode Retention Curve
                </h2>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  Percentage of viewers remaining at supplied episode timeline checkpoints
                </p>
              </div>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis
                      domain={[0, 100]}
                      stroke="#64748B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#10172A',
                        border: '1px solid rgba(255,255,255,0.12)',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                      formatter={(val: any) => [`${val}%`, '']}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                    {selectedEpisodes.map((ep, i) => (
                      <Line
                        key={ep.episodeId}
                        type="monotone"
                        dataKey={`ep_${ep.episodeId}`}
                        name={`${padEpisode(ep.episodeNumber)}: ${ep.episodeTitle}`}
                        stroke={COMPARE_COLORS[i % COMPARE_COLORS.length]}
                        strokeWidth={2.5}
                        dot={{ r: 3.5 }}
                        connectNulls
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="xl:col-span-4 p-5 flex flex-col justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#F8FAFC]">
                  Drop-Off Interval Detail
                </h2>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  {primaryEp
                    ? `${padEpisode(primaryEp.episodeNumber)} — ${primaryEp.episodeTitle}`
                    : 'Select an episode'}
                </p>

                {primaryEp?.dropOffSegments?.length > 0 ? (
                  <div className="mt-4 divide-y divide-white/[0.06]">
                    {primaryEp.dropOffSegments.map((seg: any) => (
                      <div
                        key={`${seg.fromLabel}-${seg.toLabel}`}
                        className="py-3 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-mono text-[#F8FAFC]">
                            {seg.fromLabel} – {seg.toLabel}
                          </div>
                          {seg.isLargestDrop && (
                            <div className="text-[11px] text-[#F06464] mt-0.5">
                              Largest measured decline
                            </div>
                          )}
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div
                            className={`font-semibold ${
                              seg.isLargestDrop ? 'text-[#F06464]' : 'text-[#F8FAFC]'
                            }`}
                          >
                            -{seg.dropPercent} pp ({seg.relativeDropPercent}% rel.)
                          </div>
                          <div className="text-[11px] text-[#64748B]">
                            {seg.fromPercent}% → {seg.toPercent}%
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-10 text-xs text-[#94A3B8]">
                    Retention checkpoints are Not available for this episode.
                  </div>
                )}
              </div>

              {primaryEp && (
                <div className="pt-4 border-t border-white/[0.06] flex justify-end">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate(`/episodes/${primaryEp.episodeId}`)}
                  >
                    Open Full Episode View →
                  </Button>
                </div>
              )}
            </Card>
          </div>

          {/* Full Episode Engagement & Classification Table */}
          <Card className="overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08]">
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                All Episodes Engagement Matrix
              </h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                Missing optional fields are explicitly marked “Not available” rather than estimated.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#10172A] text-[#94A3B8] border-b border-white/[0.06]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Episode</th>
                    <th className="px-4 py-3 font-medium text-right">Views</th>
                    <th className="px-4 py-3 font-medium text-right">Unique</th>
                    <th className="px-4 py-3 font-medium text-right">Avg Watch</th>
                    <th className="px-4 py-3 font-medium text-right">Completion</th>
                    <th className="px-4 py-3 font-medium text-right">Avg Ret.</th>
                    <th className="px-4 py-3 font-medium text-right">Rewatch</th>
                    <th className="px-4 py-3 font-medium text-right">Next-Ep Cont.</th>
                    <th className="px-4 py-3 font-medium text-right">Paywall Conv.</th>
                    <th className="px-5 py-3 font-medium">Classification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {episodes.map((ep) => {
                    const clsStyle =
                      ep.retentionClassification === 'Strong retention'
                        ? 'text-[#21C58E]'
                        : ep.retentionClassification === 'Weak retention'
                          ? 'text-[#F06464]'
                          : 'text-[#F5B942]';
                    return (
                      <tr
                        key={ep.episodeId}
                        onClick={() => navigate(`/episodes/${ep.episodeId}`)}
                        className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                      >
                        <td className="px-5 py-3 font-medium text-[#F8FAFC]">
                          <span className="font-mono text-[#7C5CFC] mr-2">
                            {padEpisode(ep.episodeNumber)}
                          </span>
                          {ep.episodeTitle}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatNumber(ep.views)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                          {formatNumber(ep.uniqueViewers)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                          {formatDuration(ep.averageWatchDurationSeconds)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                          {formatPercent(ep.completionRate)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#CBD5E1]">
                          {formatPercent(ep.averageRetentionPercent)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                          {formatPercent(ep.rewatchRate)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#35A7FF]">
                          {formatPercent(ep.nextEpisodeContinuationRate)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#21C58E]">
                          {formatPercent(ep.paywallConversionRate)}
                        </td>
                        <td className={`px-5 py-3 font-medium ${clsStyle}`}>
                          {ep.retentionClassification}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        seriesList={seriesList.map((s) => ({ id: s.id, title: s.title }))}
        defaultSeriesId={effectiveSeriesId ? Number(effectiveSeriesId) : undefined}
        onImported={() => setDataSource('uploaded')}
      />
    </div>
  );
}
