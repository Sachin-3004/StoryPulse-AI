import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, Film, Plus, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatCompactNumber, formatPercent } from '../lib/utils.ts';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  Select,
  SkeletonRows,
  Textarea,
} from '../components/ui/primitives.tsx';
import { CsvImportModal } from '../components/analytics/CsvImportModal.tsx';
import { toast } from 'sonner';

const COVER_PRESETS = [
  { label: 'Harbor Noir (Default)', value: '/src/assets/images/cover_last_promise_1796765976958.jpg' },
  { label: 'Courthouse Dusk', value: '/src/assets/images/cover_neon_verdict_1796765978271.jpg' },
  { label: 'Monsoon Heritage', value: '/src/assets/images/cover_monsoon_heir_1796765978747.jpg' },
];

export function SeriesPage() {
  const { activeWorkspace } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [search, setSearch] = useState('');

  const [form, setForm] = useState({
    title: '',
    description: '',
    genre: 'Romantic thriller',
    language: 'Tamil',
    format: 'Vertical microdrama',
    plannedEpisodes: 12,
    releaseDate: '2026-12-01',
    targetAudience: '18-34 Mobile Vertical Drama Viewers',
    platform: 'Vertical OTT App',
    coverImage: COVER_PRESETS[0].value,
    status: 'Active',
  });

  const seriesQuery = useQuery({
    queryKey: ['series', activeWorkspace?.id],
    queryFn: () => apiRequest<{ series: any[] }>('/api/series'),
    enabled: !!activeWorkspace,
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      editing
        ? apiRequest(`/api/series/${editing.id}`, { method: 'PUT', body: form })
        : apiRequest('/api/series', { method: 'POST', body: form }),
    onSuccess: () => {
      toast.success(editing ? 'Series updated' : 'Series created');
      queryClient.invalidateQueries({ queryKey: ['series'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      setModalOpen(false);
      setEditing(null);
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to save series'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest(`/api/series/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Series deleted');
      queryClient.invalidateQueries({ queryKey: ['series'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      setDeleteTarget(null);
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to delete series'),
  });

  const list = (seriesQuery.data?.series ?? []).filter((s) =>
    s.title.toLowerCase().includes(search.toLowerCase()) ||
    s.genre.toLowerCase().includes(search.toLowerCase()) ||
    s.language.toLowerCase().includes(search.toLowerCase())
  );

  const canCreate = ['Owner', 'Admin', 'Analyst', 'Writer'].includes(activeWorkspace?.role || '');
  const canAdmin = ['Owner', 'Admin'].includes(activeWorkspace?.role || '');

  const openCreate = () => {
    setEditing(null);
    setForm({
      title: '',
      description: '',
      genre: 'Romantic thriller',
      language: activeWorkspace?.primaryLanguage || 'Tamil',
      format: 'Vertical microdrama',
      plannedEpisodes: 12,
      releaseDate: new Date().toISOString().slice(0, 10),
      targetAudience: '18-34 Mobile-First',
      platform: 'Vertical OTT App',
      coverImage: COVER_PRESETS[0].value,
      status: 'Active',
    });
    setModalOpen(true);
  };

  const openEdit = (s: any) => {
    setEditing(s);
    setForm({
      title: s.title,
      description: s.description || '',
      genre: s.genre,
      language: s.language,
      format: s.format || 'Vertical microdrama',
      plannedEpisodes: s.plannedEpisodes || 12,
      releaseDate: s.releaseDate || '',
      targetAudience: s.targetAudience || '',
      platform: s.platform || '',
      coverImage: s.coverImage || COVER_PRESETS[0].value,
      status: s.status || 'Active',
    });
    setModalOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">My Series</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Manage microdrama productions, episodes, screenplays, and audience performance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            placeholder="Search series, genre, language..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-56"
          />
          {canCreate && (
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="w-4 h-4" />
              Import Analytics
            </Button>
          )}
          {canCreate && (
            <Button onClick={openCreate}>
              <Plus className="w-4 h-4" />
              New Series
            </Button>
          )}
        </div>
      </div>

      {seriesQuery.isLoading ? (
        <SkeletonRows rows={4} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<Film className="w-5 h-5" />}
          title="No series found"
          description="Create your first microdrama series to organize episodes, upload scripts, and analyze audience retention."
          action={canCreate ? <Button onClick={openCreate}>Create Series</Button> : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {list.map((s) => (
            <Card key={s.id} className="overflow-hidden flex flex-col">
              <div
                onClick={() => navigate(`/series/${s.id}`)}
                className="relative h-56 bg-[#0B1020] cursor-pointer overflow-hidden group"
              >
                {s.coverImage ? (
                  <img
                    src={s.coverImage}
                    alt={`${s.title} series poster`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center group-hover:scale-[1.02] transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#151E33] to-[#0B1020]">
                    <Film className="w-10 h-10 text-[#7C5CFC]/60" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B1020] via-[#0B1020]/35 to-transparent" />
                <div className="absolute bottom-3 left-4 right-4">
                  <div className="text-xs text-[#CBD5E1]">
                    {s.genre} · {s.language} · {s.format}
                  </div>
                  <h2 className="text-xl font-bold text-white mt-0.5">{s.title}</h2>
                </div>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                    <span>
                      {s.status}
                      {s.isDemoData ? ' · Simulated Demo' : ''}
                    </span>
                    <span className="font-mono tabular-nums">
                      {s.episodeCount} / {s.plannedEpisodes} episodes
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-2.5 line-clamp-2 leading-relaxed">
                    {s.description || 'No synopsis added yet.'}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/[0.06] text-xs">
                  <div>
                    <div className="text-[#64748B]">Views</div>
                    <div className="font-mono tabular-nums font-semibold text-[#F8FAFC] mt-0.5">
                      {formatCompactNumber(s.totalViews)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Completion</div>
                    <div className="font-mono tabular-nums font-semibold text-[#7C5CFC] mt-0.5">
                      {formatPercent(s.avgCompletionRate)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Continuation</div>
                    <div className="font-mono tabular-nums font-semibold text-[#35A7FF] mt-0.5">
                      {formatPercent(s.avgContinuationRate)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="flex-1"
                    onClick={() => navigate(`/series/${s.id}`)}
                  >
                    Open Series
                  </Button>
                  {canAdmin && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEdit(s)}
                        aria-label={`Edit ${s.title}`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteTarget(s)}
                        aria-label={`Delete ${s.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#F06464]" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Series Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Series — ${editing.title}` : 'Create Microdrama Series'}
        description="Define metadata for your vertical episodic series."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Series Title</label>
            <Input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g., The Last Promise"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1">Description</label>
            <Textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Premise, central conflict, and season arc..."
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">Genre</label>
              <Input
                required
                value={form.genre}
                onChange={(e) => setForm({ ...form, genre: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">Language</label>
              <Input
                required
                value={form.language}
                onChange={(e) => setForm({ ...form, language: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">
                Planned Episodes
              </label>
              <Input
                type="number"
                min={1}
                max={500}
                value={form.plannedEpisodes}
                onChange={(e) => setForm({ ...form, plannedEpisodes: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">Release Date</label>
              <Input
                type="date"
                value={form.releaseDate}
                onChange={(e) => setForm({ ...form, releaseDate: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">
                Target Audience
              </label>
              <Input
                value={form.targetAudience}
                onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">Platform</label>
              <Input
                value={form.platform}
                onChange={(e) => setForm({ ...form, platform: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">Cover Art</label>
              <Select
                value={form.coverImage}
                onChange={(e) => setForm({ ...form, coverImage: e.target.value })}
              >
                {COVER_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">Status</label>
              <Select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                <option value="Active">Active</option>
                <option value="In Production">In Production</option>
                <option value="Completed">Completed</option>
                <option value="Draft">Draft</option>
              </Select>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving...' : editing ? 'Save Changes' : 'Create Series'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Delete Series"
        message={`Deleting "${deleteTarget?.title}" will permanently remove all its episodes, scripts, imported analytics, and AI assessments. This cannot be undone.`}
        confirmLabel="Delete Series"
        loading={deleteMutation.isPending}
      />

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        seriesList={(seriesQuery.data?.series ?? []).map((s) => ({ id: s.id, title: s.title }))}
      />
    </div>
  );
}
