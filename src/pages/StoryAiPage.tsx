import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Copy,
  FileText,
  FlaskConical,
  GitCompare,
  Minus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatDuration, padEpisode } from '../lib/utils.ts';
import {
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  SkeletonRows,
  Textarea,
} from '../components/ui/primitives.tsx';
import { toast } from 'sonner';
import {
  DataSourceBanner,
  type DataSourceOption,
} from '../components/analytics/DataSourceBanner.tsx';
import { CorrelationHypothesisCard } from '../components/analytics/CorrelationHypothesisCard.tsx';

type StoryAiTab = 'analysis' | 'compare' | 'rubric';

function scoreColorClass(score: number | null | undefined): string {
  if (typeof score !== 'number') return 'text-[#64748B]';
  if (score >= 85) return 'text-[#21C58E]';
  if (score >= 70) return 'text-[#35A7FF]';
  if (score >= 55) return 'text-[#F5B942]';
  return 'text-[#F06464]';
}

function scoreBarClass(score: number | null | undefined): string {
  if (typeof score !== 'number') return 'bg-white/10';
  if (score >= 85) return 'bg-[#21C58E]';
  if (score >= 70) return 'bg-[#35A7FF]';
  if (score >= 55) return 'bg-[#F5B942]';
  return 'bg-[#F06464]';
}

function scoreBandText(score: number | null | undefined): string {
  if (typeof score !== 'number') return 'Not available';
  if (score >= 85) return 'Studio Benchmark';
  if (score >= 70) return 'Strong Craft';
  if (score >= 55) return 'Serviceable / Mixed';
  if (score >= 40) return 'Revision Priority';
  return 'Critical Gap';
}

