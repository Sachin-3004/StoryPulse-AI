import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FileText,
  FlaskConical,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { padEpisode } from '../lib/utils.ts';
import { Button, Card, EmptyState, Select, SkeletonRows, Textarea } from '../components/ui/primitives.tsx';
import { toast } from 'sonner';

export function StoryAiPage() {
  const { activeWorkspace } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const initialEpParam = searchParams.get('episodeId');

  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>(initialEpParam || '');
  const [pastedScript, setPastedScript] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const seriesQuery = useQuery({
    queryKey: ['series', activeWorkspace?.id],
    queryFn: () => apiRequest<{ series: any[] }>('/api/series'),
    enabled: !!activeWorkspace,
  });

  const seriesList = seriesQuery.data?.series ?? [];
  const effectiveSeriesId = selectedSeriesId || (seriesList[0]?.id ? String(seriesList[0].id) : '');

  const episodesQuery = useQuery({
    queryKey: ['series-episodes', activeWorkspace?.id, effectiveSeriesId],
    queryFn: () => apiRequest<{ episodes: any[] }>(`/api/series/${effectiveSeriesId}/episodes`),
    enabled: !!activeWorkspace && !!effectiveSeriesId,
  });

  const episodesList = episodesQuery.data?.episodes ?? [];

  useEffect(() => {
    if (!selectedEpisodeId && episodesList.length > 0) {
      // Default to Ep 09 in demo (dramatic contrast) or Ep 01
      const ep9 = episodesList.find((e) => e.episodeNumber === 9);
      setSelectedEpisodeId(String(ep9?.id || episodesList[0].id));
    }
  }, [episodesList, selectedEpisodeId]);

  const analysisQuery = useQuery({
    queryKey: ['story-ai-analysis', activeWorkspace?.id, selectedEpisodeId],
    queryFn: () => apiRequest<any>(`/api/ai/analysis/${selectedEpisodeId}`),
    enabled: !!activeWorkspace && !!selectedEpisodeId,
  });

  const uploadScriptMutation = useMutation({
    mutationFn: async () => {
      if (selectedFile) {
        const fd = new FormData();
        fd.append('episodeId', selectedEpisodeId);
        fd.append('file', selectedFile);
        return apiRequest<{ script: any }>('/api/scripts/upload', {
          method: 'POST',
          formData: fd,
        });
      }
      return apiRequest<{ script: any }>('/api/scripts/upload', {
        method: 'POST',
        body: {
          episodeId: Number(selectedEpisodeId),
          scriptText: pastedScript,
          fileName: `episode_${selectedEpisodeId}_script.txt`,
        },
      });
    },
    onSuccess: () => {
      toast.success('Script uploaded and text extracted');
      setSelectedFile(null);
      setPastedScript('');
      queryClient.invalidateQueries({ queryKey: ['story-ai-analysis'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Script upload failed'),
  });

  const analyzeMutation = useMutation({
    mutationFn: () =>
      apiRequest<any>('/api/ai/analyse-script', {
        method: 'POST',
        body: {
          episodeId: Number(selectedEpisodeId),
          ...(pastedScript.trim().length >= 20 ? { scriptText: pastedScript } : {}),
        },
      }),
    onSuccess: () => {
      toast.success('Story AI script analysis completed');
      setPastedScript('');
      queryClient.invalidateQueries({ queryKey: ['story-ai-analysis'] });
      queryClient.invalidateQueries({ queryKey: ['settings-mini'] });
    },
    onError: (err: any) => toast.error(err?.message || 'AI script analysis failed'),
  });

  const combinedMutation = useMutation({
    mutationFn: () =>
      apiRequest<any>('/api/ai/generate-insights', {
        method: 'POST',
        body: { episodeId: Number(selectedEpisodeId) },
      }),
    onSuccess: () => {
      toast.success('Combined script + audience hypotheses generated');
      queryClient.invalidateQueries({ queryKey: ['story-ai-analysis'] });
      queryClient.invalidateQueries({ queryKey: ['ai-insights'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to generate combined insights'),
  });

  const canWrite = ['Owner', 'Admin', 'Writer'].includes(activeWorkspace?.role || '');
  const canCorrelate = ['Owner', 'Admin', 'Analyst', 'Writer'].includes(activeWorkspace?.role || '');

  const script = analysisQuery.data?.script;
  const analysis = analysisQuery.data?.analysis;
  const combinedInsights: any[] = analysisQuery.data?.combinedInsights ?? [];

  const dimensions = analysis
    ? [
        { key: 'Opening Hook', data: analysis.openingHook },
        { key: 'Conflict Development', data: analysis.conflict },
        { key: 'Emotional Engagement', data: analysis.emotionalEngagement },
        { key: 'Story Pacing', data: analysis.pacing },
        { key: 'Cliffhanger Strength', data: analysis.cliffhanger },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Story AI — Script Intelligence</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Upload TXT, PDF, or DOCX screenplays to evaluate opening hooks, conflict timing, pacing,
            and cliffhangers with direct script citations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="w-52">
            <Select
              value={effectiveSeriesId}
              onChange={(e) => {
                setSelectedSeriesId(e.target.value);
                setSelectedEpisodeId('');
              }}
            >
              {seriesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-60">
            <Select
              value={selectedEpisodeId}
              onChange={(e) => setSelectedEpisodeId(e.target.value)}
            >
              {episodesList.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {padEpisode(ep.episodeNumber)} — {ep.title}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      {/* Upload & Analyze Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <Card className="xl:col-span-5 p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">Episode Screenplay</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Accepts .TXT, .PDF, and .DOCX up to 10 MB, or paste script text directly.
            </p>
          </div>

          {canWrite && (
            <div className="space-y-3">
              <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg border border-dashed border-white/[0.15] bg-[#0B1020] hover:border-[#7C5CFC]/60 cursor-pointer transition-colors">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Upload className="w-4 h-4 text-[#7C5CFC] shrink-0" />
                  <span className="text-xs text-[#F8FAFC] truncate">
                    {selectedFile ? selectedFile.name : 'Upload TXT, PDF, or DOCX script'}
                  </span>
                </div>
                <span className="text-[11px] text-[#35A7FF] shrink-0">Browse</span>
                <input
                  type="file"
                  accept=".txt,.pdf,.docx"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>

              {selectedFile && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  disabled={uploadScriptMutation.isPending}
                  onClick={() => uploadScriptMutation.mutate()}
                >
                  {uploadScriptMutation.isPending ? 'Extracting Text...' : `Save "${selectedFile.name}"`}
                </Button>
              )}

              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">
                  Or paste / revise script text
                </label>
                <Textarea
                  rows={6}
                  placeholder="[00:00] EXT. ROOFTOP — NIGHT..."
                  value={pastedScript}
                  onChange={(e) => setPastedScript(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {pastedScript.trim().length >= 20 && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={uploadScriptMutation.isPending}
                    onClick={() => uploadScriptMutation.mutate()}
                  >
                    Save Script
                  </Button>
                )}
                <Button
                  className="flex-1"
                  disabled={
                    analyzeMutation.isPending || (!script && pastedScript.trim().length < 20)
                  }
                  onClick={() => analyzeMutation.mutate()}
                >
                  <Sparkles className="w-4 h-4" />
                  {analyzeMutation.isPending ? 'Analyzing with Story AI...' : 'Run Story AI Analysis'}
                </Button>
              </div>
            </div>
          )}

          {/* Currently Stored Script Preview */}
          <div className="pt-4 border-t border-white/[0.08]">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-medium text-[#F8FAFC]">Stored Script Text</span>
              {script && (
                <span className="font-mono text-[#64748B]">
                  {script.fileName} · {script.wordCount} words
                </span>
              )}
            </div>
            {script ? (
              <pre className="p-3.5 rounded-lg bg-[#0B1020] border border-white/[0.06] text-xs font-mono text-[#CBD5E1] whitespace-pre-wrap max-h-80 overflow-y-auto leading-relaxed">
                {script.extractedText}
              </pre>
            ) : (
              <div className="p-4 rounded-lg bg-[#0B1020] text-xs text-[#64748B] text-center">
                No screenplay stored for this episode yet.
              </div>
            )}
          </div>
        </Card>

        {/* AI Editorial Assessment Output */}
        <div className="xl:col-span-7 space-y-6">
          {analysisQuery.isLoading ? (
            <SkeletonRows rows={6} />
          ) : !analysis ? (
            <EmptyState
              icon={<FileText className="w-5 h-5" />}
              title="No Story AI assessment for this episode yet"
              description="Upload a TXT, PDF, or DOCX screenplay (or switch to Episode 01, 04, or 09 in the NorthStar Demo Studio) to inspect structured editorial feedback."
            />
          ) : (
            <>
              <Card className="p-5 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-white/[0.08]">
                  <div>
                    <div className="text-xs text-[#7C5CFC] font-medium">
                      AI Editorial Assessment · Not an Objective Audience Measurement
                    </div>
                    <h2 className="text-lg font-semibold text-[#F8FAFC] mt-1">
                      Episode Narrative Evaluation
                    </h2>
                    <p className="text-xs text-[#CBD5E1] mt-1.5 leading-relaxed">
                      {analysis.episodeSummary}
                    </p>
                  </div>
                  {canCorrelate && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={combinedMutation.isPending}
                      onClick={() => combinedMutation.mutate()}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {combinedMutation.isPending
                        ? 'Correlating...'
                        : 'Correlate with Retention'}
                    </Button>
                  )}
                </div>

                {/* 5 Dimensions with Evidence Citations */}
                <div className="divide-y divide-white/[0.06]">
                  {dimensions.map((dim) => {
                    const score = dim.data?.score ?? 0;
                    const scoreColor =
                      score >= 75
                        ? 'text-[#21C58E]'
                        : score >= 55
                          ? 'text-[#F5B942]'
                          : 'text-[#F06464]';
                    return (
                      <div key={dim.key} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-sm font-semibold text-[#F8FAFC]">{dim.key}</span>
                          <span className={`text-sm font-mono tabular-nums font-bold ${scoreColor}`}>
                            {score} / 100
                          </span>
                        </div>
                        <p className="text-xs text-[#CBD5E1] leading-relaxed">
                          {dim.data?.observation}
                        </p>
                        <p className="text-xs text-[#94A3B8] italic leading-relaxed">
                          Script evidence: {dim.data?.evidence}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* 6-Stage Episode Structure */}
                {analysis.episodeStructure && (
                  <div className="pt-4 border-t border-white/[0.08]">
                    <h3 className="text-sm font-semibold text-[#F8FAFC] mb-3">
                      Episode Structure Map
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      {[
                        ['01. Opening', analysis.episodeStructure.opening],
                        ['02. Setup', analysis.episodeStructure.setup],
                        ['03. Conflict', analysis.episodeStructure.conflict],
                        ['04. Escalation', analysis.episodeStructure.escalation],
                        ['05. Reveal', analysis.episodeStructure.reveal],
                        ['06. Cliffhanger', analysis.episodeStructure.cliffhanger],
                      ].map(([stage, desc]) => (
                        <div key={stage} className="space-y-1">
                          <div className="font-medium text-[#35A7FF]">{stage}</div>
                          <p className="text-[#94A3B8] leading-relaxed">{desc}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Strengths, Weaknesses, Suggested Experiments */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-white/[0.08] text-xs">
                  <div>
                    <h3 className="font-semibold text-[#21C58E] mb-2">Narrative Strengths</h3>
                    <ul className="space-y-1.5 text-[#CBD5E1]">
                      {(analysis.strengths || []).map((s: string, i: number) => (
                        <li key={i} className="leading-relaxed">
                          • {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h3 className="font-semibold text-[#F5B942] mb-2">Areas to Strengthen</h3>
                    <ul className="space-y-1.5 text-[#CBD5E1]">
                      {(analysis.weaknesses || []).map((w: string, i: number) => (
                        <li key={i} className="leading-relaxed">
                          • {w}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="pt-4 border-t border-white/[0.08] space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-[#F8FAFC]">Suggested Creative Experiments</h3>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        navigate(
                          `/experiments?seriesId=${effectiveSeriesId}&episodeId=${selectedEpisodeId}`
                        )
                      }
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      Send to Experiment Lab
                    </Button>
                  </div>
                  {(analysis.suggestedExperiments || []).map((exp: string, i: number) => (
                    <p key={i} className="text-[#CBD5E1] leading-relaxed">
                      • {exp}
                    </p>
                  ))}
                </div>
              </Card>

              {/* Combined Script + Audience Insights for this Episode */}
              {combinedInsights.length > 0 && (
                <Card className="p-5 space-y-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#F8FAFC]">
                      Combined Script + Audience Hypotheses
                    </h3>
                    <p className="text-xs text-[#94A3B8] mt-0.5">
                      Correlations between this script and measured retention — test before concluding
                      causation.
                    </p>
                  </div>
                  <div className="divide-y divide-white/[0.06]">
                    {combinedInsights.map((ins) => (
                      <div key={ins.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#F8FAFC]">{ins.title}</span>
                          <span className="font-mono text-[#35A7FF]">
                            {ins.confidenceLevel} confidence
                          </span>
                        </div>
                        <p className="text-[#CBD5E1] leading-relaxed">
                          {ins.combinedInterpretation}
                        </p>
                        <p className="text-[#21C58E]">Next test: {ins.suggestedExperiment}</p>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
