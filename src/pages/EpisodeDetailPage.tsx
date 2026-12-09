import React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowLeft, FlaskConical, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatDuration, formatNumber, formatPercent, padEpisode } from '../lib/utils.ts';
import { Button, Card, SkeletonRows } from '../components/ui/primitives.tsx';
import { toast } from 'sonner';

export function EpisodeDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { activeWorkspace } = useAuth();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ['episode-detail', activeWorkspace?.id, id],
    queryFn: () => apiRequest<any>(`/api/episodes/${id}`),
    enabled: !!activeWorkspace && !!id,
  });

  const generateCombinedMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/ai/generate-insights', {
        method: 'POST',
        body: { episodeId: Number(id) },
      }),
    onSuccess: () => {
      toast.success('Combined script + audience hypotheses updated');
      queryClient.invalidateQueries({ queryKey: ['episode-detail', activeWorkspace?.id, id] });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to generate combined insights'),
  });

  if (detailQuery.isLoading) return <SkeletonRows rows={6} />;

  const data = detailQuery.data;
  if (!data?.episode) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-[#94A3B8]">Episode not found in this workspace.</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/series')}>
          Back to Series
        </Button>
      </Card>
    );
  }

  const { episode, series, analytics, script, aiAnalysis, combinedInsights } = data;
  const canGenerate = ['Owner', 'Admin', 'Analyst', 'Writer'].includes(activeWorkspace?.role || '');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to={series ? `/series/${series.id}` : '/series'}
          className="inline-flex items-center gap-2 text-xs text-[#94A3B8] hover:text-white"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to {series?.title || 'Series'}
        </Link>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(`/story-ai?episodeId=${episode.id}`)}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Open in Story AI
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate(`/experiments?seriesId=${episode.seriesId}&episodeId=${episode.id}`)}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Create Experiment
          </Button>
        </div>
      </div>

      {/* Header */}
      <div>
        <div className="text-xs text-[#94A3B8]">
          {series?.title} · {padEpisode(episode.episodeNumber)} · {formatDuration(episode.durationSeconds)} ·{' '}
          {episode.endingType}
          {analytics?.isDemoData ? ' · Simulated Demo Data' : ''}
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC] mt-1">{episode.title}</h1>
        {episode.description && (
          <p className="text-sm text-[#94A3B8] mt-1.5 max-w-3xl">{episode.description}</p>
        )}
      </div>

      {/* Measured Audience Metrics + Retention Curve */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <Card className="xl:col-span-7 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-[#F8FAFC]">Measured Retention Curve</h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                {analytics
                  ? `${analytics.retentionClassification} · Completion ${formatPercent(analytics.completionRate)}`
                  : 'No analytics imported for this episode yet'}
              </p>
            </div>
            {analytics && (
              <div className="text-xs font-mono tabular-nums text-[#94A3B8]">
                {formatNumber(analytics.views)} views
              </div>
            )}
          </div>

          {analytics?.retentionPoints?.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={analytics.retentionPoints}>
                  <defs>
                    <linearGradient id="epRetFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#7C5CFC" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#7C5CFC" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}%`} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#10172A',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(val: any) => [`${val}%`, 'Viewers Remaining']}
                  />
                  <Area
                    type="monotone"
                    dataKey="retentionPercent"
                    stroke="#7C5CFC"
                    strokeWidth={2.5}
                    fill="url(#epRetFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-xs text-[#94A3B8]">
              Retention curve checkpoints are Not available for this episode.
            </div>
          )}
        </Card>

        <Card className="xl:col-span-5 p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">Drop-Off Analysis</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5 mb-4">
              Calculated reductions between consecutive retention points
            </p>
            {analytics?.dropOffSegments?.length > 0 ? (
              <div className="divide-y divide-white/[0.06]">
                {analytics.dropOffSegments.map((seg: any) => (
                  <div
                    key={`${seg.fromLabel}-${seg.toLabel}`}
                    className="py-2.5 flex items-center justify-between text-xs"
                  >
                    <span className="text-[#F8FAFC] font-mono">
                      {seg.fromLabel} – {seg.toLabel}
                      {seg.isLargestDrop && (
                        <span className="text-[#F06464] font-sans ml-2">Largest decline</span>
                      )}
                    </span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        seg.isLargestDrop ? 'text-[#F06464]' : 'text-[#94A3B8]'
                      }`}
                    >
                      -{seg.dropPercent}% ({seg.fromPercent}% → {seg.toPercent}%)
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#94A3B8]">Not available</p>
            )}
          </div>

          {analytics && (
            <div className="grid grid-cols-3 gap-3 pt-4 mt-4 border-t border-white/[0.06] text-xs">
              <div>
                <div className="text-[#64748B]">Avg Watch</div>
                <div className="font-mono tabular-nums text-[#F8FAFC] mt-0.5">
                  {formatDuration(analytics.averageWatchDurationSeconds)}
                </div>
              </div>
              <div>
                <div className="text-[#64748B]">Continuation</div>
                <div className="font-mono tabular-nums text-[#35A7FF] mt-0.5">
                  {formatPercent(analytics.nextEpisodeContinuationRate)}
                </div>
              </div>
              <div>
                <div className="text-[#64748B]">Paywall Conv.</div>
                <div className="font-mono tabular-nums text-[#21C58E] mt-0.5">
                  {formatPercent(analytics.paywallConversionRate)}
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Story Beats + Story AI Assessment */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Card className="p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#F8FAFC]">Editorial Story Structure</h2>
          <div className="space-y-3 text-xs divide-y divide-white/[0.06]">
            {[
              ['Opening Hook', episode.openingHook],
              ['Main Conflict', episode.mainConflict],
              ['Emotional Turning Point', episode.emotionalTurningPoint],
              ['Reveal', episode.reveal],
              ['Cliffhanger', episode.cliffhanger],
            ].map(([label, val]) => (
              <div key={label} className="pt-3 first:pt-0">
                <div className="text-[#64748B] font-medium">{label}</div>
                <div className="text-[#F8FAFC] mt-1 leading-relaxed">{val || 'Not recorded'}</div>
              </div>
            ))}
          </div>
          {script && (
            <div className="pt-3 border-t border-white/[0.06] text-xs text-[#94A3B8]">
              Uploaded script: <span className="text-[#F8FAFC] font-mono">{script.fileName}</span> (
              {script.wordCount} words)
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#F8FAFC]">Story AI Editorial Assessment</h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                AI-generated editorial ratings grounded in script text · Not audience measurements
              </p>
            </div>
            {aiAnalysis && analytics && canGenerate && (
              <Button
                variant="secondary"
                size="sm"
                disabled={generateCombinedMutation.isPending}
                onClick={() => generateCombinedMutation.mutate()}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {generateCombinedMutation.isPending ? 'Synthesizing...' : 'Correlate Data'}
              </Button>
            )}
          </div>

          {aiAnalysis ? (
            <div className="space-y-4">
              <p className="text-xs text-[#CBD5E1] leading-relaxed">{aiAnalysis.episodeSummary}</p>
              <div className="grid grid-cols-5 gap-2 text-center pt-2 border-t border-white/[0.06]">
                {[
                  ['Hook', aiAnalysis.openingHook?.score],
                  ['Conflict', aiAnalysis.conflict?.score],
                  ['Emotion', aiAnalysis.emotionalEngagement?.score],
                  ['Pacing', aiAnalysis.pacing?.score],
                  ['Cliffhanger', aiAnalysis.cliffhanger?.score],
                ].map(([lbl, score]) => (
                  <div key={String(lbl)} className="py-2">
                    <div className="text-[11px] text-[#94A3B8]">{lbl}</div>
                    <div className="text-lg font-mono tabular-nums font-semibold text-[#7C5CFC] mt-0.5">
                      {score ?? '—'}
                    </div>
                  </div>
                ))}
              </div>
              <div className="pt-2 border-t border-white/[0.06] space-y-2 text-xs">
                <div className="font-semibold text-[#F8FAFC]">Suggested Experiments</div>
                {(aiAnalysis.suggestedExperiments || []).map((item: string, i: number) => (
                  <p key={i} className="text-[#94A3B8] leading-relaxed">
                    • {item}
                  </p>
                ))}
              </div>
            </div>
          ) : (
            <div className="py-8 text-center space-y-3">
              <p className="text-xs text-[#94A3B8]">
                No Story AI script analysis exists for this episode yet.
              </p>
              <Button size="sm" onClick={() => navigate(`/story-ai?episodeId=${episode.id}`)}>
                Upload Script & Analyze
              </Button>
            </div>
          )}
        </Card>
      </div>

      {/* Combined Script + Audience Intelligence */}
      {combinedInsights?.length > 0 && (
        <Card className="p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              Combined Script & Audience Hypotheses
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Observational correlations linking script observations with measured audience behavior
              — validate through studio experiments (not proven causation).
            </p>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {combinedInsights.map((ins: any) => (
              <div key={ins.id} className="py-4 first:pt-0 last:pb-0 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#F8FAFC]">{ins.title}</span>
                  <span className="text-[#35A7FF] font-mono">
                    Confidence: {ins.confidenceLevel} · Observational Hypothesis
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  <div>
                    <div className="text-[#64748B] font-medium">Measured Audience Evidence</div>
                    <p className="text-[#CBD5E1] mt-1 leading-relaxed">{ins.measuredEvidence}</p>
                  </div>
                  <div>
                    <div className="text-[#64748B] font-medium">Script Evidence</div>
                    <p className="text-[#CBD5E1] mt-1 leading-relaxed">{ins.scriptEvidence}</p>
                  </div>
                </div>
                <p className="text-[#94A3B8] leading-relaxed pt-1">
                  <strong className="text-[#F8FAFC]">Combined Hypothesis:</strong>{' '}
                  {ins.combinedInterpretation}
                </p>
                <p className="text-[#21C58E] leading-relaxed">
                  <strong>Recommended Test:</strong> {ins.suggestedExperiment}
                </p>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
