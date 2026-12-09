import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  FileText,
  FlaskConical,
  Minus,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { padEpisode } from '../lib/utils.ts';
import {
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  SkeletonRows,
  Textarea,
} from '../components/ui/primitives.tsx';
import { toast } from 'sonner';

const STATUSES = ['All', 'Draft', 'Planned', 'Running', 'Completed', 'Archived'] as const;

const FALLBACK_CATEGORIES = [
  'Opening Hook',
  'Conflict Timing',
  'Pacing & Scene Cuts',
  'Dialogue Compression',
  'Emotional Beat',
  'Cliffhanger & Ending',
  'Paywall Placement',
];

const FALLBACK_DESIGNS = [
  'Before-and-After Observational Comparison',
  'Cohort / Release-Window Comparison',
  'Randomized Controlled Split (External Platform)',
];

const FALLBACK_METRICS = [
  'Completion Rate (%)',
  '10-Second Retention (%)',
  '25% Checkpoint Retention (%)',
  '50% Midpoint Retention (%)',
  '75% Checkpoint Retention (%)',
  'Average Retention (%)',
  'Next-Episode Continuation Rate (%)',
  'Rewatch Rate (%)',
  'Paywall Conversion Rate (%)',
  'Average Watch Duration (sec)',
  'Revenue (USD)',
];

function inferUnitFromMetric(metricName: string): '%' | 'sec' | 'USD' | 'count' {
  const lower = metricName.toLowerCase();
  if (lower.includes('sec') || lower.includes('duration')) return 'sec';
  if (lower.includes('usd') || lower.includes('revenue')) return 'USD';
  if (lower.includes('count') || lower.includes('views')) return 'count';
  return '%';
}

