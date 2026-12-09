import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, FlaskConical, Plus } from 'lucide-react';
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

export function ExperimentLabPage() {
  const { activeWorkspace } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [createOpen, setCreateOpen] = useState(!!searchParams.get('seriesId'));
  const [resultModalExp, setResultModalExp] = useState<any | null>(null);

  const [form, setForm] = useState({
    seriesId: searchParams.get('seriesId') || '',
    episodeId: searchParams.get('episodeId') || '',
    name: '',
    hypothesis: '',
    originalVersion: '',
    testVersion: '',
    primarySuccessMetric: 'Completion Rate',
    comparisonDesign: 'Before-and-After Observational Comparison',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    status: 'Planned',
    notes: '',
  });

  const [resultForm, setResultForm] = useState({
    metricName: 'Completion Rate (%)',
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
    queryKey: ['experiments', activeWorkspace?.id],
    queryFn: () => apiRequest<{ experiments: any[] }>('/api/experiments'),
    enabled: !!activeWorkspace,
  });

  const selectedFormSeriesId = form.seriesId || String(seriesQuery.data?.series?.[0]?.id || '');

  const formEpisodesQuery = useQuery({
    queryKey: ['series-episodes', activeWorkspace?.id, selectedFormSeriesId],
    queryFn: () => apiRequest<{ episodes: any[] }>(`/api/series/${selectedFormSeriesId}/episodes`),
    enabled: !!activeWorkspace && !!selectedFormSeriesId,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/experiments', {
        method: 'POST',
        body: {
          ...form,
          seriesId: Number(selectedFormSeriesId),
          episodeId: form.episodeId ? Number(form.episodeId) : null,
        },
      }),
    onSuccess: () => {
      toast.success('Experiment created');
      queryClient.invalidateQueries({ queryKey: ['experiments'] });
      setCreateOpen(false);
      setForm({
        ...form,
        name: '',
        hypothesis: '',
        originalVersion: '',
        testVersion: '',
        notes: '',
      });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to create experiment'),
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

  const logResultMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/experiments/${resultModalExp.id}/results`, {
        method: 'POST',
        body: {
          metricName: resultForm.metricName,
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
      toast.success('Observational comparison result logged');
      queryClient.invalidateQueries({ queryKey: ['experiments'] });
      setResultModalExp(null);
      setResultForm({
        metricName: 'Completion Rate (%)',
        baselineValue: '',
        testValue: '',
        sampleSizeBaseline: '',
        sampleSizeTest: '',
        notes: '',
      });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to log result'),
  });

  const list = (experimentsQuery.data?.experiments ?? []).filter(
    (e) => statusFilter === 'All' || e.status === statusFilter
  );

  const canCreate = ['Owner', 'Admin', 'Analyst', 'Writer'].includes(activeWorkspace?.role || '');
  const canLogResult = ['Owner', 'Admin', 'Analyst'].includes(activeWorkspace?.role || '');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Experiment Lab</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Turn retention hypotheses into structured creative tests and track before-and-after
            observational outcomes transparently.
          </p>
        </div>
        {canCreate && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" />
            New Experiment
          </Button>
        )}
      </div>

      {/* Status Filter Tabs */}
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

      {experimentsQuery.isLoading ? (
        <SkeletonRows rows={4} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<FlaskConical className="w-5 h-5" />}
          title="No experiments in this view"
          description="Create an experiment to test a sharper opening hook, earlier conflict, trimmed dialogue, or alternate cliffhanger."
          action={canCreate ? <Button onClick={() => setCreateOpen(true)}>Create Experiment</Button> : undefined}
        />
      ) : (
        <div className="space-y-4">
          {list.map((exp) => (
            <Card key={exp.id} className="p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs text-[#94A3B8]">
                    {exp.seriesTitle}
                    {exp.episodeNumber ? ` · ${padEpisode(exp.episodeNumber)} (${exp.episodeTitle})` : ''} ·{' '}
                    Primary metric: <span className="text-[#F8FAFC]">{exp.primarySuccessMetric}</span> ·{' '}
                    <span className="text-[#35A7FF]">{exp.comparisonDesign}</span>
                  </div>
                  <h2 className="text-lg font-semibold text-[#F8FAFC]">{exp.name}</h2>
                  <p className="text-xs text-[#CBD5E1] leading-relaxed max-w-3xl">
                    <strong className="text-[#94A3B8]">Hypothesis:</strong> {exp.hypothesis}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canCreate ? (
                    <Select
                      className="w-36 h-9 text-xs"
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
                      variant="outline"
                      size="sm"
                      onClick={() => setResultModalExp(exp)}
                    >
                      Log Results
                    </Button>
                  )}
                </div>
              </div>

              {/* Original vs Test Version */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-white/[0.06] text-xs">
                <div>
                  <div className="text-[#64748B] font-medium">Original Version</div>
                  <p className="text-[#CBD5E1] mt-1 leading-relaxed">{exp.originalVersion}</p>
                </div>
                <div>
                  <div className="text-[#35A7FF] font-medium">Test Version</div>
                  <p className="text-[#CBD5E1] mt-1 leading-relaxed">{exp.testVersion}</p>
                </div>
              </div>

              {/* Logged Results */}
              {exp.results?.length > 0 && (
                <div className="pt-3 border-t border-white/[0.06] space-y-2">
                  <div className="text-xs font-medium text-[#94A3B8]">
                    Measured Comparison Results ({exp.comparisonDesign})
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {exp.results.map((r: any) => {
                      const positive = r.deltaAbsolute >= 0;
                      return (
                        <div
                          key={r.id}
                          className="py-2.5 px-3.5 rounded-lg bg-[#0B1020] flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-medium text-[#F8FAFC]">{r.metricName}</div>
                            <div className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                              Baseline: {r.baselineValue} → Test: {r.testValue}
                            </div>
                          </div>
                          <div
                            className={`font-mono tabular-nums font-semibold inline-flex items-center gap-1 ${
                              positive ? 'text-[#21C58E]' : 'text-[#F06464]'
                            }`}
                          >
                            {positive ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5" />
                            )}
                            {positive ? '+' : ''}
                            {r.deltaAbsolute}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {(exp.startDate || exp.notes) && (
                <div className="text-[11px] text-[#64748B] pt-2 border-t border-white/[0.06] flex flex-wrap justify-between gap-2">
                  <span>
                    Window: {exp.startDate || 'TBD'} → {exp.endDate || 'Ongoing'}
                  </span>
                  {exp.notes && <span>{exp.notes}</span>}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* Create Experiment Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Creative Experiment"
        description="Define a clear hypothesis, baseline vs. test creative version, and primary metric."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Experiment Name</label>
            <Input
              required
              placeholder="e.g., Ep 09 Cold-Open & Cliffhanger Recut"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Series</label>
              <Select
                value={selectedFormSeriesId}
                onChange={(e) => setForm({ ...form, seriesId: e.target.value, episodeId: '' })}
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
                onChange={(e) => setForm({ ...form, episodeId: e.target.value })}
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

          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Hypothesis</label>
            <Textarea
              required
              rows={2}
              placeholder="What storytelling change are you testing, and what audience behavior might shift?"
              value={form.hypothesis}
              onChange={(e) => setForm({ ...form, hypothesis: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Original Version</label>
              <Textarea
                required
                rows={3}
                value={form.originalVersion}
                onChange={(e) => setForm({ ...form, originalVersion: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Test Version</label>
              <Textarea
                required
                rows={3}
                value={form.testVersion}
                onChange={(e) => setForm({ ...form, testVersion: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Primary Success Metric</label>
              <Select
                value={form.primarySuccessMetric}
                onChange={(e) => setForm({ ...form, primarySuccessMetric: e.target.value })}
              >
                <option>Completion Rate</option>
                <option>10-Second Retention Rate</option>
                <option>50% Midpoint Retention</option>
                <option>Next-Episode Continuation Rate</option>
                <option>Paywall Conversion Rate</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Study Design</label>
              <Select
                value={form.comparisonDesign}
                onChange={(e) => setForm({ ...form, comparisonDesign: e.target.value })}
              >
                <option>Before-and-After Observational Comparison</option>
                <option>Randomized Controlled Split (External Platform)</option>
              </Select>
            </div>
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
          </div>

          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Notes</label>
            <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Saving...' : 'Create Experiment'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Log Result Modal */}
      <Modal
        open={!!resultModalExp}
        onClose={() => setResultModalExp(null)}
        title={`Log Results — ${resultModalExp?.name || ''}`}
        description="Record baseline vs. test measurements. Before-and-after comparisons are labelled as observational rather than randomized controlled trials."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            logResultMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Metric Name</label>
            <Input
              required
              value={resultForm.metricName}
              onChange={(e) => setResultForm({ ...resultForm, metricName: e.target.value })}
            />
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
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Baseline Sample Size</label>
              <Input
                type="number"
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
                value={resultForm.sampleSizeTest}
                onChange={(e) => setResultForm({ ...resultForm, sampleSizeTest: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Notes</label>
            <Input
              value={resultForm.notes}
              onChange={(e) => setResultForm({ ...resultForm, notes: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setResultModalExp(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={logResultMutation.isPending}>
              {logResultMutation.isPending ? 'Saving...' : 'Save Result'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
