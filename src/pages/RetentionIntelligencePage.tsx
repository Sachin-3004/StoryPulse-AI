import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, CheckCircle2, FlaskConical, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatPercent, padEpisode } from '../lib/utils.ts';
import { Button, Card, EmptyState, Select, SkeletonRows } from '../components/ui/primitives.tsx';

export function RetentionIntelligencePage() {
  const { activeWorkspace } = useAuth();
  const navigate = useNavigate();
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  const [tab, setTab] = useState<'all' | 'measured' | 'combined'>('all');

  const seriesQuery = useQuery({
    queryKey: ['series', activeWorkspace?.id],
    queryFn: () => apiRequest<{ series: any[] }>('/api/series'),
    enabled: !!activeWorkspace,
  });

  const seriesList = seriesQuery.data?.series ?? [];
  const effectiveSeriesId = selectedSeriesId || (seriesList[0]?.id ? String(seriesList[0].id) : '');

  const statsQuery = useQuery({
    queryKey: ['retention-intel', activeWorkspace?.id, effectiveSeriesId],
    queryFn: () => apiRequest<any>(`/api/analytics/series/${effectiveSeriesId}`),
    enabled: !!activeWorkspace && !!effectiveSeriesId,
  });

  const aiInsightsQuery = useQuery({
    queryKey: ['ai-insights', activeWorkspace?.id, effectiveSeriesId],
    queryFn: () =>
      apiRequest<{ insights: any[] }>(
        `/api/ai/insights${effectiveSeriesId ? `?seriesId=${effectiveSeriesId}` : ''}`
      ),
    enabled: !!activeWorkspace,
  });

  const stats = statsQuery.data?.seriesStats;
  const deterministicInsights: any[] = statsQuery.data?.insights ?? [];
  const combinedInsights: any[] = aiInsightsQuery.data?.insights ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Retention Intelligence</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Separates deterministic statistical measurements from AI-synthesized script correlations
            and testable creative hypotheses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="w-56">
            <Select
              value={effectiveSeriesId}
              onChange={(e) => setSelectedSeriesId(e.target.value)}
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
              { id: 'combined', label: 'Script + Data' },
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

      {statsQuery.isLoading ? (
        <SkeletonRows rows={5} />
      ) : !stats ? (
        <EmptyState
          icon={<Activity className="w-5 h-5" />}
          title="No intelligence signals computed yet"
          description="Select a series with imported episode analytics to run drop-off detection, continuation spread analysis, and paywall diagnostics."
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
                Std Dev: {stats.stdDevCompletionRate !== null ? `±${stats.stdDevCompletionRate} pp` : 'N/A'}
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

          {/* Section 2: Combined Script + Audience Hypotheses */}
          {(tab === 'all' || tab === 'combined') && (
            <Card className="p-5">
              <div className="pb-4 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#F8FAFC]">
                    2. Combined Script + Audience Hypotheses
                  </h2>
                  <p className="text-xs text-[#94A3B8] mt-0.5">
                    Observational correlations between Story AI script evidence and measured
                    retention — never presented as proven causation.
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => navigate('/story-ai')}>
                  <Sparkles className="w-3.5 h-3.5" />
                  Analyze More Scripts
                </Button>
              </div>

              {combinedInsights.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#94A3B8]">
                  Run Story AI analysis on an episode script and click “Correlate Data” to generate
                  combined hypotheses.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {combinedInsights.map((ins) => (
                    <div key={ins.id} className="py-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[11px] text-[#35A7FF] font-mono">
                            {ins.seriesTitle}
                            {ins.episodeNumber ? ` · ${padEpisode(ins.episodeNumber)}` : ''} ·
                            Confidence: {ins.confidenceLevel} · Correlation Hypothesis
                          </div>
                          <h3 className="text-sm font-semibold text-[#F8FAFC] mt-0.5">
                            {ins.title}
                          </h3>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            navigate(
                              `/experiments?seriesId=${ins.seriesId || effectiveSeriesId}${
                                ins.episodeId ? `&episodeId=${ins.episodeId}` : ''
                              }`
                            )
                          }
                        >
                          <FlaskConical className="w-3.5 h-3.5" />
                          Test in Experiment Lab
                        </Button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div>
                          <div className="text-[#64748B] font-medium">Measured Fact (Analytics)</div>
                          <p className="text-[#CBD5E1] mt-1 leading-relaxed">
                            {ins.measuredEvidence}
                          </p>
                        </div>
                        <div>
                          <div className="text-[#64748B] font-medium">Script Evidence (Text)</div>
                          <p className="text-[#CBD5E1] mt-1 leading-relaxed">
                            {ins.scriptEvidence}
                          </p>
                        </div>
                      </div>

                      <div className="text-xs text-[#94A3B8] leading-relaxed">
                        <strong className="text-[#F8FAFC]">Editorial Hypothesis:</strong>{' '}
                        {ins.combinedInterpretation}
                      </div>
                      <div className="text-xs text-[#21C58E] leading-relaxed">
                        <strong>Suggested Experiment:</strong> {ins.suggestedExperiment}
                      </div>
                    </div>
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