function formatMetricValue(val: number, unit: string): string {
  if (unit === 'USD') return `$${val.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (unit === 'sec') return `${val}s`;
  if (unit === '%') return `${val}%`;
  return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function formatAbsoluteDelta(delta: number, unit: string): string {
  const sign = delta > 0 ? '+' : '';
  if (unit === '%') return `${sign}${delta} pp`;
  if (unit === 'USD') return `${sign}$${Math.abs(delta).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (unit === 'sec') return `${sign}${delta}s`;
  return `${sign}${delta}`;
}

interface ExperimentFormState {
  id: number | null;
  seriesId: string;
  episodeId: string;
  baselineScriptId: string;
  revisedScriptId: string;
  name: string;
  changeCategory: string;
  hypothesis: string;
  expectedOutcome: string;
  originalVersion: string;
  testVersion: string;
  primarySuccessMetric: string;
  secondaryMetrics: string[];
  comparisonDesign: string;
  startDate: string;
  endDate: string;
  status: string;
  notes: string;
}

function createEmptyForm(seriesId = '', episodeId = ''): ExperimentFormState {
  return {
    id: null,
    seriesId,
    episodeId,
    baselineScriptId: '',
    revisedScriptId: '',
    name: '',
    changeCategory: 'Opening Hook',
    hypothesis: '',
    expectedOutcome: '',
    originalVersion: '',
    testVersion: '',
    primarySuccessMetric: 'Completion Rate (%)',
    secondaryMetrics: ['10-Second Retention (%)'],
    comparisonDesign: 'Before-and-After Observational Comparison',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    status: 'Planned',
    notes: '',
  };
}

export function ExperimentLabPage() {
  const { activeWorkspace } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [seriesFilter, setSeriesFilter] = useState<string>('');
  const [editorOpen, setEditorOpen] = useState(!!searchParams.get('seriesId'));
  const [resultModalExp, setResultModalExp] = useState<any | null>(null);
  const [confirmDeleteExpId, setConfirmDeleteExpId] = useState<number | null>(null);

  const [form, setForm] = useState<ExperimentFormState>(() =>
    createEmptyForm(searchParams.get('seriesId') || '', searchParams.get('episodeId') || '')
  );

  const [resultForm, setResultForm] = useState({
    metricName: 'Completion Rate (%)',
    metricUnit: '%' as '%' | 'sec' | 'USD' | 'count',
    baselineValue: '',
    testValue: '',
    sampleSizeBaseline: '',
    sampleSizeTest: '',
    notes: '',
  });

  const seriesQuery = useQuery({
    queryKey: ['series', activeWorkspace?.id],
    queryFn: () => apiRequest<{ series: any[] }>('/api/series'),
    enabled: !!activeWorkspace,
  });

  const experimentsQuery = useQuery({
    queryKey: ['experiments', activeWorkspace?.id, seriesFilter, statusFilter, categoryFilter],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (seriesFilter) qs.set('seriesId', seriesFilter);
      if (statusFilter && statusFilter !== 'All') qs.set('status', statusFilter);
      if (categoryFilter && categoryFilter !== 'All') qs.set('category', categoryFilter);
      const qStr = qs.toString() ? `?${qs.toString()}` : '';
      return apiRequest<{
        experiments: any[];
        summary: {
          total: number;
          runningCount: number;
          completedCount: number;
          observationalCount: number;
          controlledAbCount: number;
        };
        changeCategories: Array<{ category: string; focusWindow: string; description: string }>;
        comparisonDesigns: Array<{
          design: string;
          isControlledAbTest: boolean;
          integrityLabel: string;
          shortBadge: string;
          caveat: string;
        }>;
        metricOptions: string[];
      }>(`/api/experiments${qStr}`);
    },
    enabled: !!activeWorkspace,
  });

  const selectedFormSeriesId = form.seriesId || String(seriesQuery.data?.series?.[0]?.id || '');

  const formEpisodesQuery = useQuery({
    queryKey: ['series-episodes', activeWorkspace?.id, selectedFormSeriesId],
    queryFn: () => apiRequest<{ episodes: any[] }>(`/api/series/${selectedFormSeriesId}/episodes`),
    enabled: !!activeWorkspace && !!selectedFormSeriesId && editorOpen,
  });

  const formScriptsQuery = useQuery({
    queryKey: ['episode-scripts', activeWorkspace?.id, form.episodeId],
    queryFn: () => apiRequest<{ scripts: any[] }>(`/api/episodes/${form.episodeId}/scripts`),
    enabled: !!activeWorkspace && !!form.episodeId && editorOpen,
  });

  const saveExperimentMutation = useMutation({
    mutationFn: () => {
      const payload = {
        seriesId: Number(selectedFormSeriesId),
        episodeId: form.episodeId ? Number(form.episodeId) : null,
        baselineScriptId: form.baselineScriptId ? Number(form.baselineScriptId) : null,
        revisedScriptId: form.revisedScriptId ? Number(form.revisedScriptId) : null,
        name: form.name,
        changeCategory: form.changeCategory,
        hypothesis: form.hypothesis,
        expectedOutcome: form.expectedOutcome,
        originalVersion: form.originalVersion,
        testVersion: form.testVersion,
        primarySuccessMetric: form.primarySuccessMetric,
        secondaryMetrics: form.secondaryMetrics,
        comparisonDesign: form.comparisonDesign,
        startDate: form.startDate || null,
        endDate: form.endDate || null,
        status: form.status,
        notes: form.notes,
      };
      if (form.id) {
        return apiRequest(`/api/experiments/${form.id}`, {
          method: 'PUT',
          body: payload,
        });
      }
      return apiRequest('/api/experiments', {
        method: 'POST',
        body: payload,
      });
    },
    onSuccess: () => {
      toast.success(form.id ? 'Experiment updated' : 'Experiment created');
      queryClient.invalidateQueries({ queryKey: ['experiments'] });
      setEditorOpen(false);
      setForm(createEmptyForm());
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to save experiment'),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      apiRequest(`/api/experiments/${id}`, { method: 'PUT', body: { status } }),
    onSuccess: () => {
      toast.success('Experiment status updated');
      queryClient.invalidateQueries({ queryKey: ['experiments'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to update status'),
  });

  const deleteExperimentMutation = useMutation({
    mutationFn: (id: number) => apiRequest(`/api/experiments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Experiment deleted');
      setConfirmDeleteExpId(null);
      queryClient.invalidateQueries({ queryKey: ['experiments'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to delete experiment'),
  });

  const logResultMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/experiments/${resultModalExp.id}/results`, {
        method: 'POST',
        body: {
          metricName: resultForm.metricName,
          metricUnit: resultForm.metricUnit,
          baselineValue: Number(resultForm.baselineValue),
          testValue: Number(resultForm.testValue),
          sampleSizeBaseline: resultForm.sampleSizeBaseline
            ? Number(resultForm.sampleSizeBaseline)
            : null,
          sampleSizeTest: resultForm.sampleSizeTest ? Number(resultForm.sampleSizeTest) : null,
          notes: resultForm.notes,
        },
      }),
    onSuccess: () => {
      toast.success('Comparison measurement logged');
      queryClient.invalidateQueries({ queryKey: ['experiments'] });
      setResultModalExp(null);
      setResultForm({
        metricName: 'Completion Rate (%)',
        metricUnit: '%',
        baselineValue: '',
        testValue: '',
        sampleSizeBaseline: '',
        sampleSizeTest: '',
        notes: '',
      });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to log result'),
  });

  const deleteResultMutation = useMutation({
    mutationFn: ({ expId, resultId }: { expId: number; resultId: number }) =>
      apiRequest(`/api/experiments/${expId}/results/${resultId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Measurement removed');
      queryClient.invalidateQueries({ queryKey: ['experiments'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to remove measurement'),
  });

  const list = experimentsQuery.data?.experiments ?? [];
  const summary = experimentsQuery.data?.summary;
  const categoryMeta = experimentsQuery.data?.changeCategories ?? [];
  const categoryOptions =
    categoryMeta.length > 0 ? categoryMeta.map((c) => c.category) : FALLBACK_CATEGORIES;
  const designMetaList = experimentsQuery.data?.comparisonDesigns ?? [];
  const metricOptions = experimentsQuery.data?.metricOptions ?? FALLBACK_METRICS;

  const selectedCategoryInfo = categoryMeta.find((c) => c.category === form.changeCategory);
  const selectedDesignInfo = designMetaList.find((d) => d.design === form.comparisonDesign);

  const canCreate = ['Owner', 'Admin', 'Analyst', 'Writer'].includes(activeWorkspace?.role || '');
  const canLogResult = ['Owner', 'Admin', 'Analyst'].includes(activeWorkspace?.role || '');

  const liveResultPreview = useMemo(() => {
    const base = Number(resultForm.baselineValue);
    const test = Number(resultForm.testValue);
    if (
      resultForm.baselineValue.trim() === '' ||
      resultForm.testValue.trim() === '' ||
      !Number.isFinite(base) ||
      !Number.isFinite(test)
    ) {
      return null;
    }
    const abs = Math.round((test - base) * 100) / 100;
    const rel = base === 0 ? null : Math.round(((test - base) / Math.abs(base)) * 10000) / 100;
    return { abs, rel };
  }, [resultForm.baselineValue, resultForm.testValue]);

  const openCreateModal = () => {
    setForm(createEmptyForm(seriesFilter || '', ''));
    setEditorOpen(true);
  };

  const openEditModal = (exp: any) => {
    setForm({
      id: exp.id,
      seriesId: String(exp.seriesId),
      episodeId: exp.episodeId ? String(exp.episodeId) : '',
      baselineScriptId: exp.baselineScriptId ? String(exp.baselineScriptId) : '',
      revisedScriptId: exp.revisedScriptId ? String(exp.revisedScriptId) : '',
      name: exp.name,
      changeCategory: exp.changeCategory || 'Opening Hook',
      hypothesis: exp.hypothesis,
      expectedOutcome: exp.expectedOutcome || '',
      originalVersion: exp.originalVersion,
      testVersion: exp.testVersion,
      primarySuccessMetric: exp.primarySuccessMetric,
      secondaryMetrics: Array.isArray(exp.secondaryMetrics) ? exp.secondaryMetrics : [],
      comparisonDesign: exp.comparisonDesign || 'Before-and-After Observational Comparison',
      startDate: exp.startDate || '',
      endDate: exp.endDate || '',
      status: exp.status || 'Draft',
      notes: exp.notes || '',
    });
    setEditorOpen(true);
  };

  const openLogResultModal = (exp: any) => {
    const defaultMetric = exp.primarySuccessMetric || 'Completion Rate (%)';
    setResultForm({
      metricName: defaultMetric,
      metricUnit: inferUnitFromMetric(defaultMetric),
      baselineValue: '',
      testValue: '',
      sampleSizeBaseline: '',
      sampleSizeTest: '',
      notes: '',
    });
    setResultModalExp(exp);
  };

  const toggleSecondaryMetric = (metric: string) => {
    setForm((prev) => {
      const exists = prev.secondaryMetrics.includes(metric);
      if (exists) {
        return { ...prev, secondaryMetrics: prev.secondaryMetrics.filter((m) => m !== metric) };
      }
      if (prev.secondaryMetrics.length >= 6) {
        toast.error('Select up to 6 secondary metrics');
        return prev;
      }
      return { ...prev, secondaryMetrics: [...prev.secondaryMetrics, metric] };
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Experiment Lab</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Design structured storytelling experiments across 7 creative levers, link original and
            revised script versions, and compare absolute and relative audience lift with full
            methodological transparency.
          </p>
        </div>
        {canCreate && (
          <Button onClick={openCreateModal}>
            <Plus className="w-4 h-4" />
            New Experiment
          </Button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-xs text-[#94A3B8]">Experiments in View</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#F8FAFC] mt-1">
            {summary?.total ?? list.length}
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">
            Across {categoryOptions.length} creative categories
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[#94A3B8]">Active / Running</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#35A7FF] mt-1">
            {summary?.runningCount ?? 0}
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">Collecting audience data</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[#94A3B8]">Completed</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#21C58E] mt-1">
            {summary?.completedCount ?? 0}
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">Ready for writers’ room review</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[#94A3B8]">Study Integrity Split</div>
          <div className="text-sm font-mono tabular-nums text-[#F8FAFC] mt-2 space-y-0.5">
            <div className="text-[#F5B942]">
              {summary?.observationalCount ?? 0} Observational
            </div>
            <div className="text-[#21C58E]">
              {summary?.controlledAbCount ?? 0} External Controlled A/B
            </div>
          </div>
        </Card>
      </div>

      {/* Methodological Integrity Notice */}
      <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-[#10172A] border border-white/[0.08] text-xs text-[#94A3B8]">
        <ShieldAlert className="w-4 h-4 text-[#F5B942] shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <strong className="text-[#F8FAFC]">Study Integrity Policy:</strong> StoryPulse AI
          explicitly separates{' '}
          <span className="text-[#F5B942]">Before-and-After Observational Comparisons</span> from{' '}
          <span className="text-[#21C58E]">External Randomized Controlled A/B Splits</span>.
          Observational lift figures indicate promising directional changes but cannot prove
          causation without randomized traffic splitting.
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#151E33] border border-white/[0.08] w-fit">
          {STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-[#7C5CFC] text-white'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-48">
            <Select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="All">All 7 Change Categories</option>
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-48">
            <Select
              value={seriesFilter}
              onChange={(e) => setSeriesFilter(e.target.value)}
            >
              <option value="">All Series</option>
              {(seriesQuery.data?.series ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      {/* Experiment Cards */}
      {experimentsQuery.isLoading ? (
        <SkeletonRows rows={4} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<FlaskConical className="w-5 h-5" />}
          title="No experiments match the current filters"
          description="Create a structured creative experiment to test a sharper opening hook, earlier conflict, dialogue compression, emotional beat, cliffhanger, or paywall placement."
          action={
            canCreate ? <Button onClick={openCreateModal}>Create Experiment</Button> : undefined
          }
        />
      ) : (
        <div className="space-y-5">
          {list.map((exp) => {
            const isControlled = Boolean(exp.isControlledAbTest);
            const outcome = exp.outcomeSummary;
            const results: any[] = exp.results ?? [];
            const chartData = results.map((r) => ({
              metric:
                r.metricName.length > 24 ? `${r.metricName.slice(0, 22)}…` : r.metricName,
              fullName: r.metricName,
              Baseline: r.baselineValue,
              Test: r.testValue,
              unit: r.metricUnit || '%',
            }));

            return (
              <Card key={exp.id} className="p-5 space-y-4">
                {/* Header & Controls */}
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      <span className="px-2 py-0.5 rounded bg-[#7C5CFC]/15 text-[#A78BFA] border border-[#7C5CFC]/30 font-sans font-medium">
                        {exp.changeCategory || 'Opening Hook'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-sans font-medium ${
                          isControlled
                            ? 'bg-[#21C58E]/10 text-[#21C58E] border-[#21C58E]/30'
                            : 'bg-[#F5B942]/10 text-[#F5B942] border-[#F5B942]/30'
                        }`}
                      >
                        {isControlled ? (
                          <ShieldCheck className="w-3 h-3" />
                        ) : (
                          <ShieldAlert className="w-3 h-3" />
                        )}
                        {outcome?.shortBadge || exp.comparisonDesign}
                      </span>
                      {exp.isDemoData && (
                        <span className="text-[#F5B942]">· Simulated Demo</span>
                      )}
                    </div>

                    <div className="text-xs text-[#94A3B8]">
                      <span className="text-[#CBD5E1] font-medium">{exp.seriesTitle}</span>
                      {exp.episodeNumber
                        ? ` · ${padEpisode(exp.episodeNumber)} (${exp.episodeTitle})`
                        : ' · Series-wide'}
                    </div>

                    <h2 className="text-lg font-semibold text-[#F8FAFC]">{exp.name}</h2>

                    <div className="space-y-1 text-xs max-w-3xl">
                      <p className="text-[#CBD5E1] leading-relaxed">
                        <strong className="text-[#94A3B8]">Hypothesis:</strong> {exp.hypothesis}
                      </p>
                      {exp.expectedOutcome && (
                        <p className="text-[#CBD5E1] leading-relaxed">
                          <strong className="text-[#21C58E]">Expected Outcome:</strong>{' '}
                          {exp.expectedOutcome}
                        </p>
                      )}
                    </div>

                    {/* Primary & Secondary Metrics */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px]">
                      <span className="text-[#94A3B8]">
                        Primary Metric:{' '}
                        <strong className="text-[#F8FAFC]">{exp.primarySuccessMetric}</strong>
                      </span>
                      {Array.isArray(exp.secondaryMetrics) && exp.secondaryMetrics.length > 0 && (
                        <span className="text-[#94A3B8]">
                          Secondary:{' '}
                          <span className="text-[#CBD5E1]">
                            {exp.secondaryMetrics.join(' · ')}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canCreate ? (
                      <Select
                        className="w-32 h-9 text-xs"
                        value={exp.status}
                        onChange={(e) =>
                          statusMutation.mutate({ id: exp.id, status: e.target.value })
                        }
                      >
                        {['Draft', 'Planned', 'Running', 'Completed', 'Archived'].map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <span className="text-xs font-medium text-[#F8FAFC]">{exp.status}</span>
                    )}

                    {canLogResult && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openLogResultModal(exp)}
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        Log Result
                      </Button>
                    )}

                    {canCreate && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(exp)}
                          title="Edit experiment"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>

                        {confirmDeleteExpId === exp.id ? (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={deleteExperimentMutation.isPending}
                              onClick={() => deleteExperimentMutation.mutate(exp.id)}
                            >
                              Confirm
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmDeleteExpId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setConfirmDeleteExpId(exp.id)}
                            title="Delete experiment"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-[#94A3B8] hover:text-[#F06464]" />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Original vs Revised Version + Linked Script Versions */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-white/[0.06] text-xs">
                  <div className="p-3.5 rounded-lg bg-[#0B1020] border border-white/[0.06] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#94A3B8] font-semibold">Original Version (Baseline)</span>
                      {exp.baselineScript && (
                        <button
                          type="button"
                          onClick={() =>
                            exp.episodeId && navigate(`/story-ai?episodeId=${exp.episodeId}`)
                          }
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-[#35A7FF] hover:underline"
                        >
                          <FileText className="w-3 h-3" />
                          v{exp.baselineScript.versionNumber}
                          {exp.baselineScript.overallScore !== null
                            ? ` · Score ${exp.baselineScript.overallScore}`
                            : ''}
                        </button>
                      )}
                    </div>
                    <p className="text-[#CBD5E1] leading-relaxed">{exp.originalVersion}</p>
                    {exp.baselineScript && (
                      <div className="text-[11px] text-[#64748B]">
                        Linked Script: {exp.baselineScript.versionLabel} (
                        {exp.baselineScript.wordCount} words)
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 rounded-lg bg-[#0B1020] border border-[#35A7FF]/20 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#35A7FF] font-semibold">Revised Version (Test)</span>
                      {exp.revisedScript && (
                        <button
                          type="button"
                          onClick={() =>
                            exp.episodeId && navigate(`/story-ai?episodeId=${exp.episodeId}`)
                          }
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-[#21C58E] hover:underline"
                        >
                          <FileText className="w-3 h-3" />
                          v{exp.revisedScript.versionNumber}
                          {exp.revisedScript.overallScore !== null
                            ? ` · Score ${exp.revisedScript.overallScore}`
                            : ''}
                        </button>
                      )}
                    </div>
                    <p className="text-[#CBD5E1] leading-relaxed">{exp.testVersion}</p>
                    {exp.revisedScript ? (
                      <div className="text-[11px] text-[#64748B]">
                        Linked Script: {exp.revisedScript.versionLabel} (
                        {exp.revisedScript.wordCount} words)
                      </div>
                    ) : exp.episodeId ? (
                      <div className="text-[11px] text-[#64748B]">
                        No revised script version linked yet — upload v2 in Story AI and link via
                        Edit.
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Logged Results + Comparison Chart */}
                {results.length > 0 && (
                  <div className="pt-4 border-t border-white/[0.06] space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-2">
                        <BarChart3 className="w-4 h-4 text-[#35A7FF]" />
                        Measured Comparison Results
                        <span className="text-[11px] font-normal text-[#94A3B8]">
                          ({outcome?.integrityLabel || exp.comparisonDesign})
                        </span>
                      </div>
                      {outcome && (
                        <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
                          <span className="text-[#21C58E]">
                            {outcome.improvedCount} improved
                          </span>
                          {outcome.declinedCount > 0 && (
                            <span className="text-[#F06464]">
                              {outcome.declinedCount} declined
                            </span>
                          )}
                          {outcome.averageRelativeLiftPercent !== null && (
                            <span className="text-[#35A7FF]">
                              Avg Rel Lift:{' '}
                              {outcome.averageRelativeLiftPercent > 0 ? '+' : ''}
                              {outcome.averageRelativeLiftPercent}%
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Visual Baseline vs. Test Bar Chart */}
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-center">
                      <div className="xl:col-span-5 h-52 p-3 rounded-lg bg-[#0B1020] border border-white/[0.06]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={chartData}
                            margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                          >
                            <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                            <XAxis
                              dataKey="metric"
                              tick={{ fill: '#94A3B8', fontSize: 10 }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <YAxis
                              tick={{ fill: '#64748B', fontSize: 10 }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#10172A',
                                border: '1px solid rgba(255,255,255,0.1)',
                                borderRadius: 8,
                                fontSize: 12,
                              }}
                              labelFormatter={(_, payload) =>
                                payload?.[0]?.payload?.fullName || ''
                              }
                            />
                            <Legend wrapperStyle={{ fontSize: 11 }} />
                            <Bar
                              dataKey="Baseline"
                              fill="#64748B"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={36}
                            />
                            <Bar
                              dataKey="Test"
                              fill="#35A7FF"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={36}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>

                      {/* Metric Cards with Absolute + Relative % Improvement */}
                      <div className="xl:col-span-7 space-y-2.5">
                        {results.map((r: any) => {
                          const unit = r.metricUnit || '%';
                          const improved = r.deltaAbsolute > 0;
                          const declined = r.deltaAbsolute < 0;
                          return (
                            <div
                              key={r.id}
                              className="p-3 rounded-lg bg-[#0B1020] border border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="font-medium text-[#F8FAFC]">{r.metricName}</div>
                                <div className="text-[11px] text-[#94A3B8] font-mono tabular-nums">
                                  Baseline: {formatMetricValue(r.baselineValue, unit)} → Test:{' '}
                                  <span className="text-[#F8FAFC]">
                                    {formatMetricValue(r.testValue, unit)}
                                  </span>
                                </div>
                                {(r.sampleSizeBaseline || r.sampleSizeTest) && (
                                  <div className="text-[10px] text-[#64748B] font-mono">
                                    Sample: Baseline n=
                                    {r.sampleSizeBaseline?.toLocaleString() ?? 'N/A'} · Test n=
                                    {r.sampleSizeTest?.toLocaleString() ?? 'N/A'}
                                  </div>
                                )}
                                {r.notes && (
                                  <div className="text-[11px] text-[#64748B]">{r.notes}</div>
                                )}
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <div className="text-right font-mono tabular-nums">
                                  <div
                                    className={`font-semibold inline-flex items-center gap-1 ${
                                      improved
                                        ? 'text-[#21C58E]'
                                        : declined
                                          ? 'text-[#F06464]'
                                          : 'text-[#94A3B8]'
                                    }`}
                                  >
                                    {improved ? (
                                      <ArrowUpRight className="w-3.5 h-3.5" />
                                    ) : declined ? (
                                      <ArrowDownRight className="w-3.5 h-3.5" />
                                    ) : (
                                      <Minus className="w-3.5 h-3.5" />
                                    )}
                                    {formatAbsoluteDelta(r.deltaAbsolute, unit)}
                                  </div>
                                  <div className="text-[11px] text-[#94A3B8]">
                                    {r.deltaRelativePercent === null ||
                                    r.deltaRelativePercent === undefined
                                      ? 'Rel: N/A'
                                      : `Rel: ${r.deltaRelativePercent > 0 ? '+' : ''}${r.deltaRelativePercent}%`}
                                  </div>
                                </div>

                                {canLogResult && (
                                  <button
                                    type="button"
                                    title="Remove measurement"
                                    onClick={() =>
                                      deleteResultMutation.mutate({
                                        expId: exp.id,
                                        resultId: r.id,
                                      })
                                    }
                                    className="text-[#64748B] hover:text-[#F06464] transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Sample-Size Warning & Methodological Integrity Caveat */}
                    {outcome?.hasLowSampleWarning && outcome.sampleSizeWarningMessage && (
                      <div className="p-2.5 rounded-lg bg-[#F5B942]/10 border border-[#F5B942]/30 text-[11px] text-[#F5B942] flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{outcome.sampleSizeWarningMessage}</span>
                      </div>
                    )}

                    {outcome?.integrityCaveat && (
                      <div className="text-[11px] text-[#94A3B8] leading-relaxed bg-[#0B1020]/70 border border-white/[0.06] rounded-lg px-3 py-2">
                        <strong className="text-[#CBD5E1]">Methodological Note:</strong>{' '}
                        {outcome.integrityCaveat}
                      </div>
                    )}
                  </div>
                )}

                {/* Footer Window & Notes */}
                {(exp.startDate || exp.notes) && (
                  <div className="text-[11px] text-[#64748B] pt-2 border-t border-white/[0.06] flex flex-wrap justify-between gap-2">
                    <span>
                      Window: {exp.startDate || 'TBD'} → {exp.endDate || 'Ongoing'}
                    </span>
                    {exp.notes && <span>{exp.notes}</span>}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Experiment Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={form.id ? 'Edit Creative Experiment' : 'Create Creative Experiment'}
        description="Specify the storytelling change category, hypothesis, expected outcome, linked script drafts, and comparison methodology."
        maxWidth="max-w-2xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveExperimentMutation.mutate();
          }}
          className="space-y-4 max-h-[75vh] overflow-y-auto pr-1"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-[#94A3B8] mb-1">Experiment Name</label>
              <Input
                required
                placeholder="e.g., Ep 09 Cold-Open & Registry Cliffhanger Recut"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Series</label>
              <Select
                value={selectedFormSeriesId}
                onChange={(e) =>
                  setForm({
                    ...form,
                    seriesId: e.target.value,
                    episodeId: '',
                    baselineScriptId: '',
                    revisedScriptId: '',
                  })
                }
              >
                {(seriesQuery.data?.series ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Episode (optional)</label>
              <Select
                value={form.episodeId}
                onChange={(e) =>
                  setForm({
                    ...form,
                    episodeId: e.target.value,
                    baselineScriptId: '',
                    revisedScriptId: '',
                  })
                }
              >
                <option value="">Series-wide</option>
                {(formEpisodesQuery.data?.episodes ?? []).map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    {padEpisode(ep.episodeNumber)} — {ep.title}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Creative Change Category & Study Design */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">
                Creative Change Category (7 Levers)
              </label>
              <Select
                value={form.changeCategory}
                onChange={(e) => setForm({ ...form, changeCategory: e.target.value })}
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </Select>
              {selectedCategoryInfo && (
                <p className="text-[11px] text-[#64748B] mt-1">
                  Window: {selectedCategoryInfo.focusWindow} — {selectedCategoryInfo.description}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Study Design & Integrity</label>
              <Select
                value={form.comparisonDesign}
                onChange={(e) => setForm({ ...form, comparisonDesign: e.target.value })}
              >
                {FALLBACK_DESIGNS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
              {selectedDesignInfo && (
                <p className="text-[11px] text-[#64748B] mt-1">{selectedDesignInfo.caveat}</p>
              )}
            </div>
          </div>

          {/* Hypothesis & Expected Outcome */}
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Hypothesis</label>
            <Textarea
              required
              rows={2}
              placeholder="What storytelling change are you testing, and why do you hypothesize it relates to retention or continuation?"
              value={form.hypothesis}
              onChange={(e) => setForm({ ...form, hypothesis: e.target.value })}
            />
          </div>

          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">
              Expected Outcome / Success Threshold
            </label>
            <Input
              placeholder="e.g., Lift 10s retention by +5 pp and push Episode 10 continuation above 65%"
              value={form.expectedOutcome}
              onChange={(e) => setForm({ ...form, expectedOutcome: e.target.value })}
            />
          </div>

          {/* Linked Saved Script Versions (when an episode is selected) */}
          {form.episodeId && (
            <div className="p-3.5 rounded-lg bg-[#0B1020] border border-white/[0.08] space-y-2.5">
              <div className="text-xs font-medium text-[#F8FAFC] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#7C5CFC]" />
                Link Saved Script Versions (Optional)
              </div>
              {(formScriptsQuery.data?.scripts ?? []).length === 0 ? (
                <p className="text-[11px] text-[#64748B]">
                  No scripts are saved for this episode yet. You can still describe both versions
                  below and link drafts later after uploading in Story AI.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Original Saved Script (Baseline)
                    </label>
                    <Select
                      value={form.baselineScriptId}
                      onChange={(e) => setForm({ ...form, baselineScriptId: e.target.value })}
                    >
                      <option value="">None linked</option>
                      {(formScriptsQuery.data?.scripts ?? []).map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          v{sc.versionNumber} — {sc.versionLabel}
                          {sc.overallScore !== null ? ` (Score ${sc.overallScore})` : ''}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Revised Saved Script (Test)
                    </label>
                    <Select
                      value={form.revisedScriptId}
                      onChange={(e) => setForm({ ...form, revisedScriptId: e.target.value })}
                    >
                      <option value="">None linked</option>
                      {(formScriptsQuery.data?.scripts ?? []).map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          v{sc.versionNumber} — {sc.versionLabel}
                          {sc.overallScore !== null ? ` (Score ${sc.overallScore})` : ''}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Original vs Test Descriptions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">
                Original Version Description
              </label>
              <Textarea
                required
                rows={3}
                placeholder="Describe the original scene, hook, pacing, or cliffhanger."
                value={form.originalVersion}
                onChange={(e) => setForm({ ...form, originalVersion: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Test Version Description</label>
              <Textarea
                required
                rows={3}
                placeholder="Describe the revised cut or script modification being tested."
                value={form.testVersion}
                onChange={(e) => setForm({ ...form, testVersion: e.target.value })}
              />
            </div>
          </div>

          {/* Primary & Secondary Metrics */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Primary Success Metric</label>
              <Select
                value={form.primarySuccessMetric}
                onChange={(e) => setForm({ ...form, primarySuccessMetric: e.target.value })}
              >
                {metricOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label className="block text-xs text-[#94A3B8] mb-1.5">
                Secondary Metrics to Monitor ({form.secondaryMetrics.length}/6)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {metricOptions
                  .filter((m) => m !== form.primarySuccessMetric)
                  .map((m) => {
                    const selected = form.secondaryMetrics.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleSecondaryMetric(m)}
                        className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
                          selected
                            ? 'bg-[#35A7FF]/20 border-[#35A7FF]/50 text-[#F8FAFC]'
                            : 'bg-[#0B1020] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {selected && (
                          <CheckCircle2 className="w-3 h-3 inline mr-1 text-[#35A7FF]" />
                        )}
                        {m}
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>

          {/* Dates & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Start Date</label>
              <Input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">End Date</label>
              <Input
                type="date"
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Status</label>
              <Select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {['Draft', 'Planned', 'Running', 'Completed', 'Archived'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Production Notes</label>
            <Input
              placeholder="Cohort window, release platform, or known confounders..."
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
            <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveExperimentMutation.isPending}>
              {saveExperimentMutation.isPending
                ? 'Saving...'
                : form.id
                  ? 'Save Changes'
                  : 'Create Experiment'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Log Result Modal */}
      <Modal
        open={!!resultModalExp}
        onClose={() => setResultModalExp(null)}
        title={`Log Comparison Measurement — ${resultModalExp?.name || ''}`}
        description={`Stamped as: ${resultModalExp?.outcomeSummary?.integrityLabel || resultModalExp?.comparisonDesign || 'Observational Comparison'}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            logResultMutation.mutate();
          }}
          className="space-y-4"
        >
          {/* Quick Metric Presets from this Experiment */}
          {resultModalExp && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-[#94A3B8]">
                Quick-fill from experiment metrics:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  resultModalExp.primarySuccessMetric,
                  ...(Array.isArray(resultModalExp.secondaryMetrics)
                    ? resultModalExp.secondaryMetrics
                    : []),
                ]
                  .filter(Boolean)
                  .map((m: string) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() =>
                        setResultForm((prev) => ({
                          ...prev,
                          metricName: m,
                          metricUnit: inferUnitFromMetric(m),
                        }))
                      }
                      className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
                        resultForm.metricName === m
                          ? 'bg-[#7C5CFC]/20 border-[#7C5CFC]/50 text-[#F8FAFC]'
                          : 'bg-[#0B1020] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-[#94A3B8] mb-1">Metric Name</label>
              <Input
                required
                value={resultForm.metricName}
                onChange={(e) => setResultForm({ ...resultForm, metricName: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Unit</label>
              <Select
                value={resultForm.metricUnit}
                onChange={(e) =>
                  setResultForm({
                    ...resultForm,
                    metricUnit: e.target.value as '%' | 'sec' | 'USD' | 'count',
                  })
                }
              >
                <option value="%">Percent (%)</option>
                <option value="sec">Seconds (sec)</option>
                <option value="USD">Currency (USD)</option>
                <option value="count">Count</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Baseline Value</label>
              <Input
                type="number"
                step="0.01"
                required
                value={resultForm.baselineValue}
                onChange={(e) => setResultForm({ ...resultForm, baselineValue: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Test Value</label>
              <Input
                type="number"
                step="0.01"
                required
                value={resultForm.testValue}
                onChange={(e) => setResultForm({ ...resultForm, testValue: e.target.value })}
              />
            </div>
          </div>

          {/* Live Delta Preview */}
          {liveResultPreview && (
            <div className="p-3 rounded-lg bg-[#0B1020] border border-white/[0.08] flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="text-[#94A3B8]">Calculated Improvement:</span>
              <div className="flex items-center gap-4">
                <span
                  className={
                    liveResultPreview.abs > 0
                      ? 'text-[#21C58E] font-semibold'
                      : liveResultPreview.abs < 0
                        ? 'text-[#F06464] font-semibold'
                        : 'text-[#94A3B8]'
                  }
                >
                  Abs: {formatAbsoluteDelta(liveResultPreview.abs, resultForm.metricUnit)}
                </span>
                <span className="text-[#35A7FF]">
                  Rel:{' '}
                  {liveResultPreview.rel === null
                    ? 'N/A (baseline = 0)'
                    : `${liveResultPreview.rel > 0 ? '+' : ''}${liveResultPreview.rel}%`}
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Baseline Sample Size</label>
              <Input
                type="number"
                min={1}
                placeholder="e.g., 34200"
                value={resultForm.sampleSizeBaseline}
                onChange={(e) =>
                  setResultForm({ ...resultForm, sampleSizeBaseline: e.target.value })
                }
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Test Sample Size</label>
              <Input
                type="number"
                min={1}
                placeholder="e.g., 31800"
                value={resultForm.sampleSizeTest}
                onChange={(e) => setResultForm({ ...resultForm, sampleSizeTest: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Measurement Notes</label>
            <Input
              placeholder="Release window, traffic source, or confounding events..."
              value={resultForm.notes}
              onChange={(e) => setResultForm({ ...resultForm, notes: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
            <Button type="button" variant="outline" onClick={() => setResultModalExp(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={logResultMutation.isPending}>
              {logResultMutation.isPending ? 'Saving...' : 'Save Measurement'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
