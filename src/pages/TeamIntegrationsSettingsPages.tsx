import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Plug,
  Save,
  Shield,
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

  const canAdmin = ['Owner', 'Admin'].includes(activeWorkspace?.role || '');
  const sub = settingsQuery.data?.subscription;
  const recentImports: any[] = settingsQuery.data?.recentImports ?? [];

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
    </div>
  );
}
