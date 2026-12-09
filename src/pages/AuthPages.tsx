import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, ArrowRight, Building2, CheckCircle2, Film, KeyRound, Lock, Mail, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { Button, Card, Input, Select } from '../components/ui/primitives.tsx';
import { toast } from 'sonner';

function AuthSplitLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { enterDemoStudio } = useAuth();
  const navigate = useNavigate();
  const [demoLoading, setDemoLoading] = useState(false);

  const handleDemo = async () => {
    setDemoLoading(true);
    try {
      await enterDemoStudio();
      toast.success('Opened NorthStar Entertainment Demo Studio');
      navigate('/');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to launch demo workspace');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1020] text-[#F8FAFC] grid grid-cols-1 lg:grid-cols-12">
      {/* Left Brand Showcase */}
      <div className="hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between p-12 border-r border-white/[0.08] bg-[radial-gradient(ellipse_at_top_left,_rgba(124,92,252,0.16),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(53,167,255,0.12),_transparent_55%)]">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#7C5CFC] to-[#35A7FF] flex items-center justify-center">
            <Activity className="w-5 h-5 text-white" />
          </div>
          <span className="font-display font-bold text-lg tracking-tight">StoryPulse AI</span>
        </div>

        <div className="max-w-xl space-y-8">
          <div>
            <p className="text-sm font-medium text-[#35A7FF] mb-3">
              Audience Retention & Storytelling Intelligence
            </p>
            <h1 className="text-4xl xl:text-5xl font-bold leading-[1.12] text-[#F8FAFC]">
              Understand the Story. Measure the Impact.
            </h1>
            <p className="text-base text-[#94A3B8] mt-4 leading-relaxed">
              Built for microdrama studios and vertical-video production teams. Pinpoint exact
              viewer drop-off timestamps, analyze screenplay hooks and cliffhangers, and validate
              creative recuts with structured experiments.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-2">
            <div className="aspect-[3/4] rounded-xl overflow-hidden relative border border-white/[0.1] bg-[#151E33]">
              <img
                src="/src/assets/images/cover_last_promise_1796765976958.jpg"
                alt="The Last Promise vertical microdrama cover"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-3">
                <div className="text-xs font-semibold text-white">The Last Promise</div>
                <div className="text-[11px] text-[#CBD5E1] font-mono tabular-nums">12 eps · 76.4% Ep 01</div>
              </div>
            </div>
            <div className="aspect-[3/4] rounded-xl overflow-hidden relative border border-white/[0.1] bg-[#151E33]">
              <img
                src="/src/assets/images/cover_neon_verdict_1796765978271.jpg"
                alt="Midnight Verdict vertical microdrama cover"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-3">
                <div className="text-xs font-semibold text-white">Midnight Verdict</div>
                <div className="text-[11px] text-[#CBD5E1] font-mono tabular-nums">Legal · 81.0% Cont.</div>
              </div>
            </div>
            <div className="aspect-[3/4] rounded-xl overflow-hidden relative border border-white/[0.1] bg-[#151E33]">
              <img
                src="/src/assets/images/cover_monsoon_heir_1796765978747.jpg"
                alt="The Monsoon Heir vertical microdrama cover"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-3">
                <div className="text-xs font-semibold text-white">The Monsoon Heir</div>
                <div className="text-[11px] text-[#CBD5E1] font-mono tabular-nums">Drama · 69.8% Ep 01</div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.08] flex items-center justify-between gap-4">
            <div className="text-xs text-[#94A3B8]">
              Explore immediately without uploading real studio files using simulated NorthStar
              Entertainment data.
            </div>
            <Button variant="secondary" onClick={handleDemo} disabled={demoLoading}>
              <Film className="w-4 h-4" />
              {demoLoading ? 'Loading Demo...' : 'Explore Demo Studio'}
            </Button>
          </div>
        </div>

        <div className="text-xs text-[#64748B]">
          StoryPulse AI · Studio Analytics & Editorial Intelligence
        </div>
      </div>

      {/* Right Auth Form Column */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-6 py-10 sm:px-12">
        <div className="w-full max-w-md mx-auto">
          <div className="flex items-center gap-2.5 lg:hidden mb-8">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#7C5CFC] to-[#35A7FF] flex items-center justify-center">
              <Activity className="w-4 h-4 text-white" />
            </div>
            <span className="font-display font-bold text-base">StoryPulse AI</span>
          </div>

          <h2 className="text-2xl font-bold text-[#F8FAFC]">{title}</h2>
          <p className="text-sm text-[#94A3B8] mt-1.5">{subtitle}</p>

          <div className="mt-7">{children}</div>

          <div className="mt-6 pt-6 border-t border-white/[0.08] lg:hidden">
            <Button
              variant="secondary"
              className="w-full"
              onClick={handleDemo}
              disabled={demoLoading}
            >
              <Film className="w-4 h-4" />
              {demoLoading ? 'Loading Demo...' : 'Explore NorthStar Demo Studio'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { loginWithEmail, loginWithGoogle, enterDemoStudio } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await loginWithEmail(email, password);
      toast.success('Signed in to StoryPulse AI');
      navigate('/');
    } catch (err: any) {
      toast.error(err?.message || 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setSubmitting(true);
    try {
      await loginWithGoogle();
      toast.success('Signed in with Google');
      navigate('/');
    } catch (err: any) {
      toast.error(err?.message || 'Google sign-in could not be completed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemo = async () => {
    setSubmitting(true);
    try {
      await enterDemoStudio();
      toast.success('Loaded NorthStar Entertainment Demo Studio');
      navigate('/');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to load demo studio');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      title="Sign in to your studio"
      subtitle="Access episode retention curves, Story AI script diagnostics, and studio experiments."
    >
      <div className="space-y-4">
        <Button
          type="button"
          variant="outline"
          className="w-full h-11"
          onClick={handleGoogle}
          disabled={submitting}
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#EA4335"
              d="M12 5.04c1.64 0 3.12.56 4.28 1.67l3.2-3.2C17.54 1.7 15 0.67 12 0.67 7.31 0.67 3.26 3.36 1.29 7.28l3.73 2.9C5.9 7.51 8.7 5.04 12 5.04z"
            />
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.7 2.87c2.16-2 3.72-4.94 3.72-8.69z"
            />
            <path
              fill="#FBBC05"
              d="M5.02 14.82A6.97 6.97 0 0 1 4.65 12c0-.98.17-1.93.37-2.82L1.29 6.28A11.33 11.33 0 0 0 0 12c0 1.83.44 3.56 1.29 5.12l3.73-2.3z"
            />
            <path
              fill="#34A853"
              d="M12 23.33c3.24 0 5.96-1.07 7.95-2.91l-3.7-2.87c-1.08.73-2.46 1.16-4.25 1.16-3.3 0-6.1-2.23-7.08-5.23l-3.73 2.3C3.26 19.97 7.31 23.33 12 23.33z"
            />
          </svg>
          Continue with Google
        </Button>

        <Button
          type="button"
          variant="secondary"
          className="w-full h-11"
          onClick={handleQuickDemo}
          disabled={submitting}
        >
          <Sparkles className="w-4 h-4" />
          Launch NorthStar Demo Studio (Instant Access)
        </Button>

        <div className="relative flex items-center py-2">
          <div className="flex-1 border-t border-white/[0.08]" />
          <span className="px-3 text-xs text-[#64748B]">or sign in with email</span>
          <div className="flex-1 border-t border-white/[0.08]" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Work Email</label>
            <Input
              type="email"
              required
              autoComplete="email"
              placeholder="producer@studio.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[#94A3B8]">Password</label>
              <Link to="/forgot-password" className="text-xs text-[#35A7FF] hover:underline">
                Forgot password?
              </Link>
            </div>
            <Input
              type="password"
              required
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full h-11" disabled={submitting}>
            {submitting ? 'Signing in...' : 'Sign In'}
            <ArrowRight className="w-4 h-4" />
          </Button>
        </form>

        <p className="text-center text-xs text-[#94A3B8] pt-2">
          New to StoryPulse AI?{' '}
          <Link to="/register" className="text-[#7C5CFC] font-medium hover:underline">
            Create a studio account
          </Link>
        </p>
      </div>
    </AuthSplitLayout>
  );
}

export function RegisterPage() {
  const { registerWithEmail, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await registerWithEmail(name, email, password);
      toast.success('Account created! Let’s set up your studio workspace.');
      navigate('/onboarding');
    } catch (err: any) {
      toast.error(err?.message || 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      title="Create your studio account"
      subtitle="Set up isolated analytics, script intelligence, and role-based team access."
    >
      <div className="space-y-4">
        <Button
          type="button"
          variant="outline"
          className="w-full h-11"
          onClick={async () => {
            try {
              await loginWithGoogle();
              navigate('/');
            } catch (err: any) {
              toast.error(err?.message || 'Google sign-in failed');
            }
          }}
        >
          Continue with Google
        </Button>

        <div className="relative flex items-center py-2">
          <div className="flex-1 border-t border-white/[0.08]" />
          <span className="px-3 text-xs text-[#64748B]">or register with email</span>
          <div className="flex-1 border-t border-white/[0.08]" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Full Name</label>
            <Input
              required
              placeholder="e.g., Ananya Rao"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Work Email</label>
            <Input
              type="email"
              required
              placeholder="ananya@studio.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Password (min. 8 characters)
            </label>
            <Input
              type="password"
              required
              minLength={8}
              placeholder="Create a strong password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full h-11" disabled={submitting}>
            {submitting ? 'Creating Account...' : 'Create Account'}
            <ArrowRight className="w-4 h-4" />
          </Button>
        </form>

        <p className="text-center text-xs text-[#94A3B8] pt-2">
          Already have an account?{' '}
          <Link to="/login" className="text-[#7C5CFC] font-medium hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </AuthSplitLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [tokenPreview, setTokenPreview] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string; resetTokenPreview?: string }>(
        '/api/auth/forgot-password',
        { method: 'POST', body: { email } }
      );
      setResultMsg(res.message);
      setTokenPreview(res.resetTokenPreview ?? null);
    } catch (err: any) {
      toast.error(err?.message || 'Unable to send reset request');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthSplitLayout
      title="Reset your password"
      subtitle="Enter your studio email address to generate a time-limited password reset code."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Work Email</label>
          <Input
            type="email"
            required
            placeholder="producer@studio.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <Button type="submit" className="w-full h-11" disabled={loading}>
          <Mail className="w-4 h-4" />
          {loading ? 'Generating Reset Token...' : 'Request Reset Code'}
        </Button>
      </form>

      {resultMsg && (
        <Card className="p-4 mt-5 space-y-2 border-[#21C58E]/30">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#21C58E]">
            <CheckCircle2 className="w-4 h-4" />
            {resultMsg}
          </div>
          {tokenPreview && (
            <div className="text-xs text-[#94A3B8]">
              Reset code for immediate verification:{' '}
              <code className="font-mono text-[#F8FAFC] select-all">{tokenPreview}</code>
            </div>
          )}
          <div className="pt-1">
            <Link
              to={`/reset-password?email=${encodeURIComponent(email)}${tokenPreview ? `&token=${encodeURIComponent(tokenPreview)}` : ''}`}
              className="text-xs text-[#35A7FF] hover:underline font-medium"
            >
              Proceed to Password Reset →
            </Link>
          </div>
        </Card>
      )}

      <p className="text-center text-xs text-[#94A3B8] mt-6">
        <Link to="/login" className="text-[#7C5CFC] hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthSplitLayout>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const [email, setEmail] = useState(params.get('email') || '');
  const [token, setToken] = useState(params.get('token') || '');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: { email, token, newPassword },
      });
      toast.success('Password updated. Please sign in with your new password.');
      navigate('/login');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to reset password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthSplitLayout
      title="Set a new password"
      subtitle="Verify your reset code and choose a new password for your StoryPulse AI account."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Email</label>
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Reset Code</label>
          <Input required value={token} onChange={(e) => setToken(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">New Password</label>
          <Input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </div>
        <Button type="submit" className="w-full h-11" disabled={loading}>
          <KeyRound className="w-4 h-4" />
          {loading ? 'Updating Password...' : 'Update Password'}
        </Button>
      </form>
      <p className="text-center text-xs text-[#94A3B8] mt-6">
        <Link to="/login" className="text-[#7C5CFC] hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthSplitLayout>
  );
}

export function OnboardingPage() {
  const { user, refreshAccount, switchWorkspace } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [studioType, setStudioType] = useState('Microdrama Production Studio');
  const [country, setCountry] = useState('India');
  const [primaryLanguage, setPrimaryLanguage] = useState('Tamil');
  const [seriesCountEstimate, setSeriesCountEstimate] = useState('3-5');
  const [teamSize, setTeamSize] = useState('6-20');
  const [mainObjective, setMainObjective] = useState(
    'Identify drop-off points and improve cliffhanger continuation'
  );
  const [loading, setLoading] = useState(false);

  const handleCreateStudio = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiRequest<{ workspace: { id: number } }>('/api/workspaces', {
        method: 'POST',
        body: {
          name,
          studioType,
          country,
          primaryLanguage,
          seriesCountEstimate,
          teamSize,
          mainObjective,
        },
      });
      await refreshAccount();
      switchWorkspace(res.workspace.id);
      toast.success('Studio workspace ready');
      navigate('/');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to create studio workspace');
    } finally {
      setLoading(false);
    }
  };

  const handleExploreDemo = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ workspaceId: number }>('/api/workspaces/attach-demo', {
        method: 'POST',
      });
      await refreshAccount();
      switchWorkspace(res.workspaceId);
      toast.success('Connected to NorthStar Entertainment Demo Studio');
      navigate('/');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to connect demo studio');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1020] text-[#F8FAFC] flex items-center justify-center p-6">
      <Card className="w-full max-w-2xl p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4 pb-6 border-b border-white/[0.08]">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#7C5CFC]">
              <Building2 className="w-4 h-4" />
              Studio Onboarding · {user?.email}
            </div>
            <h1 className="text-2xl font-bold mt-2">Configure your production workspace</h1>
            <p className="text-sm text-[#94A3B8] mt-1">
              Tell us about your studio so StoryPulse AI can tailor series structure and reporting.
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateStudio} className="mt-6 space-y-5">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Studio Name</label>
            <Input
              required
              placeholder="e.g., Horizon Vertical Studios"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Studio Type</label>
              <Select value={studioType} onChange={(e) => setStudioType(e.target.value)}>
                <option>Microdrama Production Studio</option>
                <option>Vertical-Video Entertainment Company</option>
                <option>Independent Episodic Producer</option>
                <option>OTT / Streaming Originals Studio</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Country</label>
              <Input required value={country} onChange={(e) => setCountry(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Primary Content Language
              </label>
              <Input
                required
                value={primaryLanguage}
                onChange={(e) => setPrimaryLanguage(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Approx. Series Produced
              </label>
              <Select
                value={seriesCountEstimate}
                onChange={(e) => setSeriesCountEstimate(e.target.value)}
              >
                <option value="1-2">1–2 series</option>
                <option value="3-5">3–5 series</option>
                <option value="6-15">6–15 series</option>
                <option value="16+">16+ series</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Team Size</label>
              <Select value={teamSize} onChange={(e) => setTeamSize(e.target.value)}>
                <option value="1-5">1–5 members</option>
                <option value="6-20">6–20 members</option>
                <option value="21-50">21–50 members</option>
                <option value="50+">50+ members</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Main Analytics Objective
            </label>
            <Select value={mainObjective} onChange={(e) => setMainObjective(e.target.value)}>
              <option>Identify drop-off points and improve cliffhanger continuation</option>
              <option>Increase paywall conversion across mid-season episodes</option>
              <option>Evaluate script hooks and pacing before filming</option>
              <option>Benchmark retention across multiple regional series</option>
            </Select>
          </div>

          <div className="pt-4 border-t border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={handleExploreDemo}
              disabled={loading}
              className="w-full sm:w-auto"
            >
              <Lock className="w-3.5 h-3.5" />
              Skip & Explore NorthStar Demo First
            </Button>
            <Button type="submit" disabled={loading} className="w-full sm:w-auto">
              {loading ? 'Creating Studio...' : 'Launch Studio Dashboard'}
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
