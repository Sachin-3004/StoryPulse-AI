import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Info,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatPercent, padEpisode } from '../lib/utils.ts';
import { Button, Card, EmptyState, Select, SkeletonRows } from '../components/ui/primitives.tsx';
import {
  DataSourceBanner,
  type DataSourceOption,
} from '../components/analytics/DataSourceBanner.tsx';
import { CorrelationHypothesisCard } from '../components/analytics/CorrelationHypothesisCard.tsx';
import { toast } from 'sonner';

export function RetentionIntelligencePage() {
  const { activeWorkspace } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  const [dataSource, setDataSource] = useState<DataSourceOption | ''>('');
  const [selectedImportId, setSelectedImportId] = useState<string>('');
  const [tab, setTab] = useState<'all' | 'measured' | 'combined'>('all');
  const [showTaxonomy, setShowTaxonomy] = useState<boolean>(false);

  // Run Correlation bar selectors
  const [correlateEpisodeId, setCorrelateEpisodeId] = useState<string>('');
  const [correlateScriptId, setCorrelateScriptId] = useState<string>('');

  const seriesQuery = useQuery({
    queryKey: ['series', activeWorkspace?.id],
    queryFn: () => apiRequest<{ series: any[] }>('/api/series'),
    enabled: !!activeWorkspace,
  });

  const seriesList = seriesQuery.data?.series ?? [];
  const effectiveSeriesId = selectedSeriesId || (seriesList[0]?.id ? String(seriesList[0].id) : '');

  const buildQueryParams = () => {
    const p = new URLSearchParams();
    if (dataSource) p.set('dataSource', dataSource);
    if (selectedImportId) p.set('importId', selectedImportId);
    const qs = p.toString();
    return qs ? `?${qs}` : '';
  };

  const statsQuery = useQuery({
    queryKey: ['retention-intel', activeWorkspace?.id, effectiveSeriesId, dataSource, selectedImportId],
    queryFn: () =>
      apiRequest<any>(`/api/analytics/series/${effectiveSeriesId}${buildQueryParams()}`),
    enabled: !!activeWorkspace && !!effectiveSeriesId,
  });

  const aiInsightsQuery = useQuery({
    queryKey: ['ai-insights', activeWorkspace?.id, effectiveSeriesId, dataSource, selectedImportId],
    queryFn: () => {
      const p = new URLSearchParams();
      if (effectiveSeriesId) p.set('seriesId', effectiveSeriesId);
      if (dataSource) p.set('dataSource', dataSource);
      if (selectedImportId) p.set('importId', selectedImportId);
      return apiRequest<any>(`/api/ai/insights?${p.toString()}`);
    },
    enabled: !!activeWorkspace && !!effectiveSeriesId,
  });

  const stats = statsQuery.data?.seriesStats;
  const deterministicInsights: any[] = statsQuery.data?.insights ?? [];
  const combinedInsights: any[] = aiInsightsQuery.data?.insights ?? [];
  const readinessSummary = aiInsightsQuery.data?.readinessSummary;
  const confidenceTaxonomy: any[] = aiInsightsQuery.data?.confidenceTaxonomy ?? [];
  const readinessEpisodes: any[] = readinessSummary?.episodes ?? [];

  // Default correlation episode selector to first correlation-ready episode
  useEffect(() => {
    if (readinessEpisodes.length === 0) {
      setCorrelateEpisodeId('');
      setCorrelateScriptId('');
      return;
    }
    const stillValid = readinessEpisodes.some((e) => String(e.episodeId) === correlateEpisodeId);
    if (!stillValid) {
      const firstReady = readinessEpisodes.find((e) => e.canCorrelate) ?? readinessEpisodes[0];
      setCorrelateEpisodeId(String(firstReady.episodeId));
      const defaultScript =
        firstReady.scripts?.find((s: any) => s.hasAnalysis) ?? firstReady.scripts?.[0];
      setCorrelateScriptId(defaultScript ? String(defaultScript.id) : '');
    }
  }, [readinessEpisodes, correlateEpisodeId]);

  const selectedReadinessEp = readinessEpisodes.find(
    (e) => String(e.episodeId) === correlateEpisodeId
  );

  // Sync script selector when episode changes
  useEffect(() => {
    if (!selectedReadinessEp) {
      setCorrelateScriptId('');
      return;
    }
    const epScripts: any[] = selectedReadinessEp.scripts ?? [];
    if (!epScripts.some((s) => String(s.id) === correlateScriptId)) {
      const preferred = epScripts.find((s) => s.hasAnalysis) ?? epScripts[0];
      setCorrelateScriptId(preferred ? String(preferred.id) : '');
    }
  }, [selectedReadinessEp, correlateScriptId]);

  const runCorrelationMutation = useMutation({
    mutationFn: () =>
      apiRequest<any>('/api/ai/generate-insights', {
        method: 'POST',
        body: {
          episodeId: Number(correlateEpisodeId),
          ...(correlateScriptId ? { scriptId: Number(correlateScriptId) } : {}),
          ...(dataSource ? { dataSource } : {}),
          ...(selectedImportId ? { importId: Number(selectedImportId) } : {}),
        },
      }),
    onSuccess: (res) => {
      toast.success(`Generated ${res.insights?.length ?? 0} calibrated correlation hypotheses`);
      queryClient.invalidateQueries({ queryKey: ['ai-insights'] });
      queryClient.invalidateQueries({ queryKey: ['story-ai-analysis'] });
    },
    onError: (err: any) => {
      toast.error(err?.message || 'Unable to generate script + retention correlation');
    },
  });

  const canCorrelateRole = ['Owner', 'Admin', 'Analyst', 'Writer'].includes(
    activeWorkspace?.role || ''
  );

  const missingDataEpisodes = readinessEpisodes.filter((e) => !e.canCorrelate);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Retention Intelligence</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Strictly separates deterministic audience measurements from AI screenplay observations,
            observational correlation hypotheses, and recommended experiments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="w-56">
            <Select
              value={effectiveSeriesId}
              onChange={(e) => {
                setSelectedSeriesId(e.target.value);
                setCorrelateEpisodeId('');
                setCorrelateScriptId('');
              }}
            >
              {seriesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-center p-1 rounded-lg bg-[#151E33] border border-white/[0.08]">
            {[
              { id: 'all', label: 'All Signals' },
              { id: 'measured', label: 'Measured Facts' },
              { id: 'combined', label: 'Script + Retention' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as any)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === item.id
                    ? 'bg-[#7C5CFC] text-white'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <DataSourceBanner
        meta={statsQuery.data?.dataSourceMeta}
        selectedSource={dataSource}
        onSourceChange={(src) => {
          setDataSource(src);
          setSelectedImportId('');
        }}
        selectedImportId={selectedImportId}
        onImportIdChange={setSelectedImportId}
        metricDefinitions={statsQuery.data?.metricDefinitions}
      />

      {statsQuery.isLoading ? (
        <SkeletonRows rows={5} />
      ) : !stats ? (
        <EmptyState
          icon={<Activity className="w-5 h-5" />}
          title="No intelligence signals computed yet"
          description="Select a series with imported episode analytics to run drop-off detection, continuation spread analysis, paywall diagnostics, and Script + Retention correlation."
        />
      ) : (
        <>
          {/* Series Statistical Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <Card className="p-4">
              <div className="text-xs text-[#94A3B8]">Mean Completion</div>
              <div className="text-2xl font-mono tabular-nums font-semibold text-[#F8FAFC] mt-1.5">
                {formatPercent(stats.meanCompletionRate)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1 font-mono">
                Std Dev:{' '}
                {stats.stdDevCompletionRate !== null ? `±${stats.stdDevCompletionRate} pp` : 'N/A'}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-[#94A3B8]">Mean Continuation</div>
              <div className="text-2xl font-mono tabular-nums font-semibold text-[#35A7FF] mt-1.5">
                {formatPercent(stats.meanContinuationRate)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Across measured transitions</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-[#94A3B8]">Strong Episodes</div>
              <div className="text-2xl font-mono tabular-nums font-semibold text-[#21C58E] mt-1.5">
                {stats.strongCount}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                ≥ {statsQuery.data?.thresholds?.strong}% completion
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-[#94A3B8]">Average Episodes</div>
              <div className="text-2xl font-mono tabular-nums font-semibold text-[#F5B942] mt-1.5">
                {stats.averageCount}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Between studio thresholds</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-[#94A3B8]">Weak Episodes</div>
              <div className="text-2xl font-mono tabular-nums font-semibold text-[#F06464] mt-1.5">
                {stats.weakCount}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                &lt; {statsQuery.data?.thresholds?.weak}% completion
              </div>
            </Card>
          </div>

          {/* Section 1: Measured Statistical Insights */}
          {(tab === 'all' || tab === 'measured') && (
            <Card className="p-5">
              <div className="pb-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-[#F8FAFC]">
                    1. Measured Statistical Findings
                  </h2>
                  <p className="text-xs text-[#94A3B8] mt-0.5">
                    Calculated directly from supplied analytics records (drop-off intervals,
                    episode deltas, continuation spread, paywall bottlenecks)
                  </p>
                </div>
                <span className="text-xs font-mono text-[#21C58E] shrink-0">
                  Measured Fact · Deterministic
                </span>
              </div>

              {deterministicInsights.length === 0 ? (
                <p className="py-6 text-xs text-[#94A3B8]">
                  Not enough comparative episode records yet to surface statistical anomalies.
                </p>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {deterministicInsights.map((item) => (
                    <div
                      key={item.id}
                      className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5 max-w-3xl">
                        <div className="flex items-center gap-2">
                          {item.severity === 'critical' || item.severity === 'warning' ? (
                            <AlertTriangle
                              className={`w-4 h-4 shrink-0 ${
                                item.severity === 'critical' ? 'text-[#F06464]' : 'text-[#F5B942]'
                              }`}
                            />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#21C58E]" />
                          )}
                          <h3 className="text-sm font-semibold text-[#F8FAFC]">{item.title}</h3>
                        </div>
                        <p className="text-xs text-[#CBD5E1] leading-relaxed">{item.statement}</p>
                        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] font-mono tabular-nums text-[#94A3B8] pt-1">
                          {Object.entries(item.supportingMetrics || {}).map(([k, v]) => (
                            <span key={k}>
                              {k.replace(/([A-Z])/g, ' $1')}:{' '}
                              <strong className="text-[#F8FAFC]">{String(v ?? 'N/A')}</strong>
                            </span>
                          ))}
                        </div>
                      </div>
                      {item.episodeId && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate(`/episodes/${item.episodeId}`)}
                        >
                          Inspect {item.episodeNumber ? padEpisode(item.episodeNumber) : 'Episode'}
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {/* Section 2: Script + Retention Correlation Engine */}
          {(tab === 'all' || tab === 'combined') && (
            <Card className="p-5 space-y-5">
              <div className="pb-4 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#F8FAFC]">
                    2. Script + Retention Correlation Engine
                  </h2>
                  <p className="text-xs text-[#94A3B8] mt-0.5">
                    Links a specific saved script version with your active dataset (
                    {statsQuery.data?.dataSourceMeta?.sourceLabel || 'Active Dataset'}) across 4
                    separated evidence sections — never claiming causation.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowTaxonomy((v) => !v)}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Evidence Levels
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => navigate('/story-ai')}>
                    <Sparkles className="w-3.5 h-3.5" />
                    Open Story AI
                  </Button>
                </div>
              </div>

              {/* Calibrated Evidence Confidence Taxonomy Legend */}
              {showTaxonomy && confidenceTaxonomy.length > 0 && (
                <div className="p-4 rounded-lg bg-[#0B1020] border border-white/[0.08] space-y-2.5 text-xs">
                  <div className="font-semibold text-[#F8FAFC]">
                    Evidence Confidence Taxonomy (Non-Causal)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {confidenceTaxonomy.map((t) => (
                      <div
                        key={t.level}
                        className="p-3 rounded-lg bg-[#151E33]/60 border border-white/[0.06] space-y-1"
                      >
                        <div className="font-mono font-semibold text-[#35A7FF]">{t.level}</div>
                        <p className="text-[11px] text-[#94A3B8] leading-relaxed">{t.meaning}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Run Correlation Bar (Episode + Saved Script Version + Active Dataset) */}
              {canCorrelateRole && readinessEpisodes.length > 0 && (
                <div className="p-4 rounded-lg bg-[#0B1020] border border-white/[0.08] space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-end gap-3">
                    <div className="flex-1 min-w-[200px]">
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        Episode to Correlate
                      </label>
                      <Select
                        value={correlateEpisodeId}
                        onChange={(e) => setCorrelateEpisodeId(e.target.value)}
                      >
                        {readinessEpisodes.map((ep) => (
                          <option key={ep.episodeId} value={ep.episodeId}>
                            {padEpisode(ep.episodeNumber)} — {ep.episodeTitle}{' '}
                            {ep.canCorrelate ? '(Ready)' : '(Missing inputs)'}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="flex-1 min-w-[200px]">
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        Saved Script Version
                      </label>
                      <Select
                        value={correlateScriptId}
                        onChange={(e) => setCorrelateScriptId(e.target.value)}
                        disabled={!selectedReadinessEp?.scripts?.length}
                      >
                        {selectedReadinessEp?.scripts?.length ? (
                          selectedReadinessEp.scripts.map((s: any) => (
                            <option key={s.id} value={s.id}>
                              v{s.versionNumber} — {s.versionLabel}{' '}
                              {s.hasAnalysis ? '(Analysed)' : '(Not analysed)'}
                            </option>
                          ))
                        ) : (
                          <option value="">No script uploaded yet</option>
                        )}
                      </Select>
                    </div>

                    <Button
                      disabled={
                        runCorrelationMutation.isPending ||
                        !selectedReadinessEp?.canCorrelate
                      }
                      onClick={() => runCorrelationMutation.mutate()}
                    >
                      <Sparkles className="w-4 h-4" />
                      {runCorrelationMutation.isPending
                        ? 'Correlating...'
                        : 'Run Correlation'}
                    </Button>
                  </div>

                  {/* Explicit Missing-Data Explanation for Selected Episode */}
                  {selectedReadinessEp && !selectedReadinessEp.canCorrelate && (
                    <div className="p-3 rounded-lg bg-[#F5B942]/10 border border-[#F5B942]/30 text-xs text-[#F5B942] space-y-1">
                      <div className="font-semibold flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        Cannot run correlation on {padEpisode(selectedReadinessEp.episodeNumber)}{' '}
                        until missing data is supplied:
                      </div>
                      <ul className="space-y-0.5 pl-5 list-disc text-[11px]">
                        {selectedReadinessEp.missingRequirements.map((msg: string, i: number) => (
                          <li key={i}>{msg}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Series Coverage Summary */}
                  {readinessSummary && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8] pt-1 border-t border-white/[0.06]">
                      <span className="inline-flex items-center gap-1.5">
                        <Info className="w-3.5 h-3.5 text-[#35A7FF]" />
                        Series readiness ({statsQuery.data?.dataSourceMeta?.sourceLabel}):{' '}
                        <strong className="text-[#F8FAFC]">
                          {readinessSummary.readyCount}/{readinessSummary.totalEpisodes}
                        </strong>{' '}
                        episodes ready · {readinessSummary.withAnalyticsCount} with analytics ·{' '}
                        {readinessSummary.withAnalysisCount} with analysed scripts
                      </span>
                      {missingDataEpisodes.length > 0 && (
                        <button
                          type="button"
                          onClick={() => navigate('/story-ai')}
                          className="text-[#35A7FF] hover:text-[#60BEFF]"
                        >
                          Upload/analyse missing scripts →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Generated Correlation Hypotheses (Strict 4-Section Layout) */}
              {aiInsightsQuery.isLoading ? (
                <SkeletonRows rows={4} />
              ) : combinedInsights.length === 0 ? (
                <div className="py-8 px-4 rounded-lg bg-[#0B1020] border border-white/[0.06] text-center space-y-2">
                  <p className="text-xs text-[#CBD5E1] font-medium">
                    No correlation hypotheses generated yet for{' '}
                    {statsQuery.data?.dataSourceMeta?.sourceLabel || 'this dataset'}.
                  </p>
                  <p className="text-xs text-[#94A3B8] max-w-xl mx-auto">
                    Select an episode with both measured analytics and an analysed script version
                    above, then click <strong className="text-[#F8FAFC]">Run Correlation</strong> to
                    generate evidence-calibrated hypotheses.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-white/[0.08]">
                  {combinedInsights.map((ins) => (
                    <CorrelationHypothesisCard
                      key={ins.id}
                      insight={ins}
                      onTestExperiment={() =>
                        navigate(
                          `/experiments?seriesId=${ins.seriesId || effectiveSeriesId}${
                            ins.episodeId ? `&episodeId=${ins.episodeId}` : ''
                          }`
                        )
                      }
                    />
                  ))}
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
