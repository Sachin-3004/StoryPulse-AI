import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  ChevronDown,
  FileBarChart2,
  Film,
  FlaskConical,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquarePlus,
  Plug,
  Plus,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiRequest } from '../../lib/api.ts';
import { cn, formatDateShort } from '../../lib/utils.ts';
import { Button, Input, Modal, Select } from '../ui/primitives.tsx';
import { PilotFeedbackModal } from '../pilot/PilotFeedbackModal.tsx';
import { toast } from 'sonner';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/series', label: 'My Series', icon: Film },
  { to: '/analytics', label: 'Episode Analytics', icon: BarChart3 },
  { to: '/intelligence', label: 'Retention Intelligence', icon: Activity },
  { to: '/story-ai', label: 'Story AI', icon: Sparkles },
  { to: '/experiments', label: 'Experiment Lab', icon: FlaskConical },
  { to: '/reports', label: 'Reports', icon: FileBarChart2 },
  { to: '/team', label: 'Team', icon: Users },
  { to: '/integrations', label: 'Integrations', icon: Plug },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Overview',
  '/series': 'My Series',
  '/analytics': 'Episode Analytics',
  '/intelligence': 'Retention Intelligence',
  '/story-ai': 'Story AI',
  '/experiments': 'Experiment Lab',
  '/reports': 'Reports',
  '/team': 'Team',
  '/integrations': 'Integrations',
  '/settings': 'Settings',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, workspaces, activeWorkspace, switchWorkspace, refreshAccount, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [wsDropdownOpen, setWsDropdownOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [newWsOpen, setNewWsOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsType, setNewWsType] = useState('Microdrama Production Studio');
  const [newWsLang, setNewWsLang] = useState('Tamil');

  const notifQuery = useQuery({
    queryKey: ['notifications', activeWorkspace?.id],
    queryFn: () => apiRequest<{ notifications: any[] }>('/api/notifications'),
    enabled: !!activeWorkspace,
  });

  const settingsQuery = useQuery({
    queryKey: ['settings-mini', activeWorkspace?.id],
    queryFn: () => apiRequest<{ subscription: any }>('/api/settings'),
    enabled: !!activeWorkspace,
  });

  const markReadMutation = useMutation({
    mutationFn: () => apiRequest('/api/notifications/mark-read', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const createWorkspaceMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ workspace: { id: number } }>('/api/workspaces', {
        method: 'POST',
        body: {
          name: newWsName,
          studioType: newWsType,
          primaryLanguage: newWsLang,
        },
      }),
    onSuccess: async (data) => {
      toast.success('Studio workspace created');
      setNewWsOpen(false);
      setNewWsName('');
      await refreshAccount();
      switchWorkspace(data.workspace.id);
      queryClient.invalidateQueries();
    },
    onError: (err: any) => toast.error(err.message || 'Unable to create workspace'),
  });

  const attachDemoMutation = useMutation({
    mutationFn: () => apiRequest<{ workspaceId: number }>('/api/workspaces/attach-demo', { method: 'POST' }),
    onSuccess: async (data) => {
      await refreshAccount();
      switchWorkspace(data.workspaceId);
      queryClient.invalidateQueries();
      setWsDropdownOpen(false);
      toast.success('Switched to NorthStar Entertainment Demo Workspace');
    },
    onError: (err: any) => toast.error(err.message || 'Unable to attach demo workspace'),
  });

  const notificationsList = notifQuery.data?.notifications ?? [];
  const unreadCount = notificationsList.filter((n) => !n.isRead).length;
  const sub = settingsQuery.data?.subscription;

  const currentTitle =
    ROUTE_TITLES[location.pathname] ||
    (location.pathname.startsWith('/series/')
      ? 'Series Detail'
      : location.pathname.startsWith('/episodes/')
        ? 'Episode Intelligence'
        : 'Workspace');

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#10172A] border-r border-white/[0.08]">
      {/* Brand mark */}
      <div className="px-5 h-16 flex items-center justify-between border-b border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#7C5CFC] to-[#35A7FF] flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4 text-white" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-[#F8FAFC] whitespace-nowrap">
            StoryPulse AI
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-[#94A3B8] hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Workspace Switcher */}
      <div className="px-3.5 py-3 border-b border-white/[0.06] relative">
        <button
          type="button"
          onClick={() => setWsDropdownOpen((v) => !v)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[#151E33] hover:bg-[#1A2540] border border-white/[0.08] transition-colors text-left"
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#F8FAFC] truncate">
              {activeWorkspace?.name || 'Select Studio'}
            </div>
            <div className="text-[11px] text-[#94A3B8] truncate mt-0.5">
              {activeWorkspace?.role || 'Member'}
              {activeWorkspace?.isDemo ? ' · Simulated Demo' : ' · Production Studio'}
            </div>
          </div>
          <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0" />
        </button>

        {wsDropdownOpen && (
          <div className="absolute left-3.5 right-3.5 top-full mt-1.5 z-40 rounded-lg bg-[#151E33] border border-white/[0.12] shadow-xl py-1.5">
            <div className="px-3 py-1.5 text-[11px] font-medium text-[#64748B]">
              Studio Workspaces
            </div>
            {workspaces.map((ws) => (
              <button
                key={ws.id}
                type="button"
                onClick={() => {
                  switchWorkspace(ws.id);
                  setWsDropdownOpen(false);
                  queryClient.invalidateQueries();
                }}
                className={cn(
                  'w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-white/[0.06] transition-colors',
                  ws.id === activeWorkspace?.id ? 'text-[#7C5CFC] font-semibold' : 'text-[#F8FAFC]'
                )}
              >
                <span className="truncate">{ws.name}</span>
                <span className="text-[11px] text-[#94A3B8] shrink-0 ml-2">{ws.role}</span>
              </button>
            ))}
            <div className="border-t border-white/[0.08] my-1" />
            {!workspaces.some((w) => w.isDemo) && (
              <button
                type="button"
                onClick={() => attachDemoMutation.mutate()}
                className="w-full px-3 py-2 text-left text-xs text-[#35A7FF] hover:bg-white/[0.06] flex items-center gap-2"
              >
                <Building2 className="w-3.5 h-3.5" />
                Open NorthStar Demo Studio
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setWsDropdownOpen(false);
                setNewWsOpen(true);
              }}
              className="w-full px-3 py-2 text-left text-xs text-[#F8FAFC] hover:bg-white/[0.06] flex items-center gap-2"
            >
              <Plus className="w-3.5 h-3.5" />
              New Studio Workspace
            </button>
          </div>
        )}
      </div>

      {/* Main 10-item Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap',
                  isActive
                    ? 'bg-[#7C5CFC]/15 text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    className={cn(
                      'w-4 h-4 shrink-0',
                      isActive ? 'text-[#7C5CFC]' : 'text-[#64748B]'
                    )}
                  />
                  <span>{item.label}</span>
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Subscription & User Profile Footer */}
      <div className="p-3.5 border-t border-white/[0.08] space-y-3 shrink-0">
        {sub && (
          <div className="px-3 py-2.5 rounded-lg bg-[#0B1020] border border-white/[0.06]">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#F8FAFC]">{sub.planName}</span>
              <span className="text-[#21C58E] font-medium">{sub.status}</span>
            </div>
            <div className="text-[11px] text-[#94A3B8] mt-1 font-mono tabular-nums">
              AI analyses: {sub.aiAnalysesUsed} / {sub.aiAnalysesMonthlyLimit}
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/[0.08] mt-2 overflow-hidden">
              <div
                className="h-full bg-[#7C5CFC]"
                style={{
                  width: `${Math.min(100, Math.round((sub.aiAnalysesUsed / Math.max(1, sub.aiAnalysesMonthlyLimit)) * 100))}%`,
                }}
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2.5 min-w-0">
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-white/[0.12] shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-[#7C5CFC]/20 text-[#7C5CFC] font-semibold text-xs flex items-center justify-center shrink-0">
                {(user?.name || 'U').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#F8FAFC] truncate">{user?.name}</div>
              <div className="text-[11px] text-[#94A3B8] truncate">{user?.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => logout()}
            title="Sign out"
            aria-label="Sign out"
            className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F06464] hover:bg-white/[0.05] transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B1020] text-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[85vw] h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-white/[0.08] bg-[#0B1020]/95 backdrop-blur-xs sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/[0.06]"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#64748B] hidden sm:inline truncate">
                {activeWorkspace?.name}
              </span>
              <span className="text-[#64748B] hidden sm:inline">/</span>
              <span className="font-display font-semibold text-[#F8FAFC] truncate">
                {currentTitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeWorkspace?.isDemo && (
              <span className="hidden md:inline text-xs text-[#F5B942] mr-2 whitespace-nowrap">
                Demo Studio · Simulated Dataset
              </span>
            )}

            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              aria-label="Submit Pilot Feedback"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#CBD5E1] bg-[#151E33] hover:bg-[#1A2540] border border-white/[0.08] transition-colors"
            >
              <MessageSquarePlus className="w-3.5 h-3.5 text-[#7C5CFC]" />
              <span className="hidden sm:inline">Pilot Feedback</span>
            </button>

            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label="Help Centre"
              className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors"
            >
              <HelpCircle className="w-4 h-4" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors relative"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#7C5CFC] text-white text-[10px] font-mono flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 rounded-xl bg-[#151E33] border border-white/[0.12] shadow-2xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#F8FAFC]">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => markReadMutation.mutate()}
                        className="text-xs text-[#35A7FF] hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-white/[0.06]">
                    {notificationsList.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[#94A3B8]">
                        No notifications yet.
                      </div>
                    ) : (
                      notificationsList.map((n) => (
                        <div
                          key={n.id}
                          className={cn(
                            'px-4 py-3 text-xs',
                            !n.isRead && 'bg-[#7C5CFC]/[0.06]'
                          )}
                        >
                          <div className="font-medium text-[#F8FAFC]">{n.title}</div>
                          <p className="text-[#94A3B8] mt-1 leading-relaxed">{n.message}</p>
                          <div className="text-[11px] text-[#64748B] mt-1.5">
                            {formatDateShort(n.createdAt)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Help Centre Modal */}
      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="StoryPulse AI Help Centre"
        description="Quick reference for interpreting retention metrics, Story AI assessments, and experiments."
      >
        <div className="space-y-4 text-sm text-[#94A3B8] leading-relaxed">
          <div className="pb-3 border-b border-white/[0.06]">
            <h3 className="text-[#F8FAFC] font-semibold flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#7C5CFC]" />
              Measured Facts vs. AI Interpretations
            </h3>
            <p className="mt-1">
              Retention curves, completion rates, consecutive drop-off deltas, and paywall
              conversions are calculated strictly from imported or demo analytics rows. Story AI
              scores are editorial assessments of your uploaded script text, never audience
              measurements.
            </p>
          </div>
          <div className="pb-3 border-b border-white/[0.06]">
            <h3 className="text-[#F8FAFC] font-semibold">Correlations Are Hypotheses to Test</h3>
            <p className="mt-1">
              When a script pattern (such as delayed conflict) coincides with a measured drop-off
              window, StoryPulse AI frames it as a testable hypothesis rather than claiming
              causation. Log your creative recut in Experiment Lab to track before-and-after results.
            </p>
          </div>
          <div>
            <h3 className="text-[#F8FAFC] font-semibold">Workspace Roles</h3>
            <p className="mt-1">
              Owner has full access; Admin manages series, team, and settings; Analyst imports CSV
              analytics and builds reports; Writer uploads scripts and runs Story AI; Viewer has
              read-only access.
            </p>
          </div>
        </div>
      </Modal>

      {/* New Workspace Modal */}
      <Modal
        open={newWsOpen}
        onClose={() => setNewWsOpen(false)}
        title="Create Studio Workspace"
        description="Each workspace maintains isolated series, scripts, analytics, and team permissions."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createWorkspaceMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Studio Name</label>
            <Input
              required
              placeholder="e.g., Horizon Vertical Studios"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Studio Type</label>
              <Select value={newWsType} onChange={(e) => setNewWsType(e.target.value)}>
                <option>Microdrama Production Studio</option>
                <option>Vertical-Video Entertainment Company</option>
                <option>Independent Episodic Producer</option>
                <option>OTT Originals Team</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Primary Content Language
              </label>
              <Input value={newWsLang} onChange={(e) => setNewWsLang(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setNewWsOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createWorkspaceMutation.isPending}>
              {createWorkspaceMutation.isPending ? 'Creating...' : 'Create Workspace'}
            </Button>
          </div>
        </form>
      </Modal>

      <PilotFeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        pageTitle={currentTitle}
      />
    </div>
  );
}
