import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import {
  formatCompactNumber,
  formatCurrency,
  formatDuration,
  formatPercent,
  padEpisode,
} from '../lib/utils.ts';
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
import { CsvImportModal } from '../components/analytics/CsvImportModal.tsx';
import { toast } from 'sonner';

export function SeriesDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { activeWorkspace } = useAuth();
  const queryClient = useQueryClient();

  const [addEpOpen, setAddEpOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const [epForm, setEpForm] = useState({
    episodeNumber: 1,
    title: '',
    description: '',
    durationSeconds: 120,
    releaseDate: new Date().toISOString().slice(0, 10),
    openingHook: '',
    mainConflict: '',
    emotionalTurningPoint: '',
    reveal: '',
    cliffhanger: '',
    endingType: 'Cliffhanger',
  });

  const detailQuery = useQuery({
    queryKey: ['series-detail', activeWorkspace?.id, id],
    queryFn: () => apiRequest<any>(`/api/series/${id}`),
    enabled: !!activeWorkspace && !!id,
  });

  const createEpMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/series/${id}/episodes`, {
        method: 'POST',
        body: epForm,
      }),
    onSuccess: () => {
      toast.success('Episode added');
      queryClient.invalidateQueries({ queryKey: ['series-detail', activeWorkspace?.id, id] });
      setAddEpOpen(false);
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to add episode'),
  });

  const data = detailQuery.data;
  const sr = data?.series;
  const eps: any[] = data?.episodes ?? [];
  const stats = data?.stats;

  const canWrite = ['Owner', 'Admin', 'Writer'].includes(activeWorkspace?.role || '');
  const canImport = ['Owner', 'Admin', 'Analyst'].includes(activeWorkspace?.role || '');

  const openAddEpisode = () => {
    const nextNum = eps.length > 0 ? Math.max(...eps.map((e) => e.episodeNumber)) + 1 : 1;
    setEpForm({
      episodeNumber: nextNum,
      title: '',
      description: '',
      durationSeconds: 120,
      releaseDate: new Date().toISOString().slice(0, 10),
      openingHook: '',
      mainConflict: '',
      emotionalTurningPoint: '',
      reveal: '',
      cliffhanger: '',
      endingType: 'Cliffhanger',
    });
    setAddEpOpen(true);
  };

  if (detailQuery.isLoading) {
    return <SkeletonRows rows={6} />;
  }

  if (!sr) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-[#94A3B8]">Series not found in this workspace.</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/series')}>
          Back to My Series
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Link
          to="/series"
          className="inline-flex items-center gap-2 text-xs text-[#94A3B8] hover:text-white transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to My Series
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          {canImport && (
            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
              <Upload className="w-3.5 h-3.5" />
              Import Analytics CSV
            </Button>
          )}
          {canWrite && (
            <Button size="sm" onClick={openAddEpisode}>
              <Plus className="w-3.5 h-3.5" />
              Add Episode
            </Button>
          )}
        </div>
      </div>

      {/* Series Hero Card */}
      <Card className="p-6">
        <div className="flex flex-col md:flex-row gap-6">
          <div className="w-36 sm:w-44 aspect-[3/4] rounded-lg overflow-hidden bg-[#0B1020] border border-white/[0.1] shrink-0">
            {sr.coverImage && (
              <img
                src={sr.coverImage}
                alt={sr.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            )}
          </div>

          <div className="flex-1 flex flex-col justify-between space-y-4">
            <div>
              <div className="text-xs text-[#94A3B8]">
                {sr.genre} · {sr.language} · {sr.format} · {sr.platform}
                {sr.isDemoData ? ' · Simulated Demo Series' : ''}
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC] mt-1">{sr.title}</h1>
              <p className="text-sm text-[#94A3B8] mt-2 max-w-3xl leading-relaxed">
                {sr.description}
              </p>
              <div className="text-xs text-[#64748B] mt-3">
                Target audience: {sr.targetAudience} · Release: {sr.releaseDate || 'TBD'} · Status:{' '}
                <span className="text-[#F8FAFC]">{sr.status}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-4 border-t border-white/[0.06]">
              <div>
                <div className="text-xs text-[#64748B]">Total Views</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {formatCompactNumber(stats?.totalViews)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#64748B]">Mean Completion</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-[#7C5CFC] mt-0.5">
                  {formatPercent(stats?.meanCompletionRate)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#64748B]">Mean Continuation</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-[#35A7FF] mt-0.5">
                  {formatPercent(stats?.meanContinuationRate)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#64748B]">Paywall Conv.</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-[#21C58E] mt-0.5">
                  {formatPercent(stats?.overallPaywallConversionRate)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#64748B]">Revenue</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {formatCurrency(stats?.totalRevenue)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Episodes Table */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              Episodes ({eps.length})
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Select any episode to inspect retention curves, drop-offs, script analysis, and recommendations together.
            </p>
          </div>
        </div>

        {eps.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<FileText className="w-5 h-5" />}
              title="No episodes added yet"
              description="Add episodes manually or import a CSV analytics file to automatically populate episode records."
              action={canWrite ? <Button onClick={openAddEpisode}>Add Episode 01</Button> : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#10172A] text-xs text-[#94A3B8] border-b border-white/[0.06]">
                <tr>
                  <th className="px-5 py-3 font-medium">Episode</th>
                  <th className="px-4 py-3 font-medium text-right">Duration</th>
                  <th className="px-4 py-3 font-medium text-right">Views</th>
                  <th className="px-4 py-3 font-medium text-right">Completion</th>
                  <th className="px-4 py-3 font-medium text-right">Continuation</th>
                  <th className="px-4 py-3 font-medium">Largest Drop</th>
                  <th className="px-4 py-3 font-medium">Script / Story AI</th>
                  <th className="px-5 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {eps.map((ep) => {
                  const a = ep.analytics;
                  const clsColor =
                    a?.retentionClassification === 'Strong retention'
                      ? 'text-[#21C58E]'
                      : a?.retentionClassification === 'Weak retention'
                        ? 'text-[#F06464]'
                        : 'text-[#F8FAFC]';
                  return (
                    <tr
                      key={ep.id}
                      className="hover:bg-white/[0.03] transition-colors cursor-pointer"
                      onClick={() => navigate(`/episodes/${ep.id}`)}
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-[#F8FAFC]">
                          <span className="font-mono text-[#7C5CFC] mr-2">
                            {padEpisode(ep.episodeNumber)}
                          </span>
                          {ep.title}
                        </div>
                        <div className="text-xs text-[#64748B] mt-0.5 truncate max-w-xs">
                          {ep.endingType} · {a?.retentionClassification || 'No analytics'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-xs text-[#94A3B8]">
                        {formatDuration(ep.durationSeconds)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-xs">
                        {a ? a.views.toLocaleString() : 'Not available'}
                      </td>
                      <td className={`px-4 py-3.5 text-right font-mono tabular-nums text-xs font-semibold ${clsColor}`}>
                        {a ? formatPercent(a.completionRate) : 'Not available'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-xs text-[#35A7FF]">
                        {a ? formatPercent(a.nextEpisodeContinuationRate) : 'Not available'}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-mono tabular-nums text-[#94A3B8]">
                        {a?.largestDropSegment
                          ? `${a.largestDropSegment.fromLabel}→${a.largestDropSegment.toLabel} (-${a.largestDropSegment.dropPercent} pp)`
                          : 'Not available'}
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        {ep.hasAiAnalysis ? (
                          <span className="inline-flex items-center gap-1.5 text-[#21C58E]">
                            <Sparkles className="w-3.5 h-3.5" />
                            Analyzed
                          </span>
                        ) : ep.script ? (
                          <span className="inline-flex items-center gap-1.5 text-[#35A7FF]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Script uploaded
                          </span>
                        ) : (
                          <span className="text-[#64748B]">No script</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/episodes/${ep.id}`);
                          }}
                        >
                          Open
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add Episode Modal */}
      <Modal
        open={addEpOpen}
        onClose={() => setAddEpOpen(false)}
        title={`Add Episode to ${sr.title}`}
        description="Log episode metadata and storytelling structure beats."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createEpMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Episode #</label>
              <Input
                type="number"
                min={1}
                required
                value={epForm.episodeNumber}
                onChange={(e) => setEpForm({ ...epForm, episodeNumber: Number(e.target.value) })}
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs text-[#94A3B8] mb-1">Episode Title</label>
              <Input
                required
                placeholder="e.g., Harbor Confrontation"
                value={epForm.title}
                onChange={(e) => setEpForm({ ...epForm, title: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Duration (seconds)</label>
              <Input
                type="number"
                min={15}
                value={epForm.durationSeconds}
                onChange={(e) => setEpForm({ ...epForm, durationSeconds: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Release Date</label>
              <Input
                type="date"
                value={epForm.releaseDate}
                onChange={(e) => setEpForm({ ...epForm, releaseDate: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Ending Type</label>
              <Select
                value={epForm.endingType}
                onChange={(e) => setEpForm({ ...epForm, endingType: e.target.value })}
              >
                <option>Cliffhanger</option>
                <option>Shock Reveal Cliffhanger</option>
                <option>Emotional Turning Point</option>
                <option>Soft Transition</option>
                <option>Season Finale Hook</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Synopsis</label>
            <Textarea
              rows={2}
              value={epForm.description}
              onChange={(e) => setEpForm({ ...epForm, description: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Opening Hook</label>
              <Input
                value={epForm.openingHook}
                onChange={(e) => setEpForm({ ...epForm, openingHook: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Main Conflict</label>
              <Input
                value={epForm.mainConflict}
                onChange={(e) => setEpForm({ ...epForm, mainConflict: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Emotional Turning Point</label>
              <Input
                value={epForm.emotionalTurningPoint}
                onChange={(e) => setEpForm({ ...epForm, emotionalTurningPoint: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Reveal</label>
              <Input
                value={epForm.reveal}
                onChange={(e) => setEpForm({ ...epForm, reveal: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Cliffhanger</label>
            <Input
              value={epForm.cliffhanger}
              onChange={(e) => setEpForm({ ...epForm, cliffhanger: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setAddEpOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createEpMutation.isPending}>
              {createEpMutation.isPending ? 'Adding...' : 'Add Episode'}
            </Button>
          </div>
        </form>
      </Modal>

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        seriesList={[{ id: sr.id, title: sr.title }]}
        defaultSeriesId={sr.id}
      />
    </div>
  );
}
