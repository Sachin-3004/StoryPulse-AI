import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Lock,
  MessageSquare,
  Plug,
  Save,
  Shield,
  Star,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest, downloadAuthenticatedCsv } from '../lib/api.ts';
import { formatDateShort } from '../lib/utils.ts';
import {
  Button,
  Card,
  ConfirmDialog,
  Input,
  Modal,
  Select,
  SkeletonRows,
} from '../components/ui/primitives.tsx';
import { CsvImportModal } from '../components/analytics/CsvImportModal.tsx';
import { PilotChecklistCard } from '../components/pilot/PilotChecklistCard.tsx';
import { toast } from 'sonner';

// ============================================================================
// TEAM PAGE (RBAC + AUDIT ACTIVITY)
// ============================================================================
export function TeamPage() {
  const { activeWorkspace } = useAuth();
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<any | null>(null);
  const [inviteForm, setInviteForm] = useState({ name: '', email: '', role: 'Analyst' });

  const teamQuery = useQuery({
    queryKey: ['team', activeWorkspace?.id],
    queryFn: () => apiRequest<{ members: any[]; recentActivity: any[] }>('/api/team'),
    enabled: !!activeWorkspace,
  });

  const inviteMutation = useMutation({
    mutationFn: () => apiRequest('/api/team/invite', { method: 'POST', body: inviteForm }),
    onSuccess: () => {
      toast.success('Team member added to workspace');
      queryClient.invalidateQueries({ queryKey: ['team'] });
      setInviteOpen(false);
      setInviteForm({ name: '', email: '', role: 'Analyst' });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to invite member'),
  });

  const roleMutation = useMutation({
    mutationFn: ({ memberId, role }: { memberId: number; role: string }) =>
      apiRequest(`/api/team/${memberId}`, { method: 'PUT', body: { role } }),
    onSuccess: () => {
      toast.success('Member role updated');
      queryClient.invalidateQueries({ queryKey: ['team'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to update role'),
  });

  const removeMutation = useMutation({
    mutationFn: (memberId: number) => apiRequest(`/api/team/${memberId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Member removed from workspace');
      queryClient.invalidateQueries({ queryKey: ['team'] });
      setRemoveTarget(null);
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to remove member'),
  });

  const canManageTeam = ['Owner', 'Admin'].includes(activeWorkspace?.role || '');
  const members = teamQuery.data?.members ?? [];
  const activity = teamQuery.data?.recentActivity ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Team & Access Control</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Role-based permissions enforced across all backend APIs. Your role:{' '}
            <strong className="text-[#F8FAFC]">{activeWorkspace?.role}</strong>
          </p>
        </div>
        {canManageTeam && (
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus className="w-4 h-4" />
            Invite Member
          </Button>
        )}
      </div>

      {/* Role Permissions Matrix */}
      <Card className="p-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          {[
            ['Owner', 'Full workspace, billing & settings control'],
            ['Admin', 'Manage series, team, imports & reports'],
            ['Analyst', 'Import CSV analytics, experiments & reports'],
            ['Writer', 'Upload scripts, run Story AI & view insights'],
            ['Viewer', 'Read-only access to dashboards & reports'],
          ].map(([role, desc]) => (
            <div key={role}>
              <div className="font-semibold text-[#F8FAFC]">{role}</div>
              <div className="text-[#94A3B8] mt-0.5 leading-snug">{desc}</div>
            </div>
          ))}
        </div>
      </Card>

      {teamQuery.isLoading ? (
        <SkeletonRows rows={4} />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <Card className="xl:col-span-8 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08]">
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Workspace Members ({members.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#10172A] text-[#94A3B8] border-b border-white/[0.06]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Member</th>
                    <th className="px-4 py-3 font-medium">Role</th>
                    <th className="px-4 py-3 font-medium">Joined</th>
                    {canManageTeam && <th className="px-5 py-3 font-medium text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {members.map((m) => (
                    <tr key={m.memberId}>
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-[#F8FAFC]">{m.name}</div>
                        <div className="text-[#64748B] mt-0.5">{m.email}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        {canManageTeam && m.role !== 'Owner' ? (
                          <Select
                            className="w-32 h-8 text-xs"
                            value={m.role}
                            onChange={(e) =>
                              roleMutation.mutate({ memberId: m.memberId, role: e.target.value })
                            }
                          >
                            {['Admin', 'Analyst', 'Writer', 'Viewer'].map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <span className="font-medium text-[#7C5CFC]">{m.role}</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-[#94A3B8] font-mono">
                        {formatDateShort(m.createdAt)}
                      </td>
                      {canManageTeam && (
                        <td className="px-5 py-3.5 text-right">
                          {m.role !== 'Owner' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setRemoveTarget(m)}
                              aria-label={`Remove ${m.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-[#F06464]" />
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="xl:col-span-4 p-5">
            <h2 className="text-base font-semibold text-[#F8FAFC] mb-3">Member Activity Log</h2>
            <div className="divide-y divide-white/[0.06] max-h-96 overflow-y-auto">
              {activity.length === 0 ? (
                <p className="text-xs text-[#64748B] py-4">No recent activity logged yet.</p>
              ) : (
                activity.map((a) => (
                  <div key={a.id} className="py-2.5 text-xs">
                    <div className="text-[#F8FAFC] font-medium">{a.action}</div>
                    <div className="text-[#94A3B8] mt-0.5">
                      {a.actorName || a.actorEmail || 'System'} · {a.resourceType}
                    </div>
                    <div className="text-[11px] text-[#64748B] font-mono mt-0.5">
                      {formatDateShort(a.createdAt)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Workspace Member"
        description="Assign an RBAC role enforced on all studio API routes."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            inviteMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Full Name</label>
            <Input
              required
              value={inviteForm.name}
              onChange={(e) => setInviteForm({ ...inviteForm, name: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Work Email</label>
            <Input
              type="email"
              required
              value={inviteForm.email}
              onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Workspace Role</label>
            <Select
              value={inviteForm.role}
              onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value })}
            >
              <option value="Admin">Admin</option>
              <option value="Analyst">Analyst</option>
              <option value="Writer">Writer</option>
              <option value="Viewer">Viewer</option>
            </Select>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={inviteMutation.isPending}>
              {inviteMutation.isPending ? 'Inviting...' : 'Send Invite'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => removeTarget && removeMutation.mutate(removeTarget.memberId)}
        title="Remove Team Member"
        message={`Remove ${removeTarget?.name} (${removeTarget?.email}) from this workspace? Their access to studio series and scripts will be revoked immediately.`}
        confirmLabel="Remove Member"
        loading={removeMutation.isPending}
      />
    </div>
  );
}

// ============================================================================
// INTEGRATIONS PAGE
// ============================================================================
export function IntegrationsPage() {
  const { activeWorkspace } = useAuth();
  const [importOpen, setImportOpen] = useState(false);

  const seriesQuery = useQuery({
    queryKey: ['series', activeWorkspace?.id],
    queryFn: () => apiRequest<{ series: any[] }>('/api/series'),
    enabled: !!activeWorkspace,
  });

  const canImport = ['Owner', 'Admin', 'Analyst'].includes(activeWorkspace?.role || '');

  const handleSheetsExport = async () => {
    try {
      await downloadAuthenticatedCsv(
        '/api/analytics/export-csv',
        'storypulse_google_sheets_export.csv'
      );
      toast.success('Google Sheets-ready CSV downloaded');
    } catch (err: any) {
      toast.error(err?.message || 'Export failed');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Integrations & Data Pipelines</h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Connect analytics datasets via CSV import and export. Upcoming direct platform connectors
          are transparently marked below.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {/* Live: Custom CSV Import */}
        <Card className="p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <FileSpreadsheet className="w-5 h-5 text-[#21C58E]" />
              <span className="inline-flex items-center gap-1 text-[#21C58E] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Available Now
              </span>
            </div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">Custom CSV Analytics Import</h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Upload episode performance CSV files from any vertical OTT platform with automatic
              header mapping and row-level validation.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            {canImport && (
              <Button size="sm" onClick={() => setImportOpen(true)}>
                <Upload className="w-3.5 h-3.5" />
                Import CSV
              </Button>
            )}
            <a href="/api/analytics/sample-csv" download="storypulse_sample_analytics.csv">
              <Button variant="outline" size="sm" type="button">
                <Download className="w-3.5 h-3.5" />
                Sample CSV
              </Button>
            </a>
          </div>
        </Card>

        {/* Live: Google Sheets-Ready CSV Export */}
        <Card className="p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <Download className="w-5 h-5 text-[#35A7FF]" />
              <span className="inline-flex items-center gap-1 text-[#21C58E] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Available Now
              </span>
            </div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              Google Sheets-Ready CSV Export
            </h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Export normalized episode views, retention checkpoints, continuation rates, and
              paywall conversions formatted cleanly for Google Sheets or BI tools.
            </p>
          </div>
          <div className="pt-2">
            <Button variant="secondary" size="sm" onClick={handleSheetsExport}>
              <Download className="w-3.5 h-3.5" />
              Export Sheets CSV
            </Button>
          </div>
        </Card>

        {/* Coming Soon Connectors */}
        {[
          {
            title: 'YouTube Analytics Direct Sync',
            desc: 'Automated daily sync for YouTube Shorts episodic retention curves and watch duration.',
          },
          {
            title: 'Google Sheets Live Connector',
            desc: 'Two-way scheduled sync with studio production trackers and live finance sheets.',
          },
          {
            title: 'Streaming OTT Platform Webhooks',
            desc: 'Direct ingestion pipelines for ReelShort, DramaBox, and custom vertical streaming SDKs.',
          },
        ].map((item) => (
          <Card key={item.title} className="p-5 flex flex-col justify-between space-y-4 opacity-80">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <Plug className="w-5 h-5 text-[#64748B]" />
                <span className="inline-flex items-center gap-1 text-[#F5B942] font-medium">
                  <Clock className="w-3.5 h-3.5" />
                  Coming soon
                </span>
              </div>
              <h2 className="text-base font-semibold text-[#F8FAFC]">{item.title}</h2>
              <p className="text-xs text-[#94A3B8] leading-relaxed">{item.desc}</p>
            </div>
            <div className="text-xs text-[#64748B] pt-2">
              Use CSV Import / Export in the meantime.
            </div>
          </Card>
        ))}
      </div>

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        seriesList={(seriesQuery.data?.series ?? []).map((s) => ({ id: s.id, title: s.title }))}
      />
    </div>
  );
}

// ============================================================================
// SETTINGS PAGE
// ============================================================================
export function SettingsPage() {
  const { activeWorkspace, refreshAccount } = useAuth();
  const queryClient = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ['settings', activeWorkspace?.id],
    queryFn: () => apiRequest<any>('/api/settings'),
    enabled: !!activeWorkspace,
  });

  const [form, setForm] = useState({
    name: '',
    studioType: '',
    country: '',
    primaryLanguage: '',
    retentionStrongThreshold: 65,
    retentionWeakThreshold: 45,
  });

  useEffect(() => {
    const ws = settingsQuery.data?.workspace;
    if (ws) {
      setForm({
        name: ws.name || '',
        studioType: ws.studioType || '',
        country: ws.country || '',
        primaryLanguage: ws.primaryLanguage || '',
        retentionStrongThreshold: ws.retentionStrongThreshold ?? 65,
        retentionWeakThreshold: ws.retentionWeakThreshold ?? 45,
      });
    }
  }, [settingsQuery.data]);

  const updateMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/workspaces/current', {
        method: 'PUT',
        body: {
          ...form,
          retentionStrongThreshold: Number(form.retentionStrongThreshold),
          retentionWeakThreshold: Number(form.retentionWeakThreshold),
        },
      }),
    onSuccess: async () => {
      toast.success('Workspace settings saved');
      await refreshAccount();
      queryClient.invalidateQueries();
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to update settings'),
  });

  const [purgeModalScope, setPurgeModalScope] = useState<'uploaded_data' | 'all_workspace_data' | null>(null);
  const [purgeConfirmText, setPurgeConfirmText] = useState('');

  const pilotStatusQuery = useQuery({
    queryKey: ['pilot-status', activeWorkspace?.id],
    queryFn: () => apiRequest<{ readiness: any; feedbackSummary: any }>('/api/pilot/status'),
    enabled: !!activeWorkspace,
  });

  const feedbackQuery = useQuery({
    queryKey: ['pilot-feedback', activeWorkspace?.id],
    queryFn: () => apiRequest<{ feedback: any[]; summary: any }>('/api/pilot/feedback'),
    enabled: !!activeWorkspace,
  });

  const updateFeedbackStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      apiRequest(`/api/pilot/feedback/${id}`, { method: 'PUT', body: { status } }),
    onSuccess: () => {
      toast.success('Feedback status updated');
      queryClient.invalidateQueries({ queryKey: ['pilot-feedback'] });
      queryClient.invalidateQueries({ queryKey: ['pilot-status'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to update feedback status'),
  });

  const purgeDataMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ purged: boolean; deletedSummary: Record<string, number> }>(
        '/api/workspaces/current/purge-data',
        {
          method: 'POST',
          body: {
            scope: purgeModalScope,
            confirmationText: purgeConfirmText.trim(),
          },
        }
      ),
    onSuccess: (res) => {
      const totalRemoved = Object.values(res.deletedSummary || {}).reduce((a, b) => a + b, 0);
      toast.success(`Workspace data deleted (${totalRemoved} top-level records removed)`);
      setPurgeModalScope(null);
      setPurgeConfirmText('');
      queryClient.invalidateQueries();
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to delete workspace data'),
  });

  const canAdmin = ['Owner', 'Admin'].includes(activeWorkspace?.role || '');
  const sub = settingsQuery.data?.subscription;
  const recentImports: any[] = settingsQuery.data?.recentImports ?? [];
  const privacyPolicy = pilotStatusQuery.data?.readiness?.privacyAndRetention;
  const feedbackItems: any[] = feedbackQuery.data?.feedback ?? [];
  const feedbackStats = feedbackQuery.data?.summary;

  if (settingsQuery.isLoading) return <SkeletonRows rows={5} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">Workspace Settings</h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Configure studio metadata, custom retention classification thresholds, and review
          subscription & data import records.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <Card className="xl:col-span-7 p-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate();
            }}
            className="space-y-5"
          >
            <div>
              <h2 className="text-base font-semibold text-[#F8FAFC]">Studio Profile</h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                Isolated PostgreSQL workspace configuration.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Studio Name</label>
                <Input
                  disabled={!canAdmin}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Studio Type</label>
                <Input
                  disabled={!canAdmin}
                  value={form.studioType}
                  onChange={(e) => setForm({ ...form, studioType: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Country</label>
                <Input
                  disabled={!canAdmin}
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Primary Language</label>
                <Input
                  disabled={!canAdmin}
                  value={form.primaryLanguage}
                  onChange={(e) => setForm({ ...form, primaryLanguage: e.target.value })}
                />
              </div>
            </div>

            <div className="pt-4 border-t border-white/[0.08] space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[#F8FAFC]">
                  Retention Performance Classification Thresholds
                </h3>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  Customize what your studio considers Strong vs. Weak episode completion. These are
                  internal studio targets, never universal industry benchmarks.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#21C58E] mb-1">
                    Strong Retention Threshold (% ≥)
                  </label>
                  <Input
                    type="number"
                    min={20}
                    max={99}
                    disabled={!canAdmin}
                    value={form.retentionStrongThreshold}
                    onChange={(e) =>
                      setForm({ ...form, retentionStrongThreshold: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#F06464] mb-1">
                    Weak Retention Threshold (% &lt;)
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={90}
                    disabled={!canAdmin}
                    value={form.retentionWeakThreshold}
                    onChange={(e) =>
                      setForm({ ...form, retentionWeakThreshold: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
            </div>

            {canAdmin && (
              <div className="flex justify-end pt-2">
                <Button type="submit" disabled={updateMutation.isPending}>
                  <Save className="w-4 h-4" />
                  {updateMutation.isPending ? 'Saving...' : 'Save Settings'}
                </Button>
              </div>
            )}
          </form>
        </Card>

        <div className="xl:col-span-5 space-y-6">
          {sub && (
            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[#F8FAFC]">Subscription</h2>
                <span className="text-xs font-medium text-[#21C58E]">{sub.status}</span>
              </div>
              <div className="text-xs text-[#94A3B8] space-y-1.5 font-mono tabular-nums">
                <div>
                  Plan: <strong className="font-sans text-[#F8FAFC]">{sub.planName}</strong> (
                  {sub.billingCycle})
                </div>
                <div>Seat allowance: {sub.seatLimit} studio seats</div>
                <div>
                  Monthly Story AI analyses: {sub.aiAnalysesUsed} / {sub.aiAnalysesMonthlyLimit}
                </div>
                <div>Next renewal: {sub.renewalDate}</div>
              </div>
            </Card>
          )}

          <Card className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
              <Shield className="w-4 h-4 text-[#7C5CFC]" />
              Recent Analytics Imports
            </div>
            {recentImports.length === 0 ? (
              <p className="text-xs text-[#64748B]">No CSV analytics imports recorded yet.</p>
            ) : (
              <div className="divide-y divide-white/[0.06] text-xs">
                {recentImports.map((imp) => (
                  <div key={imp.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-[#F8FAFC] truncate">{imp.fileName}</div>
                      <div className="text-[#64748B] mt-0.5">
                        {imp.validRows} valid · {imp.errorRows} errors
                        {imp.isDemoData ? ' · Demo Seed' : ''}
                      </div>
                    </div>
                    <span className="text-[#94A3B8] font-mono shrink-0">
                      {formatDateShort(imp.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Pilot Workspace Status & Real Activity Tracker */}
      <PilotChecklistCard defaultExpanded showActivityGrid />

      {/* Pilot Feedback Log */}
      <Card className="p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#35A7FF]" />
              Studio Pilot Feedback Log
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Contextual feedback submitted by writers, analysts, and executives using the top-bar
              Pilot Feedback button.
            </p>
          </div>
          {feedbackStats && (
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
              <span className="text-[#CBD5E1]">{feedbackStats.totalCount} total</span>
              <span className="text-[#F5B942]">
                Avg Rating: {feedbackStats.averageRating !== null ? `${feedbackStats.averageRating}/5` : 'N/A'}
              </span>
              {feedbackStats.weeklyAdoptionYesPercent !== null && (
                <span className="text-[#21C58E]">
                  Weekly Fit: {feedbackStats.weeklyAdoptionYesPercent}%
                </span>
              )}
            </div>
          )}
        </div>

        {feedbackItems.length === 0 ? (
          <p className="text-xs text-[#64748B] py-4">
            No pilot feedback submitted yet. Use the &ldquo;Pilot Feedback&rdquo; button in the top
            navigation bar on any page to log observations or accuracy notes.
          </p>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {feedbackItems.map((fb) => (
              <div
                key={fb.id}
                className="py-3.5 first:pt-0 last:pb-0 flex flex-col md:flex-row md:items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-[#7C5CFC]/15 text-[#A78BFA] border border-[#7C5CFC]/30 font-medium">
                      {fb.category}
                    </span>
                    <span className="inline-flex items-center gap-0.5 font-mono text-[#F5B942]">
                      <Star className="w-3 h-3 fill-[#F5B942]" />
                      {fb.rating}/5
                    </span>
                    <span className="font-mono text-[#35A7FF]">
                      {fb.pageTitle} ({fb.pagePath})
                    </span>
                    {fb.contextLabel && (
                      <span className="text-[#94A3B8]">· {fb.contextLabel}</span>
                    )}
                    {typeof fb.wouldUseWeekly === 'boolean' && (
                      <span
                        className={
                          fb.wouldUseWeekly ? 'text-[#21C58E]' : 'text-[#F06464]'
                        }
                      >
                        · Weekly fit: {fb.wouldUseWeekly ? 'Yes' : 'No'}
                      </span>
                    )}
                  </div>
                  <p className="text-[#CBD5E1] leading-relaxed">{fb.comment}</p>
                  <div className="text-[11px] text-[#64748B]">
                    {fb.authorName} ({fb.authorEmail}) · {formatDateShort(fb.createdAt)}
                  </div>
                </div>

                <div className="shrink-0">
                  {canAdmin ? (
                    <Select
                      className="w-28 h-8 text-xs"
                      value={fb.status}
                      onChange={(e) =>
                        updateFeedbackStatusMutation.mutate({ id: fb.id, status: e.target.value })
                      }
                    >
                      {['Open', 'Reviewed', 'Resolved'].map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <span className="font-mono text-[11px] text-[#94A3B8]">{fb.status}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Data Privacy, Retention Summary & Workspace Data Deletion */}
      <Card className="p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-[#F8FAFC] flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#21C58E]" />
            Data Privacy, Retention & Deletion Controls
          </h2>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Transparent summary of how StoryPulse AI stores, isolates, processes, and deletes studio
            data.
          </p>
        </div>

        {privacyPolicy && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
            {[
              ['Workspace Data Isolation', privacyPolicy.workspaceIsolation],
              ['Server-Side AI Processing', privacyPolicy.aiDataHandling],
              ['Data Retention Policy', privacyPolicy.retentionPolicy],
              ['Demo vs. Studio Separation', privacyPolicy.demoSeparation],
            ].map(([heading, body]) => (
              <div
                key={heading}
                className="p-3.5 rounded-lg bg-[#0B1020] border border-white/[0.06] space-y-1"
              >
                <div className="font-semibold text-[#F8FAFC]">{heading}</div>
                <p className="text-[#94A3B8] leading-relaxed">{body}</p>
              </div>
            ))}
          </div>
        )}

        {canAdmin && (
          <div className="pt-4 border-t border-[#F06464]/20 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#F06464] flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                Permanent Workspace Data Deletion (Owner / Admin Only)
              </div>
              <p className="text-xs text-[#94A3B8] max-w-2xl leading-relaxed">
                Immediately remove uploaded CSV analytics, custom series, screenplays, Story AI
                assessments, correlation hypotheses, experiments, and pilot feedback from PostgreSQL
                for this workspace.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setPurgeConfirmText('');
                  setPurgeModalScope('uploaded_data');
                }}
              >
                <Trash2 className="w-3.5 h-3.5 text-[#F06464]" />
                Delete Uploaded Studio Data
              </Button>
              {!activeWorkspace?.isDemo && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setPurgeConfirmText('');
                    setPurgeModalScope('all_workspace_data');
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear All Workspace Data
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Typed Confirmation Modal for Data Deletion */}
      <Modal
        open={!!purgeModalScope}
        onClose={() => setPurgeModalScope(null)}
        title={
          purgeModalScope === 'all_workspace_data'
            ? 'Clear All Workspace Data'
            : 'Delete Uploaded Studio Data'
        }
        description="This action permanently deletes matching records from Cloud SQL PostgreSQL and cannot be undone."
      >
        <div className="space-y-4 text-xs">
          <div className="p-3 rounded-lg bg-[#F06464]/10 border border-[#F06464]/30 text-[#FCA5A5] leading-relaxed">
            {purgeModalScope === 'all_workspace_data'
              ? `All series, episodes, analytics CSVs, scripts, Story AI analyses, correlations, experiments, reports, and pilot feedback in "${activeWorkspace?.name}" will be permanently removed.`
              : `All non-demo uploaded CSV imports, custom series, uploaded scripts, Story AI analyses, custom experiments, and pilot feedback in "${activeWorkspace?.name}" will be permanently removed.`}
          </div>

          <div>
            <label className="block text-[#94A3B8] mb-1.5">
              Type <strong className="font-mono text-[#F8FAFC]">DELETE</strong> below to confirm:
            </label>
            <Input
              placeholder="DELETE"
              value={purgeConfirmText}
              onChange={(e) => setPurgeConfirmText(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setPurgeModalScope(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={purgeConfirmText.trim() !== 'DELETE' || purgeDataMutation.isPending}
              onClick={() => purgeDataMutation.mutate()}
            >
              {purgeDataMutation.isPending ? 'Deleting...' : 'Permanently Delete Data'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
