import crypto from 'crypto';
import express, { type Router } from 'express';
import multer from 'multer';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  aiInsights,
  aiScriptAnalyses,
  analyticsImports,
  auditLogs,
  episodeAnalytics,
  episodes,
  experimentResults,
  experiments,
  notifications,
  reports,
  retentionPoints,
  scripts,
  series,
  subscriptions,
  users,
  workspaceMembers,
  workspaces,
} from '../db/schema.ts';
import {
  type AuthedRequest,
  type WorkspaceRole,
  canManageRole,
  createRateLimiter,
  hashOpaqueToken,
  hashPassword,
  recordAuditLog,
  requireAuth,
  requireWorkspace,
  signSessionToken,
  verifyPassword,
} from './auth.ts';
import {
  type EpisodeMetricSummary,
  type RetentionPointInput,
  calculateCompletionRate,
  calculateDropOffSegments,
  calculatePaywallConversionRate,
  classifyRetention,
  generateRetentionIntelligence,
  validateAnalyticsCsv,
} from './analytics-engine.ts';
import {
  type ScriptAnalysisResult,
  analyzeScriptWithGemini,
  generateCombinedIntelligenceWithGemini,
} from './ai-story-engine.ts';
import { MAX_SCRIPT_BYTES, extractScriptTextFromBuffer } from './document-parser.ts';
import { DEMO_USER_EMAIL, DEMO_WORKSPACE_SLUG, ensureDemoWorkspaceSeeded } from './seed-demo.ts';

const uploadCsv = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const uploadScript = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SCRIPT_BYTES },
});

const ALL_ROLES: WorkspaceRole[] = ['Owner', 'Admin', 'Analyst', 'Writer', 'Viewer'];
const ADMIN_ROLES: WorkspaceRole[] = ['Owner', 'Admin'];
const ANALYST_ROLES: WorkspaceRole[] = ['Owner', 'Admin', 'Analyst'];
const WRITER_ROLES: WorkspaceRole[] = ['Owner', 'Admin', 'Writer'];
const CREATOR_ROLES: WorkspaceRole[] = ['Owner', 'Admin', 'Analyst', 'Writer'];

function makeSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36);
  return `${base || 'studio'}-${crypto.randomBytes(3).toString('hex')}`;
}

async function buildEpisodeMetricSummaries(
  workspaceId: number,
  strongThreshold: number,
  weakThreshold: number,
  filters?: { seriesId?: number; episodeIds?: number[]; startDate?: string; endDate?: string }
): Promise<EpisodeMetricSummary[]> {
  const conditions = [eq(episodeAnalytics.workspaceId, workspaceId)];
  if (filters?.seriesId) {
    conditions.push(eq(episodeAnalytics.seriesId, filters.seriesId));
  }
  if (filters?.episodeIds && filters.episodeIds.length > 0) {
    conditions.push(inArray(episodeAnalytics.episodeId, filters.episodeIds));
  }

  const analyticsRows = await db
    .select({
      ea: episodeAnalytics,
      ep: episodes,
      sr: series,
    })
    .from(episodeAnalytics)
    .innerJoin(episodes, eq(episodeAnalytics.episodeId, episodes.id))
    .innerJoin(series, eq(episodeAnalytics.seriesId, series.id))
    .where(and(...conditions))
    .orderBy(episodes.episodeNumber, desc(episodeAnalytics.date));

  const filteredRows = analyticsRows.filter((r) => {
    if (filters?.startDate && r.ea.date < filters.startDate) return false;
    if (filters?.endDate && r.ea.date > filters.endDate) return false;
    return true;
  });

  if (filteredRows.length === 0) return [];

  const eaIds = filteredRows.map((r) => r.ea.id);
  const allPoints = await db
    .select()
    .from(retentionPoints)
    .where(
      and(
        eq(retentionPoints.workspaceId, workspaceId),
        inArray(retentionPoints.episodeAnalyticsId, eaIds)
      )
    )
    .orderBy(retentionPoints.sortOrder);

  const pointsByEaId = new Map<number, RetentionPointInput[]>();
  for (const pt of allPoints) {
    const list = pointsByEaId.get(pt.episodeAnalyticsId) ?? [];
    list.push({
      label: pt.label,
      positionPercent: pt.positionPercent,
      timestampSeconds: pt.timestampSeconds,
      retentionPercent: pt.retentionPercent,
      sortOrder: pt.sortOrder,
    });
    pointsByEaId.set(pt.episodeAnalyticsId, list);
  }

  // Keep latest date row per episode for summary comparisons
  const latestByEpisode = new Map<number, (typeof filteredRows)[number]>();
  for (const row of filteredRows) {
    if (!latestByEpisode.has(row.ep.id)) {
      latestByEpisode.set(row.ep.id, row);
    }
  }

  return Array.from(latestByEpisode.values())
    .sort((a, b) => a.ep.episodeNumber - b.ep.episodeNumber)
    .map(({ ea, ep, sr }) => {
      const pts = pointsByEaId.get(ea.id) ?? [];
      const dropOffs = calculateDropOffSegments(pts);
      const largestDrop = dropOffs.find((d) => d.isLargestDrop) ?? null;
      const ret100 = pts.find((p) => p.label === '100%' || p.positionPercent === 100)?.retentionPercent;
      const completionRate = calculateCompletionRate(
        ea.completionRate,
        ea.averageWatchDurationSeconds,
        ea.episodeDurationSeconds ?? ep.durationSeconds,
        ret100
      );
      const paywallConversionRate = calculatePaywallConversionRate(
        ea.paywallViews,
        ea.paidConversions
      );
      return {
        episodeId: ep.id,
        episodeNumber: ep.episodeNumber,
        episodeTitle: ep.title,
        seriesId: sr.id,
        seriesTitle: sr.title,
        date: ea.date,
        views: ea.views,
        uniqueViewers: ea.uniqueViewers,
        averageWatchDurationSeconds: ea.averageWatchDurationSeconds,
        episodeDurationSeconds: ea.episodeDurationSeconds ?? ep.durationSeconds,
        completionRate,
        rewatchRate: ea.rewatchRate,
        nextEpisodeContinuationRate: ea.nextEpisodeContinuationRate,
        paywallViews: ea.paywallViews,
        paidConversions: ea.paidConversions,
        paywallConversionRate,
        revenue: ea.revenue,
        isDemoData: ea.isDemoData,
        retentionPoints: pts,
        dropOffSegments: dropOffs,
        largestDropSegment: largestDrop,
        retentionClassification: classifyRetention(completionRate, strongThreshold, weakThreshold),
      };
    });
}

async function getUserWorkspaces(userId: number) {
  return db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      studioType: workspaces.studioType,
      country: workspaces.country,
      primaryLanguage: workspaces.primaryLanguage,
      isDemo: workspaces.isDemo,
      retentionStrongThreshold: workspaces.retentionStrongThreshold,
      retentionWeakThreshold: workspaces.retentionWeakThreshold,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.status, 'active')));
}