export function StoryAiPage() {
  const { activeWorkspace } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const initialEpParam = searchParams.get('episodeId');

  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>(initialEpParam || '');
  const [selectedScriptId, setSelectedScriptId] = useState<string>('');
  const [dataSource, setDataSource] = useState<DataSourceOption | ''>('');
  const [importId, setImportId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<StoryAiTab>('analysis');

  // Script upload / draft composer state
  const [scriptTitle, setScriptTitle] = useState<string>('');
  const [versionLabel, setVersionLabel] = useState<string>('');
  const [estimatedDuration, setEstimatedDuration] = useState<string>('');
  const [pastedScript, setPastedScript] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Version comparison selectors
  const [baseScriptId, setBaseScriptId] = useState<string>('');
  const [compareScriptId, setCompareScriptId] = useState<string>('');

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
      const ep9 = episodesList.find((e) => e.episodeNumber === 9);
      setSelectedEpisodeId(String(ep9?.id || episodesList[0].id));
    }
  }, [episodesList, selectedEpisodeId]);

  const analysisQuery = useQuery({
    queryKey: [
      'story-ai-analysis',
      activeWorkspace?.id,
      selectedEpisodeId,
      selectedScriptId,
      dataSource,
      importId,
    ],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (selectedScriptId) qs.set('scriptId', selectedScriptId);
      if (dataSource) qs.set('dataSource', dataSource);
      if (importId) qs.set('importId', importId);
      const qStr = qs.toString() ? `?${qs.toString()}` : '';
      return apiRequest<any>(`/api/ai/analysis/${selectedEpisodeId}${qStr}`);
    },
    enabled: !!activeWorkspace && !!selectedEpisodeId,
  });

  const script = analysisQuery.data?.script;
  const versions: any[] = analysisQuery.data?.versions ?? [];
  const analysis = analysisQuery.data?.analysis;
  const combinedInsights: any[] = analysisQuery.data?.combinedInsights ?? [];
  const rubric = analysisQuery.data?.rubric;
  const dataSourceMeta = analysisQuery.data?.dataSourceMeta;
  const correlationReadiness = analysisQuery.data?.correlationReadiness;

  // Keep comparison selectors initialized when versions load
  useEffect(() => {
    if (versions.length >= 2) {
      const validIds = new Set(versions.map((v) => String(v.id)));
      if (!baseScriptId || !validIds.has(baseScriptId)) {
        setBaseScriptId(String(versions[versions.length - 1].id)); // oldest / v1
      }
      if (!compareScriptId || !validIds.has(compareScriptId)) {
        setCompareScriptId(String(versions[0].id)); // newest
      }
    } else {
      setBaseScriptId('');
      setCompareScriptId('');
    }
  }, [versions, baseScriptId, compareScriptId]);

  const compareQuery = useQuery({
    queryKey: [
      'story-ai-compare',
      activeWorkspace?.id,
      selectedEpisodeId,
      baseScriptId,
      compareScriptId,
    ],
    queryFn: () =>
      apiRequest<any>(
        `/api/ai/compare?episodeId=${encodeURIComponent(selectedEpisodeId)}&baseScriptId=${encodeURIComponent(baseScriptId)}&compareScriptId=${encodeURIComponent(compareScriptId)}`
      ),
    enabled:
      activeTab === 'compare' &&
      !!activeWorkspace &&
      !!selectedEpisodeId &&
      !!baseScriptId &&
      !!compareScriptId,
  });

  const liveDraftWordCount = useMemo(() => {
    const trimmed = pastedScript.trim();
    return trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  }, [pastedScript]);

  const liveAutoDuration = useMemo(() => {
    if (liveDraftWordCount === 0) return null;
    return Math.max(15, Math.round((liveDraftWordCount / 145) * 60));
  }, [liveDraftWordCount]);

  const uploadScriptMutation = useMutation({
    mutationFn: async () => {
      if (selectedFile) {
        const fd = new FormData();
        fd.append('episodeId', selectedEpisodeId);
        if (scriptTitle.trim()) fd.append('scriptTitle', scriptTitle.trim());
        if (versionLabel.trim()) fd.append('versionLabel', versionLabel.trim());
        if (estimatedDuration.trim()) fd.append('estimatedDurationSeconds', estimatedDuration.trim());
        fd.append('file', selectedFile);
        return apiRequest<{ script: any; validation: any }>('/api/scripts/upload', {
          method: 'POST',
          formData: fd,
        });
      }
      return apiRequest<{ script: any; validation: any }>('/api/scripts/upload', {
        method: 'POST',
        body: {
          episodeId: Number(selectedEpisodeId),
          scriptText: pastedScript,
          scriptTitle: scriptTitle.trim() || undefined,
          versionLabel: versionLabel.trim() || undefined,
          estimatedDurationSeconds: estimatedDuration.trim()
            ? Number(estimatedDuration.trim())
            : undefined,
          fileName: `episode_${selectedEpisodeId}_v${versions.length + 1}.txt`,
        },
      });
    },
    onSuccess: (res) => {
      toast.success(
        `Saved ${res.script.versionLabel} (${res.script.wordCount} words)`
      );
      setSelectedFile(null);
      setPastedScript('');
      setScriptTitle('');
      setVersionLabel('');
      setEstimatedDuration('');
      setSelectedScriptId(String(res.script.id));
      queryClient.invalidateQueries({ queryKey: ['story-ai-analysis'] });
      queryClient.invalidateQueries({ queryKey: ['story-ai-compare'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Script upload failed'),
  });

  const analyzeMutation = useMutation({
    mutationFn: (overrideScriptId?: number) => {
      const hasInlineDraft = !overrideScriptId && pastedScript.trim().length >= 20;
      return apiRequest<any>('/api/ai/analyse-script', {
        method: 'POST',
        body: {
          episodeId: Number(selectedEpisodeId),
          ...(overrideScriptId
            ? { scriptId: overrideScriptId }
            : hasInlineDraft
              ? {
                  scriptText: pastedScript,
                  scriptTitle: scriptTitle.trim() || undefined,
                  versionLabel: versionLabel.trim() || undefined,
                  estimatedDurationSeconds: estimatedDuration.trim()
                    ? Number(estimatedDuration.trim())
                    : undefined,
                }
              : script?.id
                ? { scriptId: script.id }
                : {}),
        },
      });
    },
    onSuccess: (res) => {
      toast.success(
        `Story AI 8-dimension analysis complete${res.analysis?.overallScore ? ` (${res.analysis.overallScore}/100)` : ''}`
      );
      setPastedScript('');
      setScriptTitle('');
      setVersionLabel('');
      setEstimatedDuration('');
      if (res.script?.id) {
        setSelectedScriptId(String(res.script.id));
      }
      queryClient.invalidateQueries({ queryKey: ['story-ai-analysis'] });
      queryClient.invalidateQueries({ queryKey: ['story-ai-compare'] });
      queryClient.invalidateQueries({ queryKey: ['settings-mini'] });
    },
    onError: (err: any) => toast.error(err?.message || 'AI script analysis failed'),
  });

  const deleteScriptMutation = useMutation({
    mutationFn: (scriptId: number) =>
      apiRequest<{ deleted: boolean }>(`/api/scripts/${scriptId}`, { method: 'DELETE' }),
    onSuccess: (_, deletedId) => {
      toast.success('Script version deleted');
      setConfirmDeleteId(null);
      if (String(deletedId) === selectedScriptId) {
        setSelectedScriptId('');
      }
      queryClient.invalidateQueries({ queryKey: ['story-ai-analysis'] });
      queryClient.invalidateQueries({ queryKey: ['story-ai-compare'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to delete script version'),
  });

  const combinedMutation = useMutation({
    mutationFn: () =>
      apiRequest<any>('/api/ai/generate-insights', {
        method: 'POST',
        body: {
          episodeId: Number(selectedEpisodeId),
          ...(script?.id ? { scriptId: script.id } : {}),
          ...(dataSource ? { dataSource } : {}),
          ...(importId ? { importId: Number(importId) } : {}),
        },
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

  const dimensions = analysis
    ? [
        { key: 'Opening Hook', data: analysis.openingHook },
        { key: 'Conflict Development', data: analysis.conflict },
        { key: 'Emotional Engagement', data: analysis.emotionalEngagement },
        { key: 'Story Pacing', data: analysis.pacing },
        { key: 'Character Development', data: analysis.characterDevelopment },
        { key: 'Dialogue Quality', data: analysis.dialogueQuality },
        { key: 'Cliffhanger Strength', data: analysis.cliffhanger },
      ]
    : [];

  const handleLoadIntoEditor = () => {
    if (!script) return;
    setPastedScript(script.extractedText);
    setScriptTitle(script.scriptTitle || '');
    setVersionLabel(`v${versions.length + 1} — Revised Draft`);
    setEstimatedDuration(
      script.estimatedDurationSeconds ? String(script.estimatedDurationSeconds) : ''
    );
    setActiveTab('analysis');
    toast.success(`Loaded v${script.versionNumber} into editor as a new draft`);
  };

  return (
    <div className="space-y-6">
      {/* Header & Series/Episode Selectors */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
            Story AI — Script Intelligence
          </h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Upload versioned TXT, PDF, or DOCX screenplays to score all 8 narrative dimensions,
            re-analyse revisions, and compare drafts side by side.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="w-52">
            <Select
              value={effectiveSeriesId}
              onChange={(e) => {
                setSelectedSeriesId(e.target.value);
                setSelectedEpisodeId('');
                setSelectedScriptId('');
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
              onChange={(e) => {
                setSelectedEpisodeId(e.target.value);
                setSelectedScriptId('');
              }}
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

      <DataSourceBanner
        meta={dataSourceMeta}
        selectedSource={dataSource}
        onSourceChange={setDataSource}
        selectedImportId={importId}
        onImportIdChange={setImportId}
      />

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* LEFT COLUMN: Script Upload, Metadata, Version History, & Text Preview */}
        <Card className="xl:col-span-5 p-5 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">Episode Screenplay & Versions</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Save multiple script versions (.TXT, .PDF, .DOCX up to 10 MB, or paste text) to track
              editorial improvements across revisions.
            </p>
          </div>

          {/* Saved Script Versions Selector */}
          {versions.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#CBD5E1]">
                  Saved Versions ({versions.length})
                </span>
                {versions.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('compare')}
                    className="text-[#35A7FF] hover:text-[#60BEFF] inline-flex items-center gap-1 transition-colors"
                  >
                    <GitCompare className="w-3.5 h-3.5" />
                    Compare drafts
                  </button>
                )}
              </div>

              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {versions.map((v) => {
                  const isSelected = script?.id === v.id;
                  const isConfirming = confirmDeleteId === v.id;
                  return (
                    <div
                      key={v.id}
                      onClick={() => setSelectedScriptId(String(v.id))}
                      className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#7C5CFC]/10 border-[#7C5CFC]/50'
                          : 'bg-[#0B1020] border-white/[0.06] hover:border-white/[0.15]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-semibold text-[#35A7FF]">
                              v{v.versionNumber}
                            </span>
                            <span className="text-xs font-medium text-[#F8FAFC] truncate">
                              {v.versionLabel}
                            </span>
                            {v.validationStatus === 'warning' ? (
                              <span title={v.validationNotes || 'Script validation warning'} className="shrink-0">
                                <AlertTriangle className="w-3.5 h-3.5 text-[#F5B942]" />
                              </span>
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#21C58E] shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-[#64748B] mt-0.5 truncate">
                            {v.scriptTitle} · {v.wordCount} words
                            {v.estimatedDurationSeconds
                              ? ` · ~${formatDuration(v.estimatedDurationSeconds)}`
                              : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-xs font-mono tabular-nums font-semibold ${scoreColorClass(v.overallScore)}`}
                          >
                            {v.overallScore !== null ? `${v.overallScore}` : '—'}
                          </span>
                          {canWrite && (
                            isConfirming ? (
                              <div
                                className="flex items-center gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => deleteScriptMutation.mutate(v.id)}
                                  className="px-1.5 py-0.5 text-[10px] rounded bg-[#F06464]/20 text-[#F06464] hover:bg-[#F06464]/30"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-0.5 text-[10px] rounded bg-white/[0.06] text-[#94A3B8]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                title="Delete script version"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteId(v.id);
                                }}
                                className="text-[#64748B] hover:text-[#F06464] transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Upload / New Draft Composer */}
          {canWrite && (
            <div className="space-y-3 pt-4 border-t border-white/[0.08]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F8FAFC]">
                  Add New Version (v{versions.length + 1})
                </span>
                {script && (
                  <button
                    type="button"
                    onClick={handleLoadIntoEditor}
                    className="text-[11px] text-[#35A7FF] hover:text-[#60BEFF] inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" />
                    Fork v{script.versionNumber} into editor
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Script Title</label>
                  <Input
                    placeholder="e.g. Ep 09 Tighter Cut"
                    value={scriptTitle}
                    onChange={(e) => setScriptTitle(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Version Label</label>
                  <Input
                    placeholder={`v${versions.length + 1} — Revised Hook`}
                    value={versionLabel}
                    onChange={(e) => setVersionLabel(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">
                    Est. Duration (sec, optional)
                  </label>
                  <Input
                    type="number"
                    min={10}
                    max={7200}
                    placeholder={liveAutoDuration ? `Auto: ${liveAutoDuration}s` : 'Auto-estimated'}
                    value={estimatedDuration}
                    onChange={(e) => setEstimatedDuration(e.target.value)}
                  />
                </div>
                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-dashed border-white/[0.15] bg-[#0B1020] hover:border-[#7C5CFC]/60 cursor-pointer transition-colors h-[38px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <Upload className="w-3.5 h-3.5 text-[#7C5CFC] shrink-0" />
                    <span className="text-xs text-[#F8FAFC] truncate">
                      {selectedFile ? selectedFile.name : 'Upload TXT / PDF / DOCX'}
                    </span>
                  </div>
                  <input
                    type="file"
                    accept=".txt,.pdf,.docx"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>

              {selectedFile && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  disabled={uploadScriptMutation.isPending}
                  onClick={() => uploadScriptMutation.mutate()}
                >
                  {uploadScriptMutation.isPending
                    ? 'Extracting & Validating...'
                    : `Save File as v${versions.length + 1}`}
                </Button>
              )}

              <div>
                <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                  <span>Or paste / edit screenplay text</span>
                  {liveDraftWordCount > 0 && (
                    <span className="font-mono text-[#64748B]">
                      {liveDraftWordCount} words · ~{formatDuration(liveAutoDuration)}
                    </span>
                  )}
                </div>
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
                    Save as v{versions.length + 1}
                  </Button>
                )}
                <Button
                  className="flex-1"
                  disabled={
                    analyzeMutation.isPending || (!script && pastedScript.trim().length < 20)
                  }
                  onClick={() => analyzeMutation.mutate(undefined)}
                >
                  <Sparkles className="w-4 h-4" />
                  {analyzeMutation.isPending
                    ? 'Analysing 8 Dimensions...'
                    : pastedScript.trim().length >= 20
                      ? `Save v${versions.length + 1} & Run Story AI`
                      : script
                        ? `Analyse v${script.versionNumber} with Story AI`
                        : 'Run Story AI Analysis'}
                </Button>
              </div>
            </div>
          )}

          {/* Active Stored Script Preview */}
          <div className="pt-4 border-t border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-medium text-[#F8FAFC]">
                {script ? `Preview: v${script.versionNumber} (${script.fileName})` : 'Stored Script Text'}
              </span>
              {script && (
                <span className="font-mono text-[#64748B] shrink-0">
                  {script.wordCount} words
                  {script.estimatedDurationSeconds
                    ? ` · ${formatDuration(script.estimatedDurationSeconds)}`
                    : ''}
                </span>
              )}
            </div>

            {script?.validationStatus === 'warning' && script.validationNotes && (
              <div className="p-2.5 rounded-lg bg-[#F5B942]/10 border border-[#F5B942]/30 text-[11px] text-[#F5B942] flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{script.validationNotes}</span>
              </div>
            )}

            {script ? (
              <pre className="p-3.5 rounded-lg bg-[#0B1020] border border-white/[0.06] text-xs font-mono text-[#CBD5E1] whitespace-pre-wrap max-h-72 overflow-y-auto leading-relaxed">
                {script.extractedText}
              </pre>
            ) : (
              <div className="p-4 rounded-lg bg-[#0B1020] text-xs text-[#64748B] text-center">
                No screenplay stored for this episode yet.
              </div>
            )}
          </div>
        </Card>

        {/* RIGHT COLUMN: Tabbed Editorial Assessment, Version Comparison & Rubric */}
        <div className="xl:col-span-7 space-y-5">
          {/* Tab Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
            <div className="flex items-center gap-1.5">
              {[
                { id: 'analysis' as StoryAiTab, label: '8-Dimension Analysis', icon: Sparkles },
                {
                  id: 'compare' as StoryAiTab,
                  label: `Compare Versions${versions.length >= 2 ? ` (${versions.length})` : ''}`,
                  icon: GitCompare,
                },
                { id: 'rubric' as StoryAiTab, label: 'Scoring Rubric', icon: BookOpen },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-[#7C5CFC]/20 text-[#F8FAFC] border border-[#7C5CFC]/40'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {activeTab === 'analysis' && script && canWrite && (
              <Button
                variant="outline"
                size="sm"
                disabled={analyzeMutation.isPending}
                onClick={() => analyzeMutation.mutate(script.id)}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${analyzeMutation.isPending ? 'animate-spin' : ''}`}
                />
                {analyzeMutation.isPending ? 'Re-analysing...' : `Re-analyse v${script.versionNumber}`}
              </Button>
            )}
          </div>

          {/* TAB 1: 8-DIMENSION EDITORIAL ANALYSIS */}
          {activeTab === 'analysis' && (
            <>
              {analysisQuery.isLoading ? (
                <SkeletonRows rows={6} />
              ) : !analysis ? (
                <EmptyState
                  icon={<FileText className="w-5 h-5" />}
                  title={
                    script
                      ? `v${script.versionNumber} has not been analysed by Story AI yet`
                      : 'No Story AI assessment for this episode yet'
                  }
                  description={
                    script
                      ? `Click "Analyse v${script.versionNumber} with Story AI" to score all 8 storytelling dimensions with direct screenplay citations.`
                      : 'Upload a TXT, PDF, or DOCX screenplay (or switch to Episode 01, 04, or 09 in the NorthStar Demo Studio) to inspect structured editorial feedback.'
                  }
                  action={
                    script && canWrite ? (
                      <Button
                        size="sm"
                        disabled={analyzeMutation.isPending}
                        onClick={() => analyzeMutation.mutate(script.id)}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Run 8-Dimension Analysis on v{script.versionNumber}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <>
                  <Card className="p-5 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-white/[0.08]">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-[#7C5CFC] font-medium">
                            AI Editorial Assessment · Rubric {analysis.rubricVersion || 'v2.0'}
                          </span>
                          {script && (
                            <span className="font-mono text-[#35A7FF]">
                              · v{script.versionNumber} ({script.versionLabel})
                            </span>
                          )}
                          {analysis.isDemoData && (
                            <span className="text-[#F5B942]">· Simulated Demo Script</span>
                          )}
                        </div>
                        <h2 className="text-lg font-semibold text-[#F8FAFC]">
                          Episode Narrative Evaluation
                        </h2>
                        <p className="text-xs text-[#CBD5E1] leading-relaxed">
                          {analysis.episodeSummary}
                        </p>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                        {typeof analysis.overallScore === 'number' && (
                          <div className="text-right">
                            <div className="text-[11px] text-[#94A3B8]">Overall Editorial Score</div>
                            <div
                              className={`text-2xl font-mono tabular-nums font-bold ${scoreColorClass(analysis.overallScore)}`}
                            >
                              {analysis.overallScore}
                              <span className="text-xs text-[#64748B] font-normal"> / 100</span>
                            </div>
                            <div className="text-[11px] text-[#94A3B8]">
                              {scoreBandText(analysis.overallScore)}
                            </div>
                          </div>
                        )}
                        {canCorrelate && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={
                              combinedMutation.isPending ||
                              correlationReadiness?.canCorrelate === false
                            }
                            onClick={() => combinedMutation.mutate()}
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            {combinedMutation.isPending
                              ? 'Correlating...'
                              : 'Correlate with Retention'}
                          </Button>
                        )}
                      </div>
                    </div>

                    {correlationReadiness && !correlationReadiness.canCorrelate && (
                      <div className="p-3.5 rounded-lg bg-[#F5B942]/10 border border-[#F5B942]/30 text-xs space-y-1.5">
                        <div className="flex items-center gap-2 font-semibold text-[#F5B942]">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          Retention Correlation Unavailable for Active Dataset
                        </div>
                        <ul className="space-y-1 text-[#CBD5E1] pl-5 list-disc">
                          {(correlationReadiness.missingRequirements || []).map(
                            (req: string, idx: number) => (
                              <li key={idx}>{req}</li>
                            )
                          )}
                        </ul>
                      </div>
                    )}

                    <div className="p-3 rounded-lg bg-[#0B1020] border border-white/[0.06] text-[11px] text-[#94A3B8] leading-relaxed">
                      Editorial scores evaluate narrative craft strictly from the supplied script
                      text—they are <strong className="text-[#CBD5E1]">not</strong> objective
                      audience measurements and do not prove retention causation.
                    </div>

                    {/* 7 Scored Dimensions with Score Bars & Script Citations */}
                    <div className="divide-y divide-white/[0.06]">
                      {dimensions.map((dim) => {
                        const hasData = Boolean(dim.data && typeof dim.data.score === 'number');
                        const score = hasData ? dim.data.score : null;
                        return (
                          <div key={dim.key} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                            <div className="flex items-center justify-between gap-4">
                              <div>
                                <span className="text-sm font-semibold text-[#F8FAFC]">
                                  {dim.key}
                                </span>
                                {hasData && (
                                  <span className="ml-2 text-[11px] text-[#64748B]">
                                    {scoreBandText(score)}
                                  </span>
                                )}
                              </div>
                              <span
                                className={`text-sm font-mono tabular-nums font-bold ${scoreColorClass(score)}`}
                              >
                                {hasData ? `${score} / 100` : 'Not available'}
                              </span>
                            </div>

                            {hasData ? (
                              <>
                                <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${scoreBarClass(score)}`}
                                    style={{ width: `${Math.min(100, Math.max(0, score ?? 0))}%` }}
                                  />
                                </div>
                                <p className="text-xs text-[#CBD5E1] leading-relaxed">
                                  {dim.data.observation}
                                </p>
                                <p className="text-xs text-[#94A3B8] italic leading-relaxed">
                                  Script evidence: {dim.data.evidence}
                                </p>
                              </>
                            ) : (
                              <p className="text-xs text-[#64748B]">
                                Saved under an earlier rubric — click Re-analyse to score this
                                dimension.
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* 8th Dimension: 6-Stage Episode Structure Map */}
                    {analysis.episodeStructure && (
                      <div className="pt-4 border-t border-white/[0.08]">
                        <h3 className="text-sm font-semibold text-[#F8FAFC] mb-3">
                          8. Episode Structure Map (6 Narrative Stages)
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
                            <div
                              key={stage}
                              className="p-3 rounded-lg bg-[#0B1020] border border-white/[0.06] space-y-1"
                            >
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
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-[#F8FAFC]">
                          Suggested Creative Experiments
                        </h3>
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
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                        <div>
                          <h3 className="text-base font-semibold text-[#F8FAFC]">
                            Script + Retention Correlation Hypotheses
                          </h3>
                          <p className="text-xs text-[#94A3B8] mt-0.5">
                            Strict 4-section evidence layout connecting screenplay beats with measured
                            analytics. Observational only — test in Experiment Lab before concluding
                            causation.
                          </p>
                        </div>
                        <span className="text-[11px] font-mono text-[#64748B] shrink-0">
                          {combinedInsights.length} hypothesis
                          {combinedInsights.length === 1 ? '' : 'es'}
                        </span>
                      </div>
                      <div className="divide-y divide-white/[0.08]">
                        {combinedInsights.map((ins) => (
                          <CorrelationHypothesisCard
                            key={ins.id}
                            insight={ins}
                            onTestExperiment={() =>
                              navigate(
                                `/experiments?seriesId=${effectiveSeriesId}&episodeId=${selectedEpisodeId}`
                              )
                            }
                          />
                        ))}
                      </div>
                    </Card>
                  )}
                </>
              )}
            </>
          )}

          {/* TAB 2: SIDE-BY-SIDE SCRIPT VERSION COMPARISON */}
          {activeTab === 'compare' && (
            <Card className="p-5 space-y-5">
              {versions.length < 2 ? (
                <EmptyState
                  icon={<GitCompare className="w-5 h-5" />}
                  title="Save at least two script versions to compare drafts"
                  description="Fork the current screenplay into a revised version on the left panel, run Story AI on both drafts, and compare every storytelling dimension side by side."
                  action={
                    script && canWrite ? (
                      <Button size="sm" onClick={handleLoadIntoEditor}>
                        <Copy className="w-3.5 h-3.5" />
                        Fork v{script.versionNumber} into Editor
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b border-white/[0.08]">
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        Baseline Version (A)
                      </label>
                      <Select
                        value={baseScriptId}
                        onChange={(e) => setBaseScriptId(e.target.value)}
                      >
                        {versions.map((v) => (
                          <option key={v.id} value={v.id}>
                            v{v.versionNumber} — {v.versionLabel}
                            {v.overallScore !== null ? ` (${v.overallScore})` : ' (Unanalysed)'}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        Revised Version (B)
                      </label>
                      <Select
                        value={compareScriptId}
                        onChange={(e) => setCompareScriptId(e.target.value)}
                      >
                        {versions.map((v) => (
                          <option key={v.id} value={v.id}>
                            v{v.versionNumber} — {v.versionLabel}
                            {v.overallScore !== null ? ` (${v.overallScore})` : ' (Unanalysed)'}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  {compareQuery.isLoading ? (
                    <SkeletonRows rows={5} />
                  ) : compareQuery.data ? (
                    <div className="space-y-5">
                      {/* Summary Metric Strip */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 rounded-lg bg-[#0B1020] border border-white/[0.06]">
                          <div className="text-[11px] text-[#94A3B8]">Overall Score Delta</div>
                          <div className="text-lg font-mono tabular-nums font-bold mt-1 flex items-center gap-1">
                            {compareQuery.data.comparison.overallDelta === null ? (
                              <span className="text-[#64748B]">Not available</span>
                            ) : compareQuery.data.comparison.overallDelta > 0 ? (
                              <span className="text-[#21C58E] inline-flex items-center gap-0.5">
                                <ArrowUpRight className="w-4 h-4" />+
                                {compareQuery.data.comparison.overallDelta}
                              </span>
                            ) : compareQuery.data.comparison.overallDelta < 0 ? (
                              <span className="text-[#F06464] inline-flex items-center gap-0.5">
                                <ArrowDownRight className="w-4 h-4" />
                                {compareQuery.data.comparison.overallDelta}
                              </span>
                            ) : (
                              <span className="text-[#94A3B8]">0.0</span>
                            )}
                          </div>
                        </div>

                        <div className="p-3 rounded-lg bg-[#0B1020] border border-white/[0.06]">
                          <div className="text-[11px] text-[#94A3B8]">Dimensions Improved</div>
                          <div className="text-lg font-mono tabular-nums font-bold text-[#21C58E] mt-1">
                            {compareQuery.data.comparison.improvedCount} / 7
                          </div>
                        </div>

                        <div className="p-3 rounded-lg bg-[#0B1020] border border-white/[0.06]">
                          <div className="text-[11px] text-[#94A3B8]">Word Count Delta</div>
                          <div className="text-lg font-mono tabular-nums font-bold text-[#F8FAFC] mt-1">
                            {compareQuery.data.wordCountDelta > 0
                              ? `+${compareQuery.data.wordCountDelta}`
                              : compareQuery.data.wordCountDelta}
                          </div>
                        </div>

                        <div className="p-3 rounded-lg bg-[#0B1020] border border-white/[0.06]">
                          <div className="text-[11px] text-[#94A3B8]">Est. Duration Delta</div>
                          <div className="text-lg font-mono tabular-nums font-bold text-[#F8FAFC] mt-1">
                            {compareQuery.data.durationDeltaSeconds === null
                              ? 'Not available'
                              : `${compareQuery.data.durationDeltaSeconds > 0 ? '+' : ''}${compareQuery.data.durationDeltaSeconds}s`}
                          </div>
                        </div>
                      </div>

                      {(!compareQuery.data.baseAnalysis || !compareQuery.data.compareAnalysis) && (
                        <div className="p-3 rounded-lg bg-[#F5B942]/10 border border-[#F5B942]/30 text-xs text-[#F5B942] flex flex-wrap items-center justify-between gap-2">
                          <span>
                            One of the selected versions has not been analysed by Story AI yet. Run
                            analysis on both versions to view score deltas.
                          </span>
                          {canWrite && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={analyzeMutation.isPending}
                              onClick={() =>
                                analyzeMutation.mutate(
                                  !compareQuery.data.compareAnalysis
                                    ? Number(compareScriptId)
                                    : Number(baseScriptId)
                                )
                              }
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              Analyse Missing Version
                            </Button>
                          )}
                        </div>
                      )}

                      {/* Dimension-by-Dimension Comparison Table */}
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-white/[0.08] text-[#94A3B8] text-left">
                              <th className="py-2.5 pr-3 font-medium">Dimension</th>
                              <th className="py-2.5 px-3 font-medium text-right">
                                v{compareQuery.data.baseScript.versionNumber}
                              </th>
                              <th className="py-2.5 px-3 font-medium text-right">
                                v{compareQuery.data.compareScript.versionNumber}
                              </th>
                              <th className="py-2.5 pl-3 font-medium text-right">Delta</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.06]">
                            {compareQuery.data.comparison.dimensions.map((row: any) => (
                              <tr key={row.key} className="align-top">
                                <td className="py-3 pr-3">
                                  <div className="font-semibold text-[#F8FAFC]">{row.label}</div>
                                  {row.compareObservation && (
                                    <div className="text-[11px] text-[#94A3B8] mt-1 leading-relaxed">
                                      <span className="text-[#35A7FF]">
                                        v{compareQuery.data.compareScript.versionNumber}:
                                      </span>{' '}
                                      {row.compareObservation}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-right font-mono tabular-nums text-[#CBD5E1]">
                                  {row.baseScore !== null ? row.baseScore : '—'}
                                </td>
                                <td className="py-3 px-3 text-right font-mono tabular-nums text-[#F8FAFC] font-semibold">
                                  {row.compareScore !== null ? row.compareScore : '—'}
                                </td>
                                <td className="py-3 pl-3 text-right font-mono tabular-nums font-semibold">
                                  {row.delta === null ? (
                                    <span className="text-[#64748B]">—</span>
                                  ) : row.delta > 0 ? (
                                    <span className="text-[#21C58E] inline-flex items-center justify-end gap-0.5">
                                      <ArrowUpRight className="w-3.5 h-3.5" />+{row.delta}
                                    </span>
                                  ) : row.delta < 0 ? (
                                    <span className="text-[#F06464] inline-flex items-center justify-end gap-0.5">
                                      <ArrowDownRight className="w-3.5 h-3.5" />
                                      {row.delta}
                                    </span>
                                  ) : (
                                    <span className="text-[#94A3B8] inline-flex items-center justify-end gap-0.5">
                                      <Minus className="w-3 h-3" />0
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Side-by-Side Screenplay Text Comparison */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-white/[0.08]">
                        <div className="space-y-1.5">
                          <div className="text-xs font-medium text-[#CBD5E1]">
                            Baseline: v{compareQuery.data.baseScript.versionNumber} —{' '}
                            {compareQuery.data.baseScript.versionLabel}
                          </div>
                          <pre className="p-3 rounded-lg bg-[#0B1020] border border-white/[0.06] text-[11px] font-mono text-[#94A3B8] whitespace-pre-wrap max-h-64 overflow-y-auto leading-relaxed">
                            {compareQuery.data.baseScript.extractedText}
                          </pre>
                        </div>
                        <div className="space-y-1.5">
                          <div className="text-xs font-medium text-[#F8FAFC]">
                            Revised: v{compareQuery.data.compareScript.versionNumber} —{' '}
                            {compareQuery.data.compareScript.versionLabel}
                          </div>
                          <pre className="p-3 rounded-lg bg-[#0B1020] border border-[#7C5CFC]/25 text-[11px] font-mono text-[#CBD5E1] whitespace-pre-wrap max-h-64 overflow-y-auto leading-relaxed">
                            {compareQuery.data.compareScript.extractedText}
                          </pre>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </Card>
          )}

          {/* TAB 3: DOCUMENTED SCORING RUBRIC */}
          {activeTab === 'rubric' && (
            <Card className="p-5 space-y-5">
              <div>
                <div className="text-xs text-[#7C5CFC] font-medium">
                  StoryPulse AI Editorial Calibration · Rubric {rubric?.version || 'v2.0'}
                </div>
                <h2 className="text-lg font-semibold text-[#F8FAFC] mt-1">
                  8-Dimension Storytelling Scoring Rubric
                </h2>
                <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                  {rubric?.disclaimer ||
                    'Story AI scores are editorial narrative evaluations derived strictly from the supplied script text, not objective audience performance measurements.'}
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Score Bands (0–100)
                </h3>
                <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#0B1020] px-3.5">
                  {(rubric?.bands || []).map((band: any) => (
                    <div
                      key={band.range}
                      className="py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 text-xs"
                    >
                      <span className="font-mono font-semibold text-[#35A7FF] w-20 shrink-0">
                        {band.range}
                      </span>
                      <span className="font-semibold text-[#F8FAFC] w-44 shrink-0">
                        {band.label}
                      </span>
                      <span className="text-[#94A3B8] leading-relaxed">{band.guidance}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Evaluated Storytelling Dimensions (8)
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(rubric?.dimensions || []).map((d: any, idx: number) => (
                    <div
                      key={d.key}
                      className="p-3.5 rounded-lg bg-[#0B1020] border border-white/[0.06] space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#F8FAFC]">
                          {idx + 1}. {d.label}
                        </span>
                        <span className="font-mono text-[10px] uppercase text-[#7C5CFC]">
                          {d.type === 'scored' ? '0–100 Score' : '6-Stage Map'}
                        </span>
                      </div>
                      <p className="text-[#94A3B8] leading-relaxed">{d.criteria}</p>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