export function createApiRouter(): Router {
  const router = express.Router();

  const authRateLimit = createRateLimiter(30, 60_000);
  const aiRateLimit = createRateLimiter(15, 60_000);
  const apiRateLimit = createRateLimiter(240, 60_000);

  router.use(apiRateLimit);

  // ==========================================================================
  // API DOCUMENTATION
  // ==========================================================================
  router.get('/docs', (_req, res) => {
    res.json({
      name: 'StoryPulse AI REST API',
      version: '1.0.0',
      authentication: 'Bearer Token (Firebase Auth ID Token or StoryPulse Signed Session Token)',
      workspaceIsolation: 'Pass X-Workspace-Id header; enforced server-side via workspace_members RBAC',
      endpoints: [
        'POST /api/auth/register',
        'POST /api/auth/login',
        'POST /api/auth/demo',
        'POST /api/auth/forgot-password',
        'POST /api/auth/reset-password',
        'GET /api/auth/me',
        'POST /api/workspaces',
        'GET /api/dashboard/overview',
        'GET /api/series',
        'POST /api/series',
        'GET /api/series/:id',
        'PUT /api/series/:id',
        'DELETE /api/series/:id',
        'GET /api/series/:id/episodes',
        'POST /api/series/:id/episodes',
        'GET /api/episodes/:id',
        'PUT /api/episodes/:id',
        'POST /api/analytics/validate-csv',
        'POST /api/analytics/import',
        'GET /api/analytics/series/:id',
        'GET /api/analytics/episode/:id',
        'GET /api/analytics/retention/:id',
        'GET /api/analytics/sample-csv',
        'GET /api/analytics/export-csv',
        'POST /api/scripts/upload',
        'POST /api/ai/analyse-script',
        'GET /api/ai/analysis/:episodeId',
        'POST /api/ai/generate-insights',
        'GET /api/ai/insights',
        'GET /api/experiments',
        'POST /api/experiments',
        'PUT /api/experiments/:id',
        'POST /api/experiments/:id/results',
        'GET /api/reports',
        'POST /api/reports/generate',
        'GET /api/team',
        'POST /api/team/invite',
        'PUT /api/team/:memberId',
        'DELETE /api/team/:memberId',
        'GET /api/settings',
      ],
    });
  });

  // ==========================================================================
  // AUTHENTICATION & ONBOARDING
  // ==========================================================================
  const registerSchema = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(180),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  });

  router.post('/auth/register', authRateLimit, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    }
    try {
      const cleanEmail = parsed.data.email.toLowerCase();
      const existing = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const uid = `local-${crypto.randomUUID()}`;
      const [created] = await db
        .insert(users)
        .values({
          uid,
          email: cleanEmail,
          name: parsed.data.name,
          passwordHash: hashPassword(parsed.data.password),
          onboardingCompleted: false,
        })
        .returning();

      const token = signSessionToken({ userId: created.id, uid: created.uid, email: created.email });
      await recordAuditLog({
        userId: created.id,
        action: 'auth.register',
        resourceType: 'user',
        resourceId: created.id,
        ipAddress: req.ip,
      });

      return res.status(201).json({
        token,
        user: {
          id: created.id,
          email: created.email,
          name: created.name,
          avatarUrl: created.avatarUrl,
          onboardingCompleted: created.onboardingCompleted,
        },
        workspaces: [],
      });
    } catch (error) {
      console.error('Register error:', error);
      return res.status(500).json({ error: 'Unable to complete registration.' });
    }
  });

  const loginSchema = z.object({
    email: z.string().trim().email(),
    password: z.string().min(1),
  });

  router.post('/auth/login', authRateLimit, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please provide a valid email and password.' });
    }
    try {
      const cleanEmail = parsed.data.email.toLowerCase();
      const [found] = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      if (!found || !verifyPassword(parsed.data.password, found.passwordHash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const token = signSessionToken({ userId: found.id, uid: found.uid, email: found.email });
      const userWorkspaces = await getUserWorkspaces(found.id);

      await recordAuditLog({
        userId: found.id,
        workspaceId: userWorkspaces[0]?.id ?? null,
        action: 'auth.login',
        resourceType: 'user',
        resourceId: found.id,
        ipAddress: req.ip,
      });

      return res.json({
        token,
        user: {
          id: found.id,
          email: found.email,
          name: found.name,
          avatarUrl: found.avatarUrl,
          onboardingCompleted: found.onboardingCompleted,
        },
        workspaces: userWorkspaces,
      });
    } catch (error) {
      console.error('Login error:', error);
      return res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  router.post('/auth/demo', authRateLimit, async (req, res) => {
    try {
      const { workspaceId, demoUserId } = await ensureDemoWorkspaceSeeded();
      const [demoUser] = await db.select().from(users).where(eq(users.id, demoUserId)).limit(1);
      if (!demoUser) {
        return res.status(500).json({ error: 'Demo workspace initialization failed.' });
      }
      const token = signSessionToken({
        userId: demoUser.id,
        uid: demoUser.uid,
        email: demoUser.email,
      });
      const userWorkspaces = await getUserWorkspaces(demoUser.id);
      await recordAuditLog({
        userId: demoUser.id,
        workspaceId,
        action: 'auth.demo_session',
        resourceType: 'workspace',
        resourceId: workspaceId,
        ipAddress: req.ip,
      });
      return res.json({
        token,
        user: {
          id: demoUser.id,
          email: demoUser.email,
          name: demoUser.name,
          avatarUrl: demoUser.avatarUrl,
          onboardingCompleted: true,
        },
        workspaces: userWorkspaces,
        activeWorkspaceId: workspaceId,
      });
    } catch (error) {
      console.error('Demo session error:', error);
      return res.status(500).json({ error: 'Unable to open demo workspace.' });
    }
  });

  router.post('/auth/forgot-password', authRateLimit, async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    try {
      const [found] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!found || found.email === DEMO_USER_EMAIL) {
        return res.json({
          message: 'If an account matches that email, a password reset code has been generated.',
        });
      }
      const rawToken = crypto.randomBytes(16).toString('hex');
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
      await db
        .update(users)
        .set({
          resetTokenHash: hashOpaqueToken(rawToken),
          resetTokenExpiresAt: expiresAt,
          updatedAt: new Date(),
        })
        .where(eq(users.id, found.id));

      return res.json({
        message: 'Password reset token generated (valid for 30 minutes).',
        resetTokenPreview: rawToken,
      });
    } catch (error) {
      console.error('Forgot password error:', error);
      return res.status(500).json({ error: 'Unable to initiate password reset.' });
    }
  });

  router.post('/auth/reset-password', authRateLimit, async (req, res) => {
    const schema = z.object({
      email: z.string().trim().email(),
      token: z.string().min(10),
      newPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
    }
    try {
      const cleanEmail = parsed.data.email.toLowerCase();
      const [found] = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      const tokenHash = hashOpaqueToken(parsed.data.token.trim());
      if (
        !found ||
        !found.resetTokenHash ||
        !found.resetTokenExpiresAt ||
        found.resetTokenExpiresAt.getTime() < Date.now() ||
        found.resetTokenHash !== tokenHash
      ) {
        return res.status(400).json({ error: 'Reset token is invalid or expired.' });
      }
      await db
        .update(users)
        .set({
          passwordHash: hashPassword(parsed.data.newPassword),
          resetTokenHash: null,
          resetTokenExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, found.id));

      return res.json({ message: 'Password updated successfully. You may now sign in.' });
    } catch (error) {
      console.error('Reset password error:', error);
      return res.status(500).json({ error: 'Unable to reset password.' });
    }
  });

  router.get('/auth/me', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const userWorkspaces = await getUserWorkspaces(req.authUser!.id);
      return res.json({
        user: req.authUser,
        workspaces: userWorkspaces,
      });
    } catch (error) {
      console.error('Auth me error:', error);
      return res.status(500).json({ error: 'Unable to load account details.' });
    }
  });

  // Create studio workspace (onboarding or workspace switcher)
  const createWorkspaceSchema = z.object({
    name: z.string().trim().min(2).max(120),
    studioType: z.string().trim().min(2).max(100).default('Microdrama Production Studio'),
    country: z.string().trim().min(2).max(80).default('India'),
    primaryLanguage: z.string().trim().min(2).max(60).default('English'),
    seriesCountEstimate: z.string().trim().max(40).default('3-5'),
    teamSize: z.string().trim().max(40).default('6-20'),
    mainObjective: z.string().trim().max(240).default('Improve episode-to-episode retention'),
  });

  router.post('/workspaces', requireAuth, async (req: AuthedRequest, res) => {
    const parsed = createWorkspaceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid studio details.' });
    }
    try {
      const [ws] = await db
        .insert(workspaces)
        .values({
          name: parsed.data.name,
          slug: makeSlug(parsed.data.name),
          studioType: parsed.data.studioType,
          country: parsed.data.country,
          primaryLanguage: parsed.data.primaryLanguage,
          seriesCountEstimate: parsed.data.seriesCountEstimate,
          teamSize: parsed.data.teamSize,
          mainObjective: parsed.data.mainObjective,
          isDemo: false,
        })
        .returning();

      await db.insert(workspaceMembers).values({
        workspaceId: ws.id,
        userId: req.authUser!.id,
        role: 'Owner',
        status: 'active',
      });

      await db.insert(subscriptions).values({
        workspaceId: ws.id,
        planName: 'Studio Pro',
        billingCycle: 'Monthly',
        seatLimit: 15,
        aiAnalysesMonthlyLimit: 250,
        aiAnalysesUsed: 0,
        status: 'Active',
        renewalDate: '2027-01-08',
      });

      await db
        .update(users)
        .set({ onboardingCompleted: true, updatedAt: new Date() })
        .where(eq(users.id, req.authUser!.id));

      await recordAuditLog({
        workspaceId: ws.id,
        userId: req.authUser!.id,
        action: 'workspace.created',
        resourceType: 'workspace',
        resourceId: ws.id,
        ipAddress: req.ip,
      });

      const userWorkspaces = await getUserWorkspaces(req.authUser!.id);
      return res.status(201).json({ workspace: ws, workspaces: userWorkspaces });
    } catch (error) {
      console.error('Create workspace error:', error);
      return res.status(500).json({ error: 'Unable to create studio workspace.' });
    }
  });

  // Allow any authenticated user to attach read-interactive access to the Demo Workspace
  router.post('/workspaces/attach-demo', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const { workspaceId } = await ensureDemoWorkspaceSeeded();
      await db
        .insert(workspaceMembers)
        .values({
          workspaceId,
          userId: req.authUser!.id,
          role: 'Admin',
          status: 'active',
        })
        .onConflictDoNothing();

      await db
        .update(users)
        .set({ onboardingCompleted: true, updatedAt: new Date() })
        .where(eq(users.id, req.authUser!.id));

      const userWorkspaces = await getUserWorkspaces(req.authUser!.id);
      return res.json({ workspaceId, workspaces: userWorkspaces });
    } catch (error) {
      console.error('Attach demo error:', error);
      return res.status(500).json({ error: 'Unable to connect demo workspace.' });
    }
  });

  router.put('/workspaces/current', requireAuth, requireWorkspace(ADMIN_ROLES), async (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      studioType: z.string().trim().max(100).optional(),
      country: z.string().trim().max(80).optional(),
      primaryLanguage: z.string().trim().max(60).optional(),
      retentionStrongThreshold: z.number().min(20).max(99).optional(),
      retentionWeakThreshold: z.number().min(1).max(90).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid workspace settings.' });
    }
    const strong = parsed.data.retentionStrongThreshold ?? req.workspace!.retentionStrongThreshold;
    const weak = parsed.data.retentionWeakThreshold ?? req.workspace!.retentionWeakThreshold;
    if (weak >= strong) {
      return res.status(400).json({ error: 'Weak retention threshold must be lower than strong retention threshold.' });
    }
    try {
      const [updated] = await db
        .update(workspaces)
        .set({
          ...(parsed.data.name ? { name: parsed.data.name } : {}),
          ...(parsed.data.studioType ? { studioType: parsed.data.studioType } : {}),
          ...(parsed.data.country ? { country: parsed.data.country } : {}),
          ...(parsed.data.primaryLanguage ? { primaryLanguage: parsed.data.primaryLanguage } : {}),
          retentionStrongThreshold: strong,
          retentionWeakThreshold: weak,
          updatedAt: new Date(),
        })
        .where(eq(workspaces.id, req.workspace!.id))
        .returning();

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        userId: req.authUser!.id,
        action: 'workspace.updated',
        resourceType: 'workspace',
        resourceId: req.workspace!.id,
        details: { strongThreshold: strong, weakThreshold: weak },
        ipAddress: req.ip,
      });

      return res.json({ workspace: updated });
    } catch (error) {
      console.error('Update workspace error:', error);
      return res.status(500).json({ error: 'Unable to update workspace settings.' });
    }
  });

  // ==========================================================================
  // EXECUTIVE OVERVIEW DASHBOARD
  // ==========================================================================
  router.get('/dashboard/overview', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const wsId = req.workspace!.id;
      const seriesId = req.query.seriesId && /^\d+$/.test(String(req.query.seriesId))
        ? Number(req.query.seriesId)
        : undefined;
      const episodeId = req.query.episodeId && /^\d+$/.test(String(req.query.episodeId))
        ? Number(req.query.episodeId)
        : undefined;
      const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : undefined;
      const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : undefined;

      const allSeries = await db.select().from(series).where(eq(series.workspaceId, wsId)).orderBy(series.id);
      const allEpisodes = await db
        .select()
        .from(episodes)
        .where(seriesId ? and(eq(episodes.workspaceId, wsId), eq(episodes.seriesId, seriesId)) : eq(episodes.workspaceId, wsId))
        .orderBy(episodes.episodeNumber);

      const summaries = await buildEpisodeMetricSummaries(
        wsId,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        {
          seriesId,
          episodeIds: episodeId ? [episodeId] : undefined,
          startDate,
          endDate,
        }
      );

      const { seriesStats, insights } = generateRetentionIntelligence(
        summaries,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold
      );

      const watchDurations = summaries
        .map((s) => s.averageWatchDurationSeconds)
        .filter((v): v is number => v !== null);
      const avgWatchDurationSeconds =
        watchDurations.length > 0
          ? Math.round(watchDurations.reduce((a, b) => a + b, 0) / watchDurations.length)
          : null;

      // Period comparison (first half vs second half of chronological records when >= 4 records exist)
      const byDate = [...summaries].sort((a, b) => a.date.localeCompare(b.date));
      let periodComparison: {
        completionDelta: number | null;
        continuationDelta: number | null;
        viewsDeltaPercent: number | null;
        label: string;
      } | null = null;
      if (byDate.length >= 4) {
        const mid = Math.floor(byDate.length / 2);
        const prior = byDate.slice(0, mid);
        const recent = byDate.slice(mid);
        const avg = (arr: (number | null)[]) => {
          const valid = arr.filter((n): n is number => n !== null);
          return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
        };
        const pComp = avg(prior.map((x) => x.completionRate));
        const rComp = avg(recent.map((x) => x.completionRate));
        const pCont = avg(prior.map((x) => x.nextEpisodeContinuationRate));
        const rCont = avg(recent.map((x) => x.nextEpisodeContinuationRate));
        const pViews = prior.reduce((a, b) => a + b.views, 0);
        const rViews = recent.reduce((a, b) => a + b.views, 0);
        periodComparison = {
          completionDelta: pComp !== null && rComp !== null ? Math.round((rComp - pComp) * 10) / 10 : null,
          continuationDelta: pCont !== null && rCont !== null ? Math.round((rCont - pCont) * 10) / 10 : null,
          viewsDeltaPercent: pViews > 0 ? Math.round(((rViews - pViews) / pViews) * 1000) / 10 : null,
          label: `Recent ${recent.length} episodes vs earlier ${prior.length} episodes`,
        };
      }

      const retentionTrend = byDate.map((e) => ({
        date: e.date,
        episodeLabel: `Ep ${String(e.episodeNumber).padStart(2, '0')}`,
        episodeTitle: e.episodeTitle,
        completionRate: e.completionRate,
        retention10s: e.retentionPoints.find((p) => p.label === '10s')?.retentionPercent ?? null,
        retention50: e.retentionPoints.find((p) => p.label === '50%')?.retentionPercent ?? null,
        views: e.views,
      }));

      const episodeComparison = summaries.map((e) => ({
        episodeId: e.episodeId,
        episodeNumber: e.episodeNumber,
        label: `Ep ${String(e.episodeNumber).padStart(2, '0')}`,
        title: e.episodeTitle,
        views: e.views,
        completionRate: e.completionRate,
        continuationRate: e.nextEpisodeContinuationRate,
        paywallConversionRate: e.paywallConversionRate,
        paywallViews: e.paywallViews,
        paidConversions: e.paidConversions,
        revenue: e.revenue,
        largestDropPercent: e.largestDropSegment?.dropPercent ?? null,
        largestDropWindow: e.largestDropSegment
          ? `${e.largestDropSegment.fromLabel} → ${e.largestDropSegment.toLabel}`
          : null,
        classification: e.retentionClassification,
      }));

      // Aggregate major drop-off windows across selected episodes
      const windowTotals = new Map<string, { sum: number; count: number }>();
      for (const s of summaries) {
        for (const seg of s.dropOffSegments) {
          const key = `${seg.fromLabel}–${seg.toLabel}`;
          const prev = windowTotals.get(key) ?? { sum: 0, count: 0 };
          prev.sum += seg.dropPercent;
          prev.count += 1;
          windowTotals.set(key, prev);
        }
      }
      const dropOffByWindow = Array.from(windowTotals.entries()).map(([window, agg]) => ({
        window,
        averageDropPercent: Math.round((agg.sum / agg.count) * 10) / 10,
      }));

      return res.json({
        workspace: req.workspace,
        isDemoDataset: req.workspace!.isDemo || summaries.every((s) => s.isDemoData),
        filters: {
          seriesList: allSeries.map((s) => ({ id: s.id, title: s.title, isDemoData: s.isDemoData })),
          episodesList: allEpisodes.map((e) => ({
            id: e.id,
            seriesId: e.seriesId,
            episodeNumber: e.episodeNumber,
            title: e.title,
          })),
        },
        kpis: {
          totalSeries: allSeries.length,
          totalEpisodes: allEpisodes.length,
          totalViews: seriesStats.totalViews,
          avgCompletionRate: seriesStats.meanCompletionRate,
          avgWatchDurationSeconds,
          avgContinuationRate: seriesStats.meanContinuationRate,
          paywallConversionRate: seriesStats.overallPaywallConversionRate,
          estimatedRevenue: seriesStats.totalRevenue,
        },
        periodComparison,
        charts: {
          retentionTrend,
          episodeComparison,
          dropOffByWindow,
          paywallEpisodes: episodeComparison.filter((e) => e.paywallViews !== null),
        },
        topInsights: insights.slice(0, 5),
      });
    } catch (error) {
      console.error('Overview dashboard error:', error);
      return res.status(500).json({ error: 'Unable to load executive overview metrics.' });
    }
  });

  // ==========================================================================
  // SERIES CRUD
  // ==========================================================================
  const seriesBodySchema = z.object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(1000).default(''),
    genre: z.string().trim().min(1).max(80).default('Drama'),
    language: z.string().trim().min(1).max(60).default('English'),
    format: z.string().trim().max(80).default('Vertical microdrama'),
    plannedEpisodes: z.coerce.number().int().min(1).max(500).default(12),
    releaseDate: z.string().trim().max(30).optional().nullable(),
    targetAudience: z.string().trim().max(120).default('18-34 Mobile-First'),
    platform: z.string().trim().max(120).default('Vertical OTT App'),
    coverImage: z.string().trim().max(300).optional().nullable(),
    status: z.enum(['Active', 'In Production', 'Completed', 'Draft']).default('Active'),
  });

  router.get('/series', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const wsId = req.workspace!.id;
      const list = await db
        .select()
        .from(series)
        .where(eq(series.workspaceId, wsId))
        .orderBy(desc(series.createdAt));

      const allEps = await db.select().from(episodes).where(eq(episodes.workspaceId, wsId));
      const allMetrics = await buildEpisodeMetricSummaries(
        wsId,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold
      );

      const enriched = list.map((s) => {
        const eps = allEps.filter((e) => e.seriesId === s.id);
        const mets = allMetrics.filter((m) => m.seriesId === s.id);
        const totalViews = mets.reduce((a, b) => a + b.views, 0);
        const comps = mets.map((m) => m.completionRate).filter((v): v is number => v !== null);
        const conts = mets.map((m) => m.nextEpisodeContinuationRate).filter((v): v is number => v !== null);
        return {
          ...s,
          episodeCount: eps.length,
          totalViews,
          avgCompletionRate: comps.length
            ? Math.round((comps.reduce((a, b) => a + b, 0) / comps.length) * 10) / 10
            : null,
          avgContinuationRate: conts.length
            ? Math.round((conts.reduce((a, b) => a + b, 0) / conts.length) * 10) / 10
            : null,
        };
      });

      return res.json({ series: enriched });
    } catch (error) {
      console.error('List series error:', error);
      return res.status(500).json({ error: 'Unable to fetch series catalog.' });
    }
  });

  router.post('/series', requireAuth, requireWorkspace(CREATOR_ROLES), async (req: AuthedRequest, res) => {
    const parsed = seriesBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid series payload.' });
    }
    try {
      const [created] = await db
        .insert(series)
        .values({
          workspaceId: req.workspace!.id,
          ...parsed.data,
          releaseDate: parsed.data.releaseDate || null,
          coverImage: parsed.data.coverImage || null,
          isDemoData: false,
        })
        .returning();

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        userId: req.authUser!.id,
        action: 'series.created',
        resourceType: 'series',
        resourceId: created.id,
        details: { title: created.title },
        ipAddress: req.ip,
      });

      return res.status(201).json({ series: created });
    } catch (error) {
      console.error('Create series error:', error);
      return res.status(500).json({ error: 'Unable to create series.' });
    }
  });

  router.get('/series/:id', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    const seriesId = Number(req.params.id);
    if (!Number.isInteger(seriesId) || seriesId <= 0) {
      return res.status(400).json({ error: 'Invalid series ID.' });
    }
    try {
      const [found] = await db
        .select()
        .from(series)
        .where(and(eq(series.id, seriesId), eq(series.workspaceId, req.workspace!.id)))
        .limit(1);
      if (!found) {
        return res.status(404).json({ error: 'Series not found in this workspace.' });
      }

      const epList = await db
        .select()
        .from(episodes)
        .where(and(eq(episodes.seriesId, seriesId), eq(episodes.workspaceId, req.workspace!.id)))
        .orderBy(episodes.episodeNumber);

      const epScripts = await db
        .select({ episodeId: scripts.episodeId, fileName: scripts.fileName, wordCount: scripts.wordCount })
        .from(scripts)
        .where(eq(scripts.workspaceId, req.workspace!.id));

      const epAnalyses = await db
        .select({ episodeId: aiScriptAnalyses.episodeId, id: aiScriptAnalyses.id })
        .from(aiScriptAnalyses)
        .where(eq(aiScriptAnalyses.workspaceId, req.workspace!.id));

      const metrics = await buildEpisodeMetricSummaries(
        req.workspace!.id,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        { seriesId }
      );
      const metricsMap = new Map(metrics.map((m) => [m.episodeId, m]));
      const scriptMap = new Map(epScripts.map((s) => [s.episodeId, s]));
      const analysisSet = new Set(epAnalyses.map((a) => a.episodeId));

      const intelligence = generateRetentionIntelligence(
        metrics,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold
      );

      return res.json({
        series: found,
        stats: intelligence.seriesStats,
        insights: intelligence.insights,
        episodes: epList.map((ep) => ({
          ...ep,
          analytics: metricsMap.get(ep.id) ?? null,
          script: scriptMap.get(ep.id) ?? null,
          hasAiAnalysis: analysisSet.has(ep.id),
        })),
      });
    } catch (error) {
      console.error('Get series detail error:', error);
      return res.status(500).json({ error: 'Unable to fetch series details.' });
    }
  });

  router.put('/series/:id', requireAuth, requireWorkspace(ADMIN_ROLES), async (req: AuthedRequest, res) => {
    const seriesId = Number(req.params.id);
    const parsed = seriesBodySchema.partial().safeParse(req.body);
    if (!Number.isInteger(seriesId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid series update request.' });
    }
    try {
      const [updated] = await db
        .update(series)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(series.id, seriesId), eq(series.workspaceId, req.workspace!.id)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Series not found.' });
      return res.json({ series: updated });
    } catch (error) {
      console.error('Update series error:', error);
      return res.status(500).json({ error: 'Unable to update series.' });
    }
  });

  router.delete('/series/:id', requireAuth, requireWorkspace(ADMIN_ROLES), async (req: AuthedRequest, res) => {
    const seriesId = Number(req.params.id);
    if (!Number.isInteger(seriesId)) {
      return res.status(400).json({ error: 'Invalid series ID.' });
    }
    try {
      const [deleted] = await db
        .delete(series)
        .where(and(eq(series.id, seriesId), eq(series.workspaceId, req.workspace!.id)))
        .returning();
      if (!deleted) return res.status(404).json({ error: 'Series not found.' });

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        userId: req.authUser!.id,
        action: 'series.deleted',
        resourceType: 'series',
        resourceId: seriesId,
        details: { title: deleted.title },
        ipAddress: req.ip,
      });

      return res.json({ deleted: true, id: seriesId });
    } catch (error) {
      console.error('Delete series error:', error);
      return res.status(500).json({ error: 'Unable to delete series.' });
    }
  });

  // ==========================================================================
  // EPISODE MANAGEMENT
  // ==========================================================================
  const episodeBodySchema = z.object({
    episodeNumber: z.coerce.number().int().min(1).max(1000),
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(1000).default(''),
    durationSeconds: z.coerce.number().int().min(10).max(7200).default(120),
    releaseDate: z.string().trim().max(30).optional().nullable(),
    openingHook: z.string().trim().max(600).default(''),
    mainConflict: z.string().trim().max(600).default(''),
    emotionalTurningPoint: z.string().trim().max(600).default(''),
    reveal: z.string().trim().max(600).default(''),
    cliffhanger: z.string().trim().max(600).default(''),
    endingType: z.string().trim().max(80).default('Cliffhanger'),
  });

  router.get('/series/:id/episodes', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    const seriesId = Number(req.params.id);
    if (!Number.isInteger(seriesId)) return res.status(400).json({ error: 'Invalid series ID.' });
    try {
      const epList = await db
        .select()
        .from(episodes)
        .where(and(eq(episodes.seriesId, seriesId), eq(episodes.workspaceId, req.workspace!.id)))
        .orderBy(episodes.episodeNumber);
      return res.json({ episodes: epList });
    } catch (error) {
      console.error('List episodes error:', error);
      return res.status(500).json({ error: 'Unable to fetch episodes.' });
    }
  });

  router.post('/series/:id/episodes', requireAuth, requireWorkspace(WRITER_ROLES), async (req: AuthedRequest, res) => {
    const seriesId = Number(req.params.id);
    const parsed = episodeBodySchema.safeParse(req.body);
    if (!Number.isInteger(seriesId) || !parsed.success) {
      return res.status(400).json({ error: parsed.error?.issues[0]?.message || 'Invalid episode data.' });
    }
    try {
      const [sr] = await db
        .select()
        .from(series)
        .where(and(eq(series.id, seriesId), eq(series.workspaceId, req.workspace!.id)))
        .limit(1);
      if (!sr) return res.status(404).json({ error: 'Series not found in this workspace.' });

      const [created] = await db
        .insert(episodes)
        .values({
          workspaceId: req.workspace!.id,
          seriesId,
          ...parsed.data,
          releaseDate: parsed.data.releaseDate || null,
        })
        .returning();

      return res.status(201).json({ episode: created });
    } catch (error: any) {
      if (error?.code === '23505') {
        return res.status(409).json({ error: `Episode ${parsed.data.episodeNumber} already exists in this series.` });
      }
      console.error('Create episode error:', error);
      return res.status(500).json({ error: 'Unable to create episode.' });
    }
  });

  router.get('/episodes/:id', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    const epId = Number(req.params.id);
    if (!Number.isInteger(epId)) return res.status(400).json({ error: 'Invalid episode ID.' });
    try {
      const [ep] = await db
        .select()
        .from(episodes)
        .where(and(eq(episodes.id, epId), eq(episodes.workspaceId, req.workspace!.id)))
        .limit(1);
      if (!ep) return res.status(404).json({ error: 'Episode not found.' });

      const [sr] = await db.select().from(series).where(eq(series.id, ep.seriesId)).limit(1);
      const metrics = await buildEpisodeMetricSummaries(
        req.workspace!.id,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        { episodeIds: [epId] }
      );
      const epScripts = await db
        .select()
        .from(scripts)
        .where(and(eq(scripts.episodeId, epId), eq(scripts.workspaceId, req.workspace!.id)))
        .orderBy(desc(scripts.createdAt));

      const epAnalyses = await db
        .select()
        .from(aiScriptAnalyses)
        .where(and(eq(aiScriptAnalyses.episodeId, epId), eq(aiScriptAnalyses.workspaceId, req.workspace!.id)))
        .orderBy(desc(aiScriptAnalyses.createdAt))
        .limit(1);

      const epInsights = await db
        .select()
        .from(aiInsights)
        .where(and(eq(aiInsights.episodeId, epId), eq(aiInsights.workspaceId, req.workspace!.id)))
        .orderBy(desc(aiInsights.createdAt));

      return res.json({
        episode: ep,
        series: sr ?? null,
        analytics: metrics[0] ?? null,
        script: epScripts[0] ?? null,
        aiAnalysis: epAnalyses[0] ?? null,
        combinedInsights: epInsights,
      });
    } catch (error) {
      console.error('Episode detail error:', error);
      return res.status(500).json({ error: 'Unable to load episode intelligence.' });
    }
  });

  router.put('/episodes/:id', requireAuth, requireWorkspace(WRITER_ROLES), async (req: AuthedRequest, res) => {
    const epId = Number(req.params.id);
    const parsed = episodeBodySchema.partial().safeParse(req.body);
    if (!Number.isInteger(epId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid episode update payload.' });
    }
    try {
      const [updated] = await db
        .update(episodes)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(episodes.id, epId), eq(episodes.workspaceId, req.workspace!.id)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Episode not found.' });
      return res.json({ episode: updated });
    } catch (error) {
      console.error('Update episode error:', error);
      return res.status(500).json({ error: 'Unable to update episode.' });
    }
  });

  // ==========================================================================
  // ANALYTICS CSV VALIDATION, IMPORT, EXPORT & RETENTION INTELLIGENCE
  // ==========================================================================
  router.post(
    '/analytics/validate-csv',
    requireAuth,
    requireWorkspace(ANALYST_ROLES),
    uploadCsv.single('file'),
    async (req: AuthedRequest, res) => {
      try {
        const csvText = req.file
          ? req.file.buffer.toString('utf8')
          : typeof req.body?.csvText === 'string'
            ? req.body.csvText
            : '';

        if (!csvText.trim()) {
          return res.status(400).json({ error: 'No CSV content provided.' });
        }

        let customMapping: Record<string, string | null> | undefined;
        if (req.body?.mapping) {
          customMapping =
            typeof req.body.mapping === 'string' ? JSON.parse(req.body.mapping) : req.body.mapping;
        }

        const report = validateAnalyticsCsv(csvText, customMapping);
        return res.json({
          fileName: req.file?.originalname || req.body?.fileName || 'uploaded_analytics.csv',
          ...report,
          previewRows: report.validRows.slice(0, 25),
        });
      } catch (error) {
        console.error('CSV validation error:', error);
        return res.status(400).json({ error: 'Unable to parse CSV file. Verify UTF-8 CSV formatting.' });
      }
    }
  );

  router.post(
    '/analytics/import',
    requireAuth,
    requireWorkspace(ANALYST_ROLES),
    uploadCsv.single('file'),
    async (req: AuthedRequest, res) => {
      try {
        const seriesId = Number(req.body?.seriesId);
        if (!Number.isInteger(seriesId) || seriesId <= 0) {
          return res.status(400).json({ error: 'Please select a target series before importing analytics.' });
        }

        const [targetSeries] = await db
          .select()
          .from(series)
          .where(and(eq(series.id, seriesId), eq(series.workspaceId, req.workspace!.id)))
          .limit(1);
        if (!targetSeries) {
          return res.status(404).json({ error: 'Target series not found in this workspace.' });
        }

        const csvText = req.file
          ? req.file.buffer.toString('utf8')
          : typeof req.body?.csvText === 'string'
            ? req.body.csvText
            : '';
        if (!csvText.trim()) {
          return res.status(400).json({ error: 'No CSV content provided.' });
        }

        const customMapping = req.body?.mapping
          ? typeof req.body.mapping === 'string'
            ? JSON.parse(req.body.mapping)
            : req.body.mapping
          : undefined;

        const report = validateAnalyticsCsv(csvText, customMapping);
        if (report.missingMandatoryColumns.length > 0) {
          return res.status(400).json({
            error: `Missing mandatory columns: ${report.missingMandatoryColumns.join(', ')}`,
            validation: report,
          });
        }
        if (report.errors.length > 0 && req.body?.allowPartial !== 'true' && req.body?.allowPartial !== true) {
          return res.status(400).json({
            error: `Import blocked: ${report.errors.length} validation error(s) found. Resolve errors or explicitly confirm valid-rows-only import.`,
            validation: report,
          });
        }
        if (report.validRows.length === 0) {
          return res.status(400).json({ error: 'No valid rows available to import.', validation: report });
        }

        const fileName = req.file?.originalname || req.body?.fileName || 'analytics_import.csv';
        const [importRecord] = await db
          .insert(analyticsImports)
          .values({
            workspaceId: req.workspace!.id,
            seriesId,
            fileName,
            rowCount: report.totalRows,
            validRows: report.validRows.length,
            errorRows: report.errors.length,
            status: 'completed',
            isDemoData: false,
            uploadedByUserId: req.authUser!.id,
          })
          .returning();

        for (const row of report.validRows) {
          // Ensure episode exists
          const existingEp = await db
            .select()
            .from(episodes)
            .where(
              and(
                eq(episodes.workspaceId, req.workspace!.id),
                eq(episodes.seriesId, seriesId),
                eq(episodes.episodeNumber, row.episodeNumber)
              )
            )
            .limit(1);

          let episodeId: number;
          if (existingEp.length > 0) {
            episodeId = existingEp[0].id;
          } else {
            const [newEp] = await db
              .insert(episodes)
              .values({
                workspaceId: req.workspace!.id,
                seriesId,
                episodeNumber: row.episodeNumber,
                title: row.episodeTitle,
                durationSeconds: Math.round(row.episodeDurationSeconds ?? 120),
                releaseDate: row.date,
              })
              .returning();
            episodeId = newEp.id;
          }

          // Upsert episode analytics for (episodeId, date)
          const [eaRow] = await db
            .insert(episodeAnalytics)
            .values({
              workspaceId: req.workspace!.id,
              seriesId,
              episodeId,
              importId: importRecord.id,
              date: row.date,
              views: row.views,
              uniqueViewers: row.uniqueViewers,
              averageWatchDurationSeconds: row.averageWatchDurationSeconds,
              episodeDurationSeconds: row.episodeDurationSeconds,
              completionRate: row.completionRate,
              rewatchRate: null,
              nextEpisodeContinuationRate: row.nextEpisodeContinuationRate,
              paywallViews: row.paywallViews,
              paidConversions: row.paidConversions,
              revenue: row.revenue,
              isDemoData: false,
            })
            .onConflictDoUpdate({
              target: [episodeAnalytics.episodeId, episodeAnalytics.date],
              set: {
                importId: importRecord.id,
                views: row.views,
                uniqueViewers: row.uniqueViewers,
                averageWatchDurationSeconds: row.averageWatchDurationSeconds,
                episodeDurationSeconds: row.episodeDurationSeconds,
                completionRate: row.completionRate,
                nextEpisodeContinuationRate: row.nextEpisodeContinuationRate,
                paywallViews: row.paywallViews,
                paidConversions: row.paidConversions,
                revenue: row.revenue,
                isDemoData: false,
                updatedAt: new Date(),
              },
            })
            .returning();

          // Replace retention points for this episodeAnalytics row strictly from supplied values
          await db.delete(retentionPoints).where(eq(retentionPoints.episodeAnalyticsId, eaRow.id));

          const dur = row.episodeDurationSeconds ?? 120;
          const suppliedPoints: Array<{
            label: string;
            pos: number;
            ts: number | null;
            val: number;
            order: number;
          }> = [];

          const hasAnyRetention =
            row.retention10s !== null ||
            row.retention25 !== null ||
            row.retention50 !== null ||
            row.retention75 !== null ||
            row.retention100 !== null;

          if (hasAnyRetention) {
            suppliedPoints.push({ label: '0s', pos: 0, ts: 0, val: 100, order: 0 });
            if (row.retention10s !== null) {
              suppliedPoints.push({ label: '10s', pos: 8, ts: 10, val: row.retention10s, order: 1 });
            }
            if (row.retention25 !== null) {
              suppliedPoints.push({ label: '25%', pos: 25, ts: Math.round(dur * 0.25), val: row.retention25, order: 2 });
            }
            if (row.retention50 !== null) {
              suppliedPoints.push({ label: '50%', pos: 50, ts: Math.round(dur * 0.5), val: row.retention50, order: 3 });
            }
            if (row.retention75 !== null) {
              suppliedPoints.push({ label: '75%', pos: 75, ts: Math.round(dur * 0.75), val: row.retention75, order: 4 });
            }
            if (row.retention100 !== null) {
              suppliedPoints.push({ label: '100%', pos: 100, ts: dur, val: row.retention100, order: 5 });
            }

            await db.insert(retentionPoints).values(
              suppliedPoints.map((p) => ({
                workspaceId: req.workspace!.id,
                episodeAnalyticsId: eaRow.id,
                episodeId,
                label: p.label,
                positionPercent: p.pos,
                timestampSeconds: p.ts,
                retentionPercent: p.val,
                sortOrder: p.order,
              }))
            );
          }
        }

        await recordAuditLog({
          workspaceId: req.workspace!.id,
          userId: req.authUser!.id,
          action: 'analytics.imported',
          resourceType: 'analytics_import',
          resourceId: importRecord.id,
          details: { fileName, validRows: report.validRows.length, errorRows: report.errors.length },
          ipAddress: req.ip,
        });

        await db.insert(notifications).values({
          workspaceId: req.workspace!.id,
          userId: req.authUser!.id,
          title: `Analytics imported for ${targetSeries.title}`,
          message: `Imported ${report.validRows.length} validated rows from ${fileName}.`,
          category: 'analytics',
        });

        return res.status(201).json({
          importId: importRecord.id,
          importedRows: report.validRows.length,
          skippedErrorRows: report.errors.length,
          seriesId,
        });
      } catch (error) {
        console.error('CSV import error:', error);
        return res.status(500).json({ error: 'Unable to import analytics CSV.' });
      }
    }
  );

  router.get('/analytics/series/:id', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    const seriesId = Number(req.params.id);
    if (!Number.isInteger(seriesId)) return res.status(400).json({ error: 'Invalid series ID.' });
    try {
      const summaries = await buildEpisodeMetricSummaries(
        req.workspace!.id,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        { seriesId }
      );
      const intelligence = generateRetentionIntelligence(
        summaries,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold
      );
      return res.json({
        seriesId,
        thresholds: {
          strong: req.workspace!.retentionStrongThreshold,
          weak: req.workspace!.retentionWeakThreshold,
        },
        episodes: summaries,
        ...intelligence,
      });
    } catch (error) {
      console.error('Series analytics error:', error);
      return res.status(500).json({ error: 'Unable to compute series retention intelligence.' });
    }
  });

  router.get('/analytics/episode/:id', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    const epId = Number(req.params.id);
    if (!Number.isInteger(epId)) return res.status(400).json({ error: 'Invalid episode ID.' });
    try {
      const summaries = await buildEpisodeMetricSummaries(
        req.workspace!.id,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        { episodeIds: [epId] }
      );
      if (summaries.length === 0) {
        return res.status(404).json({ error: 'No analytics records found for this episode.' });
      }
      return res.json({ episodeAnalytics: summaries[0] });
    } catch (error) {
      console.error('Episode analytics error:', error);
      return res.status(500).json({ error: 'Unable to fetch episode analytics.' });
    }
  });

  router.get('/analytics/retention/:id', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    const ids = String(req.params.id)
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (ids.length === 0) return res.status(400).json({ error: 'Provide one or more valid episode IDs.' });
    try {
      const summaries = await buildEpisodeMetricSummaries(
        req.workspace!.id,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        { episodeIds: ids }
      );
      return res.json({ episodes: summaries });
    } catch (error) {
      console.error('Retention curve error:', error);
      return res.status(500).json({ error: 'Unable to load retention curves.' });
    }
  });

  router.get('/analytics/sample-csv', (_req, res) => {
    const sample = [
      'series_id,episode_number,episode_title,date,views,unique_viewers,average_watch_duration_seconds,episode_duration_seconds,completion_rate,retention_10_seconds,retention_25_percent,retention_50_percent,retention_75_percent,retention_100_percent,next_episode_continuation_rate,paywall_views,paid_conversions,revenue',
      'S1,1,Pilot Opening,2026-11-01,85000,76200,96,120,74.2,93.8,87.4,81.5,77.6,74.2,82.0,,,',
      'S1,2,The Hidden Key,2026-11-02,71400,64100,82,122,61.5,89.2,78.5,69.4,64.8,61.5,71.8,31200,2652,5277.48',
      'S1,3,Broken Signal,2026-11-03,63200,57800,64,125,44.8,88.1,76.0,56.2,49.1,44.8,56.4,28400,1363,2712.37',
    ].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="storypulse_sample_analytics.csv"');
    res.send(sample);
  });

  router.get('/analytics/export-csv', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const seriesId = req.query.seriesId && /^\d+$/.test(String(req.query.seriesId))
        ? Number(req.query.seriesId)
        : undefined;
      const summaries = await buildEpisodeMetricSummaries(
        req.workspace!.id,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        { seriesId }
      );
      const header =
        'series_title,episode_number,episode_title,date,views,unique_viewers,avg_watch_seconds,duration_seconds,completion_rate,retention_10s,retention_25,retention_50,retention_75,retention_100,next_episode_continuation_rate,paywall_views,paid_conversions,paywall_conversion_rate,revenue,data_source';
      const rows = summaries.map((s) => {
        const pt = (lbl: string) => s.retentionPoints.find((p) => p.label === lbl)?.retentionPercent ?? '';
        const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        return [
          esc(s.seriesTitle),
          s.episodeNumber,
          esc(s.episodeTitle),
          s.date,
          s.views,
          s.uniqueViewers ?? '',
          s.averageWatchDurationSeconds ?? '',
          s.episodeDurationSeconds ?? '',
          s.completionRate ?? '',
          pt('10s'),
          pt('25%'),
          pt('50%'),
          pt('75%'),
          pt('100%'),
          s.nextEpisodeContinuationRate ?? '',
          s.paywallViews ?? '',
          s.paidConversions ?? '',
          s.paywallConversionRate ?? '',
          s.revenue ?? '',
          s.isDemoData ? 'Simulated Demo Data' : 'Imported Studio Data',
        ].join(',');
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="storypulse_analytics_export.csv"');
      res.send([header, ...rows].join('\n'));
    } catch (error) {
      console.error('Export CSV error:', error);
      return res.status(500).json({ error: 'Unable to export analytics CSV.' });
    }
  });

  // ==========================================================================
  // STORY AI — SCRIPT UPLOAD & GEMINI ANALYSIS
  // ==========================================================================
  router.post(
    '/scripts/upload',
    requireAuth,
    requireWorkspace(WRITER_ROLES),
    uploadScript.single('file'),
    async (req: AuthedRequest, res) => {
      try {
        const episodeId = Number(req.body?.episodeId);
        if (!Number.isInteger(episodeId) || episodeId <= 0) {
          return res.status(400).json({ error: 'Please select a valid episode for this script.' });
        }

        const [ep] = await db
          .select()
          .from(episodes)
          .where(and(eq(episodes.id, episodeId), eq(episodes.workspaceId, req.workspace!.id)))
          .limit(1);
        if (!ep) return res.status(404).json({ error: 'Episode not found in this workspace.' });

        let fileName = 'pasted_script.txt';
        let fileType: 'txt' | 'pdf' | 'docx' = 'txt';
        let fileSizeBytes = 0;
        let extractedText = '';
        let wordCount = 0;

        if (req.file) {
          fileName = req.file.originalname;
          fileSizeBytes = req.file.size;
          const parsed = await extractScriptTextFromBuffer(req.file.buffer, req.file.originalname);
          fileType = parsed.fileType;
          extractedText = parsed.text;
          wordCount = parsed.wordCount;
        } else if (typeof req.body?.scriptText === 'string' && req.body.scriptText.trim().length >= 20) {
          fileName = typeof req.body?.fileName === 'string' && req.body.fileName.trim()
            ? req.body.fileName.trim()
            : `episode_${ep.episodeNumber}_script.txt`;
          extractedText = req.body.scriptText.trim();
          fileSizeBytes = Buffer.byteLength(extractedText, 'utf8');
          wordCount = extractedText.split(/\s+/).filter(Boolean).length;
        } else {
          return res.status(400).json({
            error: 'Upload a TXT, PDF, or DOCX screenplay file or paste at least 20 characters of script text.',
          });
        }

        const [saved] = await db
          .insert(scripts)
          .values({
            workspaceId: req.workspace!.id,
            episodeId,
            fileName,
            fileType,
            fileSizeBytes,
            extractedText,
            wordCount,
            uploadedByUserId: req.authUser!.id,
          })
          .returning();

        await recordAuditLog({
          workspaceId: req.workspace!.id,
          userId: req.authUser!.id,
          action: 'script.uploaded',
          resourceType: 'script',
          resourceId: saved.id,
          details: { episodeId, fileName, fileType, wordCount },
          ipAddress: req.ip,
        });

        return res.status(201).json({ script: saved });
      } catch (error: any) {
        console.error('Script upload error:', error);
        return res.status(400).json({ error: error?.message || 'Unable to process script upload.' });
      }
    }
  );

  router.post(
    '/ai/analyse-script',
    requireAuth,
    requireWorkspace(WRITER_ROLES),
    aiRateLimit,
    async (req: AuthedRequest, res) => {
      try {
        const episodeId = Number(req.body?.episodeId);
        if (!Number.isInteger(episodeId) || episodeId <= 0) {
          return res.status(400).json({ error: 'Valid episodeId is required.' });
        }

        const [ep] = await db
          .select()
          .from(episodes)
          .where(and(eq(episodes.id, episodeId), eq(episodes.workspaceId, req.workspace!.id)))
          .limit(1);
        if (!ep) return res.status(404).json({ error: 'Episode not found in this workspace.' });

        const [sr] = await db.select().from(series).where(eq(series.id, ep.seriesId)).limit(1);

        let scriptText = typeof req.body?.scriptText === 'string' ? req.body.scriptText.trim() : '';
        let scriptId: number | null = null;

        if (!scriptText) {
          const [latestScript] = await db
            .select()
            .from(scripts)
            .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, req.workspace!.id)))
            .orderBy(desc(scripts.createdAt))
            .limit(1);
          if (!latestScript) {
            return res.status(400).json({
              error: 'No script uploaded for this episode yet. Upload a TXT, PDF, or DOCX screenplay first.',
            });
          }
          scriptText = latestScript.extractedText;
          scriptId = latestScript.id;
        } else {
          const [savedScript] = await db
            .insert(scripts)
            .values({
              workspaceId: req.workspace!.id,
              episodeId,
              fileName: `episode_${ep.episodeNumber}_inline.txt`,
              fileType: 'txt',
              fileSizeBytes: Buffer.byteLength(scriptText, 'utf8'),
              extractedText: scriptText,
              wordCount: scriptText.split(/\s+/).filter(Boolean).length,
              uploadedByUserId: req.authUser!.id,
            })
            .returning();
          scriptId = savedScript.id;
        }

        const { model, analysis } = await analyzeScriptWithGemini({
          seriesTitle: sr?.title || 'Untitled Series',
          genre: sr?.genre || 'Microdrama',
          language: sr?.language || 'English',
          episodeNumber: ep.episodeNumber,
          episodeTitle: ep.title,
          scriptText,
        });

        const [stored] = await db
          .insert(aiScriptAnalyses)
          .values({
            workspaceId: req.workspace!.id,
            episodeId,
            scriptId,
            modelName: model,
            episodeSummary: analysis.episode_summary,
            openingHook: analysis.opening_hook,
            conflict: analysis.conflict,
            emotionalEngagement: analysis.emotional_engagement,
            pacing: analysis.pacing,
            cliffhanger: analysis.cliffhanger,
            episodeStructure: analysis.episode_structure,
            strengths: analysis.strengths,
            weaknesses: analysis.weaknesses,
            suggestedExperiments: analysis.suggested_experiments,
            createdByUserId: req.authUser!.id,
          })
          .returning();

        // Increment subscription AI usage counter
        const [sub] = await db
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.workspaceId, req.workspace!.id))
          .limit(1);
        if (sub) {
          await db
            .update(subscriptions)
            .set({ aiAnalysesUsed: sub.aiAnalysesUsed + 1, updatedAt: new Date() })
            .where(eq(subscriptions.id, sub.id));
        }

        await recordAuditLog({
          workspaceId: req.workspace!.id,
          userId: req.authUser!.id,
          action: 'ai.script_analyzed',
          resourceType: 'ai_script_analysis',
          resourceId: stored.id,
          details: { episodeId, model },
          ipAddress: req.ip,
        });

        return res.status(201).json({
          analysis: stored,
          editorialDisclaimer:
            'All scores are AI-generated editorial assessments based on the supplied script text, not objective audience measurements.',
        });
      } catch (error: any) {
        console.error('Gemini script analysis error:', error);
        return res.status(502).json({
          error: error?.message || 'AI script analysis failed. Check server Gemini configuration and retry.',
        });
      }
    }
  );

  router.get('/ai/analysis/:episodeId', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    const episodeId = Number(req.params.episodeId);
    if (!Number.isInteger(episodeId)) return res.status(400).json({ error: 'Invalid episodeId.' });
    try {
      const [latestAnalysis] = await db
        .select()
        .from(aiScriptAnalyses)
        .where(and(eq(aiScriptAnalyses.episodeId, episodeId), eq(aiScriptAnalyses.workspaceId, req.workspace!.id)))
        .orderBy(desc(aiScriptAnalyses.createdAt))
        .limit(1);

      const [latestScript] = await db
        .select()
        .from(scripts)
        .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, req.workspace!.id)))
        .orderBy(desc(scripts.createdAt))
        .limit(1);

      const insightsList = await db
        .select()
        .from(aiInsights)
        .where(and(eq(aiInsights.episodeId, episodeId), eq(aiInsights.workspaceId, req.workspace!.id)))
        .orderBy(desc(aiInsights.createdAt));

      return res.json({
        script: latestScript ?? null,
        analysis: latestAnalysis ?? null,
        combinedInsights: insightsList,
      });
    } catch (error) {
      console.error('Get AI analysis error:', error);
      return res.status(500).json({ error: 'Unable to fetch script analysis.' });
    }
  });

  router.post(
    '/ai/generate-insights',
    requireAuth,
    requireWorkspace(CREATOR_ROLES),
    aiRateLimit,
    async (req: AuthedRequest, res) => {
      try {
        const episodeId = Number(req.body?.episodeId);
        if (!Number.isInteger(episodeId) || episodeId <= 0) {
          return res.status(400).json({ error: 'Valid episodeId is required.' });
        }

        const summaries = await buildEpisodeMetricSummaries(
          req.workspace!.id,
          req.workspace!.retentionStrongThreshold,
          req.workspace!.retentionWeakThreshold,
          { episodeIds: [episodeId] }
        );
        if (summaries.length === 0) {
          return res.status(400).json({
            error: 'No audience analytics exist for this episode yet. Import analytics CSV first.',
          });
        }

        const [latestAnalysis] = await db
          .select()
          .from(aiScriptAnalyses)
          .where(and(eq(aiScriptAnalyses.episodeId, episodeId), eq(aiScriptAnalyses.workspaceId, req.workspace!.id)))
          .orderBy(desc(aiScriptAnalyses.createdAt))
          .limit(1);
        if (!latestAnalysis) {
          return res.status(400).json({
            error: 'Run Story AI script analysis on this episode before generating combined insights.',
          });
        }

        const scriptAnalysis: ScriptAnalysisResult = {
          episode_summary: latestAnalysis.episodeSummary,
          opening_hook: latestAnalysis.openingHook as ScriptAnalysisResult['opening_hook'],
          conflict: latestAnalysis.conflict as ScriptAnalysisResult['conflict'],
          emotional_engagement: latestAnalysis.emotionalEngagement as ScriptAnalysisResult['emotional_engagement'],
          pacing: latestAnalysis.pacing as ScriptAnalysisResult['pacing'],
          cliffhanger: latestAnalysis.cliffhanger as ScriptAnalysisResult['cliffhanger'],
          episode_structure: latestAnalysis.episodeStructure as ScriptAnalysisResult['episode_structure'],
          strengths: latestAnalysis.strengths as string[],
          weaknesses: latestAnalysis.weaknesses as string[],
          suggested_experiments: latestAnalysis.suggestedExperiments as string[],
        };

        const generated = await generateCombinedIntelligenceWithGemini({
          seriesTitle: summaries[0].seriesTitle || 'Series',
          episode: summaries[0],
          scriptAnalysis,
        });

        await db
          .delete(aiInsights)
          .where(and(eq(aiInsights.episodeId, episodeId), eq(aiInsights.workspaceId, req.workspace!.id)));

        const inserted = await db
          .insert(aiInsights)
          .values(
            generated.map((item) => ({
              workspaceId: req.workspace!.id,
              seriesId: summaries[0].seriesId,
              episodeId,
              insightCategory: 'correlation',
              title: item.title,
              measuredEvidence: item.measured_evidence,
              scriptEvidence: item.script_evidence,
              combinedInterpretation: item.combined_interpretation,
              confidenceLevel: item.confidence_level,
              suggestedExperiment: item.suggested_experiment,
            }))
          )
          .returning();

        return res.status(201).json({
          insights: inserted,
          methodologyNote:
            'Combined insights represent observational correlations and creative hypotheses to test—not proven causation.',
        });
      } catch (error: any) {
        console.error('Combined insights generation error:', error);
        return res.status(502).json({
          error: error?.message || 'Unable to generate combined script and audience insights.',
        });
      }
    }
  );

  router.get('/ai/insights', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const seriesId = req.query.seriesId && /^\d+$/.test(String(req.query.seriesId))
        ? Number(req.query.seriesId)
        : undefined;
      const rows = await db
        .select({
          insight: aiInsights,
          episodeNumber: episodes.episodeNumber,
          episodeTitle: episodes.title,
          seriesTitle: series.title,
        })
        .from(aiInsights)
        .leftJoin(episodes, eq(aiInsights.episodeId, episodes.id))
        .leftJoin(series, eq(aiInsights.seriesId, series.id))
        .where(
          seriesId
            ? and(eq(aiInsights.workspaceId, req.workspace!.id), eq(aiInsights.seriesId, seriesId))
            : eq(aiInsights.workspaceId, req.workspace!.id)
        )
        .orderBy(desc(aiInsights.createdAt));

      return res.json({
        insights: rows.map((r) => ({
          ...r.insight,
          episodeNumber: r.episodeNumber,
          episodeTitle: r.episodeTitle,
          seriesTitle: r.seriesTitle,
        })),
      });
    } catch (error) {
      console.error('Fetch AI insights error:', error);
      return res.status(500).json({ error: 'Unable to load combined insights.' });
    }
  });

  // ==========================================================================
  // EXPERIMENT LAB
  // ==========================================================================
  const experimentSchema = z.object({
    seriesId: z.coerce.number().int().positive(),
    episodeId: z.coerce.number().int().positive().optional().nullable(),
    name: z.string().trim().min(2).max(160),
    hypothesis: z.string().trim().min(5).max(1000),
    originalVersion: z.string().trim().min(2).max(1000),
    testVersion: z.string().trim().min(2).max(1000),
    primarySuccessMetric: z.string().trim().min(2).max(120).default('Completion Rate'),
    comparisonDesign: z
      .enum(['Before-and-After Observational Comparison', 'Randomized Controlled Split (External Platform)'])
      .default('Before-and-After Observational Comparison'),
    startDate: z.string().trim().max(30).optional().nullable(),
    endDate: z.string().trim().max(30).optional().nullable(),
    status: z.enum(['Draft', 'Planned', 'Running', 'Completed', 'Archived']).default('Draft'),
    notes: z.string().trim().max(1500).default(''),
  });

  router.get('/experiments', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const wsId = req.workspace!.id;
      const rows = await db
        .select({
          exp: experiments,
          seriesTitle: series.title,
          episodeNumber: episodes.episodeNumber,
          episodeTitle: episodes.title,
        })
        .from(experiments)
        .innerJoin(series, eq(experiments.seriesId, series.id))
        .leftJoin(episodes, eq(experiments.episodeId, episodes.id))
        .where(eq(experiments.workspaceId, wsId))
        .orderBy(desc(experiments.createdAt));

      const results = await db
        .select()
        .from(experimentResults)
        .where(eq(experimentResults.workspaceId, wsId))
        .orderBy(desc(experimentResults.recordedAt));

      const resultsByExp = new Map<number, typeof results>();
      for (const r of results) {
        const list = resultsByExp.get(r.experimentId) ?? [];
        list.push(r);
        resultsByExp.set(r.experimentId, list);
      }

      return res.json({
        experiments: rows.map((r) => ({
          ...r.exp,
          seriesTitle: r.seriesTitle,
          episodeNumber: r.episodeNumber,
          episodeTitle: r.episodeTitle,
          results: resultsByExp.get(r.exp.id) ?? [],
        })),
      });
    } catch (error) {
      console.error('List experiments error:', error);
      return res.status(500).json({ error: 'Unable to fetch experiments.' });
    }
  });

  router.post('/experiments', requireAuth, requireWorkspace(CREATOR_ROLES), async (req: AuthedRequest, res) => {
    const parsed = experimentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid experiment details.' });
    }
    try {
      const [sr] = await db
        .select()
        .from(series)
        .where(and(eq(series.id, parsed.data.seriesId), eq(series.workspaceId, req.workspace!.id)))
        .limit(1);
      if (!sr) return res.status(404).json({ error: 'Selected series not found in this workspace.' });

      const [created] = await db
        .insert(experiments)
        .values({
          workspaceId: req.workspace!.id,
          ...parsed.data,
          episodeId: parsed.data.episodeId || null,
          startDate: parsed.data.startDate || null,
          endDate: parsed.data.endDate || null,
          createdByUserId: req.authUser!.id,
        })
        .returning();

      return res.status(201).json({ experiment: created });
    } catch (error) {
      console.error('Create experiment error:', error);
      return res.status(500).json({ error: 'Unable to create experiment.' });
    }
  });

  router.put('/experiments/:id', requireAuth, requireWorkspace(CREATOR_ROLES), async (req: AuthedRequest, res) => {
    const expId = Number(req.params.id);
    const parsed = experimentSchema.partial().safeParse(req.body);
    if (!Number.isInteger(expId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid experiment update payload.' });
    }
    try {
      const [updated] = await db
        .update(experiments)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(experiments.id, expId), eq(experiments.workspaceId, req.workspace!.id)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Experiment not found.' });
      return res.json({ experiment: updated });
    } catch (error) {
      console.error('Update experiment error:', error);
      return res.status(500).json({ error: 'Unable to update experiment.' });
    }
  });

  router.post(
    '/experiments/:id/results',
    requireAuth,
    requireWorkspace(ANALYST_ROLES),
    async (req: AuthedRequest, res) => {
      const expId = Number(req.params.id);
      const schema = z.object({
        metricName: z.string().trim().min(2).max(120),
        baselineValue: z.coerce.number(),
        testValue: z.coerce.number(),
        sampleSizeBaseline: z.coerce.number().int().min(1).optional().nullable(),
        sampleSizeTest: z.coerce.number().int().min(1).optional().nullable(),
        notes: z.string().trim().max(500).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!Number.isInteger(expId) || !parsed.success) {
        return res.status(400).json({ error: 'Invalid experiment result values.' });
      }
      try {
        const [exp] = await db
          .select()
          .from(experiments)
          .where(and(eq(experiments.id, expId), eq(experiments.workspaceId, req.workspace!.id)))
          .limit(1);
        if (!exp) return res.status(404).json({ error: 'Experiment not found.' });

        const deltaAbsolute = Math.round((parsed.data.testValue - parsed.data.baselineValue) * 100) / 100;
        const [saved] = await db
          .insert(experimentResults)
          .values({
            workspaceId: req.workspace!.id,
            experimentId: expId,
            metricName: parsed.data.metricName,
            baselineValue: parsed.data.baselineValue,
            testValue: parsed.data.testValue,
            deltaAbsolute,
            sampleSizeBaseline: parsed.data.sampleSizeBaseline ?? null,
            sampleSizeTest: parsed.data.sampleSizeTest ?? null,
            notes: parsed.data.notes,
          })
          .returning();

        return res.status(201).json({ result: saved });
      } catch (error) {
        console.error('Log experiment result error:', error);
        return res.status(500).json({ error: 'Unable to log experiment result.' });
      }
    }
  );

  // ==========================================================================
  // REPORTS
  // ==========================================================================
  router.get('/reports', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(reports)
        .where(eq(reports.workspaceId, req.workspace!.id))
        .orderBy(desc(reports.createdAt));
      return res.json({ reports: rows });
    } catch (error) {
      console.error('List reports error:', error);
      return res.status(500).json({ error: 'Unable to load reports.' });
    }
  });

  router.post('/reports/generate', requireAuth, requireWorkspace(ANALYST_ROLES), async (req: AuthedRequest, res) => {
    const schema = z.object({
      reportType: z.enum([
        'Series Performance Report',
        'Episode Retention Report',
        'Drop-off Analysis Report',
        'Script Intelligence Report',
        'Experiment Results Report',
        'Executive Summary',
      ]),
      seriesId: z.coerce.number().int().positive().optional().nullable(),
      episodeId: z.coerce.number().int().positive().optional().nullable(),
      dateRangeLabel: z.string().trim().max(80).default('All Available Dates'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid report generation parameters.' });
    }
    try {
      const wsId = req.workspace!.id;
      const targetSeries = parsed.data.seriesId
        ? (
            await db
              .select()
              .from(series)
              .where(and(eq(series.id, parsed.data.seriesId), eq(series.workspaceId, wsId)))
              .limit(1)
          )[0]
        : null;

      const summaries = await buildEpisodeMetricSummaries(
        wsId,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        {
          seriesId: parsed.data.seriesId ?? undefined,
          episodeIds: parsed.data.episodeId ? [parsed.data.episodeId] : undefined,
        }
      );

      const { seriesStats, insights } = generateRetentionIntelligence(
        summaries,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold
      );

      const aiRecs = await db
        .select()
        .from(aiInsights)
        .where(
          parsed.data.seriesId
            ? and(eq(aiInsights.workspaceId, wsId), eq(aiInsights.seriesId, parsed.data.seriesId))
            : eq(aiInsights.workspaceId, wsId)
        )
        .orderBy(desc(aiInsights.createdAt))
        .limit(6);

      const expList = await db
        .select()
        .from(experiments)
        .where(eq(experiments.workspaceId, wsId))
        .limit(10);

      const title = `${targetSeries ? `${targetSeries.title} — ` : ''}${parsed.data.reportType}`;
      const payload = {
        studioName: req.workspace!.name,
        seriesTitle: targetSeries?.title ?? 'All Studio Series',
        reportType: parsed.data.reportType,
        dateRangeLabel: parsed.data.dateRangeLabel,
        generatedAt: new Date().toISOString(),
        dataSource: req.workspace!.isDemo ? 'Simulated Demo Dataset' : 'Imported Studio Analytics',
        kpis: {
          totalViews: seriesStats.totalViews,
          avgCompletionRate: seriesStats.meanCompletionRate,
          avgContinuationRate: seriesStats.meanContinuationRate,
          paywallConversionRate: seriesStats.overallPaywallConversionRate,
          totalRevenue: seriesStats.totalRevenue,
          episodesIncluded: summaries.length,
        },
        episodes: summaries.map((e) => ({
          episodeNumber: e.episodeNumber,
          episodeTitle: e.episodeTitle,
          views: e.views,
          completionRate: e.completionRate,
          continuationRate: e.nextEpisodeContinuationRate,
          paywallConversionRate: e.paywallConversionRate,
          largestDrop: e.largestDropSegment
            ? `${e.largestDropSegment.fromLabel}→${e.largestDropSegment.toLabel} (-${e.largestDropSegment.dropPercent} pp)`
            : 'Not available',
          classification: e.retentionClassification,
        })),
        keyObservations: insights.map((i) => i.statement),
        aiRecommendations: aiRecs.map((a) => ({
          title: a.title,
          interpretation: a.combinedInterpretation,
          suggestedExperiment: a.suggestedExperiment,
          confidence: a.confidenceLevel,
        })),
        experimentsSummary: expList.map((ex) => ({
          name: ex.name,
          status: ex.status,
          metric: ex.primarySuccessMetric,
        })),
      };

      const [created] = await db
        .insert(reports)
        .values({
          workspaceId: wsId,
          seriesId: parsed.data.seriesId ?? null,
          episodeId: parsed.data.episodeId ?? null,
          reportType: parsed.data.reportType,
          title,
          dateRangeLabel: parsed.data.dateRangeLabel,
          payload,
          createdByUserId: req.authUser!.id,
        })
        .returning();

      return res.status(201).json({ report: created });
    } catch (error) {
      console.error('Generate report error:', error);
      return res.status(500).json({ error: 'Unable to generate report.' });
    }
  });

  // ==========================================================================
  // TEAM MANAGEMENT (RBAC ENFORCED)
  // ==========================================================================
  router.get('/team', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const wsId = req.workspace!.id;
      const members = await db
        .select({
          memberId: workspaceMembers.id,
          userId: users.id,
          name: users.name,
          email: users.email,
          avatarUrl: users.avatarUrl,
          role: workspaceMembers.role,
          status: workspaceMembers.status,
          lastActiveAt: workspaceMembers.lastActiveAt,
          createdAt: workspaceMembers.createdAt,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(eq(workspaceMembers.workspaceId, wsId))
        .orderBy(workspaceMembers.id);

      const recentActivity = await db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          resourceType: auditLogs.resourceType,
          resourceId: auditLogs.resourceId,
          createdAt: auditLogs.createdAt,
          actorName: users.name,
          actorEmail: users.email,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.userId, users.id))
        .where(eq(auditLogs.workspaceId, wsId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(20);

      return res.json({ members, recentActivity });
    } catch (error) {
      console.error('Fetch team error:', error);
      return res.status(500).json({ error: 'Unable to load team members.' });
    }
  });

  router.post('/team/invite', requireAuth, requireWorkspace(ADMIN_ROLES), async (req: AuthedRequest, res) => {
    const schema = z.object({
      email: z.string().trim().email(),
      name: z.string().trim().min(2).max(100),
      role: z.enum(['Owner', 'Admin', 'Analyst', 'Writer', 'Viewer']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid invitation details.' });
    }
    if (!canManageRole(req.workspace!.role, parsed.data.role)) {
      return res.status(403).json({ error: `Your role (${req.workspace!.role}) cannot invite a ${parsed.data.role}.` });
    }
    try {
      const cleanEmail = parsed.data.email.toLowerCase();
      let [targetUser] = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      if (!targetUser) {
        const [inserted] = await db
          .insert(users)
          .values({
            uid: `invited-${crypto.randomUUID()}`,
            email: cleanEmail,
            name: parsed.data.name,
            onboardingCompleted: true,
          })
          .returning();
        targetUser = inserted;
      }

      const [member] = await db
        .insert(workspaceMembers)
        .values({
          workspaceId: req.workspace!.id,
          userId: targetUser.id,
          role: parsed.data.role,
          status: 'active',
          invitedEmail: cleanEmail,
          invitedByUserId: req.authUser!.id,
        })
        .onConflictDoUpdate({
          target: [workspaceMembers.workspaceId, workspaceMembers.userId],
          set: { role: parsed.data.role, status: 'active', updatedAt: new Date() },
        })
        .returning();

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        userId: req.authUser!.id,
        action: 'team.member_invited',
        resourceType: 'workspace_member',
        resourceId: member.id,
        details: { email: cleanEmail, role: parsed.data.role },
        ipAddress: req.ip,
      });

      return res.status(201).json({ member });
    } catch (error) {
      console.error('Invite member error:', error);
      return res.status(500).json({ error: 'Unable to invite team member.' });
    }
  });

  router.put('/team/:memberId', requireAuth, requireWorkspace(ADMIN_ROLES), async (req: AuthedRequest, res) => {
    const memberId = Number(req.params.memberId);
    const roleSchema = z.object({ role: z.enum(['Owner', 'Admin', 'Analyst', 'Writer', 'Viewer']) });
    const parsed = roleSchema.safeParse(req.body);
    if (!Number.isInteger(memberId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid role change request.' });
    }
    try {
      const [existing] = await db
        .select()
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.id, memberId), eq(workspaceMembers.workspaceId, req.workspace!.id)))
        .limit(1);
      if (!existing) return res.status(404).json({ error: 'Team member not found.' });

      if (
        !canManageRole(req.workspace!.role, existing.role as WorkspaceRole) ||
        !canManageRole(req.workspace!.role, parsed.data.role)
      ) {
        return res.status(403).json({ error: 'Insufficient role authority to make this role change.' });
      }

      const [updated] = await db
        .update(workspaceMembers)
        .set({ role: parsed.data.role, updatedAt: new Date() })
        .where(eq(workspaceMembers.id, memberId))
        .returning();

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        userId: req.authUser!.id,
        action: 'team.role_changed',
        resourceType: 'workspace_member',
        resourceId: memberId,
        details: { from: existing.role, to: parsed.data.role },
        ipAddress: req.ip,
      });

      return res.json({ member: updated });
    } catch (error) {
      console.error('Change role error:', error);
      return res.status(500).json({ error: 'Unable to update member role.' });
    }
  });

  router.delete('/team/:memberId', requireAuth, requireWorkspace(ADMIN_ROLES), async (req: AuthedRequest, res) => {
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId)) return res.status(400).json({ error: 'Invalid member ID.' });
    try {
      const [existing] = await db
        .select()
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.id, memberId), eq(workspaceMembers.workspaceId, req.workspace!.id)))
        .limit(1);
      if (!existing) return res.status(404).json({ error: 'Team member not found.' });

      if (existing.role === 'Owner') {
        return res.status(400).json({ error: 'Workspace Owner cannot be removed.' });
      }
      if (!canManageRole(req.workspace!.role, existing.role as WorkspaceRole)) {
        return res.status(403).json({ error: 'Insufficient permissions to remove this member.' });
      }

      await db.delete(workspaceMembers).where(eq(workspaceMembers.id, memberId));
      await recordAuditLog({
        workspaceId: req.workspace!.id,
        userId: req.authUser!.id,
        action: 'team.member_removed',
        resourceType: 'workspace_member',
        resourceId: memberId,
        ipAddress: req.ip,
      });

      return res.json({ deleted: true });
    } catch (error) {
      console.error('Remove member error:', error);
      return res.status(500).json({ error: 'Unable to remove team member.' });
    }
  });

  // ==========================================================================
  // NOTIFICATIONS & SETTINGS
  // ==========================================================================
  router.get('/notifications', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.workspaceId, req.workspace!.id))
        .orderBy(desc(notifications.createdAt))
        .limit(20);
      return res.json({ notifications: rows });
    } catch (error) {
      console.error('Notifications error:', error);
      return res.status(500).json({ error: 'Unable to load notifications.' });
    }
  });

  router.post('/notifications/mark-read', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.workspaceId, req.workspace!.id));
      return res.json({ ok: true });
    } catch (error) {
      console.error('Mark read error:', error);
      return res.status(500).json({ error: 'Unable to update notifications.' });
    }
  });

  router.get('/settings', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const wsId = req.workspace!.id;
      const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, wsId)).limit(1);
      const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.workspaceId, wsId)).limit(1);
      const imports = await db
        .select()
        .from(analyticsImports)
        .where(eq(analyticsImports.workspaceId, wsId))
        .orderBy(desc(analyticsImports.createdAt))
        .limit(10);

      return res.json({
        workspace: ws,
        role: req.workspace!.role,
        subscription: sub ?? null,
        recentImports: imports,
      });
    } catch (error) {
      console.error('Settings error:', error);
      return res.status(500).json({ error: 'Unable to load workspace settings.' });
    }
  });

  return router;
}
