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
  pilotFeedback,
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
  METRIC_DEFINITIONS,
  calculateAverageRetention,
  calculateCompletionRate,
  calculateContinuationRate,
  calculateDropOffSegments,
  calculatePaywallConversionRate,
  calculateRewatchRate,
  classifyRetention,
  escapeCsvCell,
  generateRetentionIntelligence,
  validateAnalyticsCsv,
} from './analytics-engine.ts';
import {
  COMPARISON_DESIGNS,
  COMPARISON_DESIGN_META,
  CREATIVE_CHANGE_CATEGORIES,
  CREATIVE_CHANGE_CATEGORY_META,
  EXPERIMENT_METRIC_OPTIONS,
  computeExperimentResultDelta,
  getComparisonDesignMeta,
  summarizeExperimentOutcomes,
} from './experiment-engine.ts';
import {
  PILOT_FEEDBACK_CATEGORIES,
  PILOT_FEEDBACK_STATUSES,
  evaluatePilotReadiness,
  summarizePilotFeedback,
} from './pilot-engine.ts';
import {
  type ScoreDimension,
  type StoredAnalysisLike,
  CORRELATION_CONFIDENCE_TAXONOMY,
  STORY_AI_SCORING_RUBRIC,
  analyzeScriptWithGemini,
  assessCorrelationReadiness,
  compareScriptAnalyses,
  computeOverallEditorialScore,
  generateCombinedIntelligenceWithGemini,
  normalizeConfidenceLevel,
} from './ai-story-engine.ts';
import {
  MAX_SCRIPT_BYTES,
  extractScriptTextFromBuffer,
  validateScriptText,
} from './document-parser.ts';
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

type DataSourceFilter = 'uploaded' | 'demo' | 'all';

function parseDataSourceParam(raw: unknown): DataSourceFilter | undefined {
  if (raw === 'uploaded' || raw === 'demo' || raw === 'all') return raw;
  return undefined;
}

async function resolveWorkspaceDataSource(
  workspaceId: number,
  requested?: DataSourceFilter,
  seriesId?: number
) {
  const baseCond = seriesId
    ? and(eq(episodeAnalytics.workspaceId, workspaceId), eq(episodeAnalytics.seriesId, seriesId))
    : eq(episodeAnalytics.workspaceId, workspaceId);

  const distinctFlags = await db
    .select({ isDemoData: episodeAnalytics.isDemoData })
    .from(episodeAnalytics)
    .where(baseCond);

  const hasDemoData = distinctFlags.some((r) => r.isDemoData);
  const hasUploadedData = distinctFlags.some((r) => !r.isDemoData);

  const datasets = await db
    .select({
      id: analyticsImports.id,
      fileName: analyticsImports.fileName,
      datasetLabel: analyticsImports.datasetLabel,
      seriesId: analyticsImports.seriesId,
      rowCount: analyticsImports.rowCount,
      validRows: analyticsImports.validRows,
      warningRows: analyticsImports.warningRows,
      errorRows: analyticsImports.errorRows,
      isDemoData: analyticsImports.isDemoData,
      createdAt: analyticsImports.createdAt,
    })
    .from(analyticsImports)
    .where(eq(analyticsImports.workspaceId, workspaceId))
    .orderBy(desc(analyticsImports.createdAt))
    .limit(25);

  let activeSource: DataSourceFilter;
  if (requested) {
    activeSource = requested;
  } else if (hasUploadedData) {
    // Never silently mix real studio uploads with demo data
    activeSource = 'uploaded';
  } else if (hasDemoData) {
    activeSource = 'demo';
  } else {
    activeSource = 'uploaded';
  }

  const sourceLabel =
    !hasDemoData && !hasUploadedData
      ? 'No Dataset Uploaded'
      : activeSource === 'uploaded'
        ? hasUploadedData
          ? 'Uploaded Dataset'
          : 'No Uploaded Dataset'
        : activeSource === 'demo'
          ? 'Simulated Demo Data'
          : hasDemoData && hasUploadedData
            ? 'Combined (Demo + Uploaded)'
            : hasUploadedData
              ? 'Uploaded Dataset'
              : 'Simulated Demo Data';

  return {
    hasDemoData,
    hasUploadedData,
    activeSource,
    sourceLabel,
    datasets,
  };
}

async function buildEpisodeMetricSummaries(
  workspaceId: number,
  strongThreshold: number,
  weakThreshold: number,
  filters?: {
    seriesId?: number;
    episodeIds?: number[];
    startDate?: string;
    endDate?: string;
    dataSource?: DataSourceFilter;
    importId?: number;
  }
): Promise<EpisodeMetricSummary[]> {
  const conditions = [eq(episodeAnalytics.workspaceId, workspaceId)];
  if (filters?.seriesId) {
    conditions.push(eq(episodeAnalytics.seriesId, filters.seriesId));
  }
  if (filters?.episodeIds && filters.episodeIds.length > 0) {
    conditions.push(inArray(episodeAnalytics.episodeId, filters.episodeIds));
  }
  if (filters?.dataSource === 'uploaded') {
    conditions.push(eq(episodeAnalytics.isDemoData, false));
  } else if (filters?.dataSource === 'demo') {
    conditions.push(eq(episodeAnalytics.isDemoData, true));
  }
  if (filters?.importId) {
    conditions.push(eq(episodeAnalytics.importId, filters.importId));
  }

  const analyticsRows = await db
    .select({
      ea: episodeAnalytics,
      ep: episodes,
      sr: series,
      datasetLabel: analyticsImports.datasetLabel,
    })
    .from(episodeAnalytics)
    .innerJoin(episodes, eq(episodeAnalytics.episodeId, episodes.id))
    .innerJoin(series, eq(episodeAnalytics.seriesId, series.id))
    .leftJoin(analyticsImports, eq(episodeAnalytics.importId, analyticsImports.id))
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
    .map(({ ea, ep, sr, datasetLabel }) => {
      const pts = pointsByEaId.get(ea.id) ?? [];
      const dropOffs = calculateDropOffSegments(pts);
      const largestDrop = dropOffs.find((d) => d.isLargestDrop) ?? null;
      const ret100 = pts.find((p) => p.label === '100%' || p.positionPercent === 100)?.retentionPercent;
      const completionRate = calculateCompletionRate(
        ea.completionRate,
        ea.averageWatchDurationSeconds,
        ea.episodeDurationSeconds ?? ep.durationSeconds,
        ret100,
        ea.completedViews,
        ea.views
      );
      const avgRetention = ea.averageRetentionPercent ?? calculateAverageRetention(pts);
      const continuationRate = calculateContinuationRate(
        ea.nextEpisodeContinuationRate,
        ea.nextEpisodeViews,
        ea.views
      );
      const rewatchRate = calculateRewatchRate(ea.rewatchRate, ea.rewatches, ea.views);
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
        importId: ea.importId,
        datasetLabel: datasetLabel ?? (ea.isDemoData ? 'Simulated Demo Data' : 'Uploaded Dataset'),
        date: ea.date,
        views: ea.views,
        uniqueViewers: ea.uniqueViewers,
        completedViews: ea.completedViews,
        nextEpisodeViews: ea.nextEpisodeViews,
        rewatches: ea.rewatches,
        averageWatchDurationSeconds: ea.averageWatchDurationSeconds,
        episodeDurationSeconds: ea.episodeDurationSeconds ?? ep.durationSeconds,
        completionRate,
        averageRetentionPercent: avgRetention,
        rewatchRate,
        nextEpisodeContinuationRate: continuationRate,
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
      const importId = req.query.importId && /^\d+$/.test(String(req.query.importId))
        ? Number(req.query.importId)
        : undefined;
      const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : undefined;
      const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : undefined;
      const requestedSource = parseDataSourceParam(req.query.dataSource);

      const dataSourceMeta = await resolveWorkspaceDataSource(wsId, requestedSource, seriesId);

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
          dataSource: importId ? undefined : dataSourceMeta.activeSource,
          importId,
        }
      );

      const { seriesStats, insights } = generateRetentionIntelligence(
        summaries,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold
      );

      const avgWatchDurationSeconds = seriesStats.meanWatchDurationSeconds;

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
        averageRetentionPercent: e.averageRetentionPercent,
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
        averageRetentionPercent: e.averageRetentionPercent,
        rewatchRate: e.rewatchRate,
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
        isDemoData: e.isDemoData,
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
        isDemoDataset: dataSourceMeta.activeSource === 'demo' && summaries.every((s) => s.isDemoData),
        dataSourceMeta,
        metricDefinitions: METRIC_DEFINITIONS,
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
          trackedAnalyticsEpisodes: summaries.length,
          totalViews: seriesStats.totalViews,
          avgCompletionRate: seriesStats.meanCompletionRate,
          avgRetentionPercent: seriesStats.meanRetentionPercent,
          avgWatchDurationSeconds,
          avgContinuationRate: seriesStats.meanContinuationRate,
          avgRewatchRate: seriesStats.meanRewatchRate,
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
  router.get('/analytics/datasets', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const wsId = req.workspace!.id;
      const meta = await resolveWorkspaceDataSource(wsId, parseDataSourceParam(req.query.dataSource));
      return res.json({
        ...meta,
        metricDefinitions: METRIC_DEFINITIONS,
      });
    } catch (error) {
      console.error('List datasets error:', error);
      return res.status(500).json({ error: 'Unable to load workspace datasets.' });
    }
  });

  router.delete(
    '/analytics/datasets/:importId',
    requireAuth,
    requireWorkspace(ADMIN_ROLES),
    async (req: AuthedRequest, res) => {
      const importId = Number(req.params.importId);
      if (!Number.isInteger(importId) || importId <= 0) {
        return res.status(400).json({ error: 'Invalid dataset import ID.' });
      }
      try {
        const wsId = req.workspace!.id;
        const [imp] = await db
          .select()
          .from(analyticsImports)
          .where(and(eq(analyticsImports.id, importId), eq(analyticsImports.workspaceId, wsId)))
          .limit(1);
        if (!imp) return res.status(404).json({ error: 'Dataset import not found in this workspace.' });

        await db
          .delete(episodeAnalytics)
          .where(and(eq(episodeAnalytics.workspaceId, wsId), eq(episodeAnalytics.importId, importId)));
        await db
          .delete(analyticsImports)
          .where(and(eq(analyticsImports.id, importId), eq(analyticsImports.workspaceId, wsId)));

        await recordAuditLog({
          workspaceId: wsId,
          userId: req.authUser!.id,
          action: 'analytics.dataset_deleted',
          resourceType: 'analytics_import',
          resourceId: importId,
          details: { fileName: imp.fileName, datasetLabel: imp.datasetLabel },
          ipAddress: req.ip,
        });

        return res.json({ deleted: true, importId });
      } catch (error) {
        console.error('Delete dataset error:', error);
        return res.status(500).json({ error: 'Unable to delete dataset.' });
      }
    }
  );

  router.post(
    '/analytics/validate-csv',
    requireAuth,
    requireWorkspace(ANALYST_ROLES),
    uploadCsv.single('file'),
    async (req: AuthedRequest, res) => {
      try {
        if (req.file) {
          const lower = req.file.originalname.toLowerCase();
          if (!lower.endsWith('.csv')) {
            return res.status(400).json({ error: 'Unsupported file format. Please upload a .csv file.' });
          }
          if (req.file.buffer.includes(0)) {
            return res.status(400).json({ error: 'File appears to be binary rather than UTF-8 CSV text.' });
          }
        }

        const csvText = req.file
          ? req.file.buffer.toString('utf8')
          : typeof req.body?.csvText === 'string'
            ? req.body.csvText
            : '';

        if (!csvText.trim()) {
          return res.status(400).json({ error: 'No CSV content provided.' });
        }
        if (Buffer.byteLength(csvText, 'utf8') > 5 * 1024 * 1024) {
          return res.status(413).json({ error: 'CSV exceeds the 5 MB upload limit.' });
        }

        let customMapping: Record<string, string | null> | undefined;
        if (req.body?.mapping) {
          customMapping =
            typeof req.body.mapping === 'string' ? JSON.parse(req.body.mapping) : req.body.mapping;
        }

        const report = validateAnalyticsCsv(csvText, customMapping);
        const seriesId = req.body?.seriesId && /^\d+$/.test(String(req.body.seriesId))
          ? Number(req.body.seriesId)
          : null;
        const contentHash = crypto
          .createHash('sha256')
          .update(`${seriesId ?? 'any'}::${csvText.trim()}`)
          .digest('hex');

        const existingImports = await db
          .select({
            id: analyticsImports.id,
            fileName: analyticsImports.fileName,
            datasetLabel: analyticsImports.datasetLabel,
            createdAt: analyticsImports.createdAt,
          })
          .from(analyticsImports)
          .where(
            and(
              eq(analyticsImports.workspaceId, req.workspace!.id),
              eq(analyticsImports.contentHash, contentHash)
            )
          )
          .orderBy(desc(analyticsImports.createdAt))
          .limit(1);

        return res.json({
          fileName: req.file?.originalname || req.body?.fileName || 'uploaded_analytics.csv',
          contentHash,
          duplicateImportDetected: existingImports.length > 0,
          previousImport: existingImports[0] ?? null,
          ...report,
          metricDefinitions: METRIC_DEFINITIONS,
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
        if (Buffer.byteLength(csvText, 'utf8') > 5 * 1024 * 1024) {
          return res.status(413).json({ error: 'CSV exceeds the 5 MB upload limit.' });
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
        if (
          report.ambiguousMappings.length > 0 &&
          req.body?.confirmMapping !== true &&
          req.body?.confirmMapping !== 'true'
        ) {
          return res.status(400).json({
            error: 'Ambiguous columns detected. Please confirm or manually assign ambiguous column mappings before importing.',
            validation: report,
          });
        }
        if (report.errors.length > 0 && req.body?.allowPartial !== 'true' && req.body?.allowPartial !== true) {
          return res.status(400).json({
            error: `Import blocked: ${report.errors.length} validation error(s) found across ${report.rejectedRowNumbers.length} row(s). Resolve errors or explicitly confirm valid-rows-only import.`,
            validation: report,
          });
        }
        if (report.validRows.length === 0) {
          return res.status(400).json({ error: 'No valid rows available to import.', validation: report });
        }

        const contentHash = crypto
          .createHash('sha256')
          .update(`${seriesId}::${csvText.trim()}`)
          .digest('hex');

        const allowDuplicate = req.body?.allowDuplicateImport === true || req.body?.allowDuplicateImport === 'true';
        if (!allowDuplicate) {
          const [dup] = await db
            .select({ id: analyticsImports.id, fileName: analyticsImports.fileName })
            .from(analyticsImports)
            .where(
              and(
                eq(analyticsImports.workspaceId, req.workspace!.id),
                eq(analyticsImports.contentHash, contentHash)
              )
            )
            .limit(1);
          if (dup) {
            return res.status(409).json({
              error: `This exact CSV dataset was already imported as "${dup.fileName}". Confirm re-import if you want to overwrite existing dates.`,
              duplicateImportId: dup.id,
            });
          }
        }

        const fileName = req.file?.originalname || req.body?.fileName || 'analytics_import.csv';
        const datasetLabel =
          typeof req.body?.datasetLabel === 'string' && req.body.datasetLabel.trim()
            ? req.body.datasetLabel.trim().slice(0, 120)
            : fileName.replace(/\.csv$/i, '');

        const [importRecord] = await db
          .insert(analyticsImports)
          .values({
            workspaceId: req.workspace!.id,
            seriesId,
            fileName,
            datasetLabel,
            contentHash,
            rowCount: report.totalRows,
            validRows: report.validRows.length,
            warningRows: report.warningRowNumbers.length,
            errorRows: report.rejectedRowNumbers.length,
            validationSummary: {
              mapping: report.suggestedMapping,
              warningCount: report.warnings.length,
              errorCount: report.errors.length,
              duplicateCount: report.duplicateRows.length,
              missingOptionalFields: report.missingValueSummary
                .filter((m) => m.missingCount === report.totalRows)
                .map((m) => m.field),
            },
            status: 'completed',
            isDemoData: false,
            uploadedByUserId: req.authUser!.id,
          })
          .returning();

        // If viewer_id was supplied (multiple rows per episode/date), aggregate deterministically by (episodeNumber, date)
        const groupedMap = new Map<string, (typeof report.validRows)[number][]>();
        for (const r of report.validRows) {
          const key = `${r.episodeNumber}::${r.date}`;
          const list = groupedMap.get(key) ?? [];
          list.push(r);
          groupedMap.set(key, list);
        }

        let persistedCount = 0;
        for (const rows of groupedMap.values()) {
          const first = rows[0];
          const isAggregated = rows.length > 1;
          const totalViews = isAggregated ? rows.reduce((s, r) => s + r.views, 0) : first.views;
          const uniqueViewers = isAggregated
            ? rows.some((r) => r.viewerIdRaw)
              ? new Set(rows.map((r) => r.viewerIdRaw).filter(Boolean)).size
              : rows.some((r) => r.uniqueViewers !== null)
                ? rows.reduce((s, r) => s + (r.uniqueViewers ?? 0), 0)
                : null
            : first.uniqueViewers;
          const sumOpt = (getter: (r: (typeof rows)[number]) => number | null) =>
            rows.some((r) => getter(r) !== null)
              ? rows.reduce((s, r) => s + (getter(r) ?? 0), 0)
              : null;
          const avgOpt = (getter: (r: (typeof rows)[number]) => number | null) => {
            const vals = rows.map(getter).filter((v): v is number => v !== null);
            return vals.length > 0
              ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100
              : null;
          };

          const completedViews = isAggregated ? sumOpt((r) => r.completedViews) : first.completedViews;
          const nextEpisodeViews = isAggregated ? sumOpt((r) => r.nextEpisodeViews) : first.nextEpisodeViews;
          const rewatches = isAggregated ? sumOpt((r) => r.rewatches) : first.rewatches;
          const avgWatch = isAggregated ? avgOpt((r) => r.averageWatchDurationSeconds) : first.averageWatchDurationSeconds;
          const epDur = isAggregated ? avgOpt((r) => r.episodeDurationSeconds) : first.episodeDurationSeconds;
          const ret0s = isAggregated ? avgOpt((r) => r.retention0s) : first.retention0s;
          const ret10s = isAggregated ? avgOpt((r) => r.retention10s) : first.retention10s;
          const ret25 = isAggregated ? avgOpt((r) => r.retention25) : first.retention25;
          const ret50 = isAggregated ? avgOpt((r) => r.retention50) : first.retention50;
          const ret75 = isAggregated ? avgOpt((r) => r.retention75) : first.retention75;
          const ret100 = isAggregated ? avgOpt((r) => r.retention100) : first.retention100;
          const paywallViews = isAggregated ? sumOpt((r) => r.paywallViews) : first.paywallViews;
          const paidConversions = isAggregated ? sumOpt((r) => r.paidConversions) : first.paidConversions;
          const revenue = isAggregated
            ? rows.some((r) => r.revenue !== null)
              ? Math.round(rows.reduce((s, r) => s + (r.revenue ?? 0), 0) * 100) / 100
              : null
            : first.revenue;

          const completionRate = calculateCompletionRate(
            isAggregated ? avgOpt((r) => r.completionRate) : first.completionRate,
            avgWatch,
            epDur,
            ret100,
            completedViews,
            totalViews
          );
          const continuationRate = calculateContinuationRate(
            isAggregated ? avgOpt((r) => r.nextEpisodeContinuationRate) : first.nextEpisodeContinuationRate,
            nextEpisodeViews,
            totalViews
          );
          const rewatchRate = calculateRewatchRate(
            isAggregated ? avgOpt((r) => r.rewatchRate) : first.rewatchRate,
            rewatches,
            totalViews
          );
          const postStartCheckpoints = [ret10s, ret25, ret50, ret75, ret100].filter(
            (v): v is number => v !== null
          );
          const avgRetention =
            postStartCheckpoints.length > 0
              ? Math.round(
                  (postStartCheckpoints.reduce((a, b) => a + b, 0) / postStartCheckpoints.length) * 100
                ) / 100
              : null;

          // Ensure episode exists
          const existingEp = await db
            .select()
            .from(episodes)
            .where(
              and(
                eq(episodes.workspaceId, req.workspace!.id),
                eq(episodes.seriesId, seriesId),
                eq(episodes.episodeNumber, first.episodeNumber)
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
                episodeNumber: first.episodeNumber,
                title: first.episodeTitle,
                durationSeconds: Math.round(epDur ?? 120),
                releaseDate: first.date,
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
              date: first.date,
              views: totalViews,
              uniqueViewers,
              completedViews,
              nextEpisodeViews,
              rewatches,
              averageWatchDurationSeconds: avgWatch,
              episodeDurationSeconds: epDur,
              completionRate,
              averageRetentionPercent: avgRetention,
              rewatchRate,
              nextEpisodeContinuationRate: continuationRate,
              paywallViews,
              paidConversions,
              revenue,
              isDemoData: false,
            })
            .onConflictDoUpdate({
              target: [episodeAnalytics.episodeId, episodeAnalytics.date],
              set: {
                importId: importRecord.id,
                views: totalViews,
                uniqueViewers,
                completedViews,
                nextEpisodeViews,
                rewatches,
                averageWatchDurationSeconds: avgWatch,
                episodeDurationSeconds: epDur,
                completionRate,
                averageRetentionPercent: avgRetention,
                rewatchRate,
                nextEpisodeContinuationRate: continuationRate,
                paywallViews,
                paidConversions,
                revenue,
                isDemoData: false,
                updatedAt: new Date(),
              },
            })
            .returning();

          // Replace retention points for this episodeAnalytics row strictly from supplied values
          await db.delete(retentionPoints).where(eq(retentionPoints.episodeAnalyticsId, eaRow.id));

          const dur = epDur ?? 120;
          const suppliedPoints: Array<{
            label: string;
            pos: number;
            ts: number | null;
            val: number;
            order: number;
          }> = [];

          const hasAnyRetention =
            ret0s !== null ||
            ret10s !== null ||
            ret25 !== null ||
            ret50 !== null ||
            ret75 !== null ||
            ret100 !== null;

          if (hasAnyRetention) {
            suppliedPoints.push({ label: '0s', pos: 0, ts: 0, val: ret0s ?? 100, order: 0 });
            if (ret10s !== null) {
              suppliedPoints.push({ label: '10s', pos: 8, ts: 10, val: ret10s, order: 1 });
            }
            if (ret25 !== null) {
              suppliedPoints.push({ label: '25%', pos: 25, ts: Math.round(dur * 0.25), val: ret25, order: 2 });
            }
            if (ret50 !== null) {
              suppliedPoints.push({ label: '50%', pos: 50, ts: Math.round(dur * 0.5), val: ret50, order: 3 });
            }
            if (ret75 !== null) {
              suppliedPoints.push({ label: '75%', pos: 75, ts: Math.round(dur * 0.75), val: ret75, order: 4 });
            }
            if (ret100 !== null) {
              suppliedPoints.push({ label: '100%', pos: 100, ts: dur, val: ret100, order: 5 });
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
          persistedCount += 1;
        }

        await recordAuditLog({
          workspaceId: req.workspace!.id,
          userId: req.authUser!.id,
          action: 'analytics.imported',
          resourceType: 'analytics_import',
          resourceId: importRecord.id,
          details: {
            fileName,
            datasetLabel,
            validRows: report.validRows.length,
            persistedEpisodes: persistedCount,
            warningRows: report.warningRowNumbers.length,
            errorRows: report.rejectedRowNumbers.length,
          },
          ipAddress: req.ip,
        });

        await db.insert(notifications).values({
          workspaceId: req.workspace!.id,
          userId: req.authUser!.id,
          title: `Uploaded Dataset imported for ${targetSeries.title}`,
          message: `Imported ${report.validRows.length} validated rows (${report.warningRowNumbers.length} with warnings) from ${fileName}.`,
          category: 'analytics',
        });

        return res.status(201).json({
          importId: importRecord.id,
          datasetLabel,
          importedRows: report.validRows.length,
          persistedEpisodes: persistedCount,
          warningRows: report.warningRowNumbers.length,
          skippedErrorRows: report.rejectedRowNumbers.length,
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
      const requestedSource = parseDataSourceParam(req.query.dataSource);
      const importId = req.query.importId && /^\d+$/.test(String(req.query.importId))
        ? Number(req.query.importId)
        : undefined;
      const dataSourceMeta = await resolveWorkspaceDataSource(req.workspace!.id, requestedSource, seriesId);

      const summaries = await buildEpisodeMetricSummaries(
        req.workspace!.id,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        {
          seriesId,
          dataSource: importId ? undefined : dataSourceMeta.activeSource,
          importId,
        }
      );
      const intelligence = generateRetentionIntelligence(
        summaries,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold
      );
      return res.json({
        seriesId,
        dataSourceMeta,
        metricDefinitions: METRIC_DEFINITIONS,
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
      return res.json({ episodeAnalytics: summaries[0], metricDefinitions: METRIC_DEFINITIONS });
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
      'series_id,series_name,episode_id,episode_number,episode_name,date,total_views,unique_viewers,video_duration_seconds,watch_duration_seconds,retention_0_seconds,retention_10_seconds,retention_25_percent,retention_50_percent,retention_75_percent,retention_100_percent,completed_views,next_episode_views,rewatches,paywall_views,paid_conversions,revenue',
      'S1,Harbor Secrets,EP01,1,Pilot Opening,2026-11-01,85000,76200,120,96,100,93.8,87.4,81.5,77.6,74.2,63070,69700,6120,,,',
      'S1,Harbor Secrets,EP02,2,The Hidden Key,2026-11-02,71400,64100,122,82,100,89.2,78.5,69.4,64.8,61.5,43911,51265,3855,31200,2652,5277.48',
      'S1,Harbor Secrets,EP03,3,Broken Signal,2026-11-03,63200,57800,125,64,100,88.1,76.0,56.2,49.1,44.8,28314,35645,1896,28400,1363,2712.37',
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
      const requestedSource = parseDataSourceParam(req.query.dataSource);
      const dataSourceMeta = await resolveWorkspaceDataSource(req.workspace!.id, requestedSource, seriesId);

      const summaries = await buildEpisodeMetricSummaries(
        req.workspace!.id,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        { seriesId, dataSource: dataSourceMeta.activeSource }
      );
      const header =
        'series_title,episode_number,episode_title,date,total_views,unique_viewers,completed_views,avg_watch_seconds,duration_seconds,completion_rate,average_retention_percent,retention_10s,retention_25,retention_50,retention_75,retention_100,next_episode_views,next_episode_continuation_rate,rewatches,rewatch_rate,paywall_views,paid_conversions,paywall_conversion_rate,revenue,data_source';
      const rows = summaries.map((s) => {
        const pt = (lbl: string) => s.retentionPoints.find((p) => p.label === lbl)?.retentionPercent ?? '';
        return [
          escapeCsvCell(s.seriesTitle),
          s.episodeNumber,
          escapeCsvCell(s.episodeTitle),
          s.date,
          s.views,
          s.uniqueViewers ?? '',
          s.completedViews ?? '',
          s.averageWatchDurationSeconds ?? '',
          s.episodeDurationSeconds ?? '',
          s.completionRate ?? '',
          s.averageRetentionPercent ?? '',
          pt('10s'),
          pt('25%'),
          pt('50%'),
          pt('75%'),
          pt('100%'),
          s.nextEpisodeViews ?? '',
          s.nextEpisodeContinuationRate ?? '',
          s.rewatches ?? '',
          s.rewatchRate ?? '',
          s.paywallViews ?? '',
          s.paidConversions ?? '',
          s.paywallConversionRate ?? '',
          s.revenue ?? '',
          escapeCsvCell(s.isDemoData ? 'Simulated Demo Data' : 'Uploaded Dataset'),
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
  // STORY AI — MULTI-VERSION SCRIPT REPOSITORY, 8-DIMENSION ANALYSIS & COMPARE
  // ==========================================================================
  router.get(
    '/scripts/:episodeId/versions',
    requireAuth,
    requireWorkspace(ALL_ROLES),
    async (req: AuthedRequest, res) => {
      const episodeId = Number(req.params.episodeId);
      if (!Number.isInteger(episodeId) || episodeId <= 0) {
        return res.status(400).json({ error: 'Invalid episodeId.' });
      }
      try {
        const versionRows = await db
          .select()
          .from(scripts)
          .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, req.workspace!.id)))
          .orderBy(desc(scripts.versionNumber), desc(scripts.createdAt));

        const analyses = await db
          .select()
          .from(aiScriptAnalyses)
          .where(
            and(
              eq(aiScriptAnalyses.episodeId, episodeId),
              eq(aiScriptAnalyses.workspaceId, req.workspace!.id)
            )
          )
          .orderBy(desc(aiScriptAnalyses.createdAt));

        const latestByScriptId = new Map<number, typeof analyses[number]>();
        for (const a of analyses) {
          if (a.scriptId && !latestByScriptId.has(a.scriptId)) {
            latestByScriptId.set(a.scriptId, a);
          }
        }

        const versions = versionRows.map((v) => {
          const latestAnalysis = latestByScriptId.get(v.id) ?? null;
          return {
            ...v,
            latestAnalysisId: latestAnalysis?.id ?? null,
            overallScore: latestAnalysis
              ? (latestAnalysis.overallScore ??
                computeOverallEditorialScore({
                  openingHook: latestAnalysis.openingHook as ScoreDimension | null,
                  conflict: latestAnalysis.conflict as ScoreDimension | null,
                  emotionalEngagement: latestAnalysis.emotionalEngagement as ScoreDimension | null,
                  pacing: latestAnalysis.pacing as ScoreDimension | null,
                  characterDevelopment: latestAnalysis.characterDevelopment as ScoreDimension | null,
                  dialogueQuality: latestAnalysis.dialogueQuality as ScoreDimension | null,
                  cliffhanger: latestAnalysis.cliffhanger as ScoreDimension | null,
                }))
              : null,
            analyzedAt: latestAnalysis?.createdAt ?? null,
          };
        });

        return res.json({
          versions,
          rubric: STORY_AI_SCORING_RUBRIC,
        });
      } catch (error) {
        console.error('List script versions error:', error);
        return res.status(500).json({ error: 'Unable to list script versions.' });
      }
    }
  );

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
        let validation = validateScriptText('');

        if (req.file) {
          fileName = req.file.originalname;
          fileSizeBytes = req.file.size;
          const parsed = await extractScriptTextFromBuffer(req.file.buffer, req.file.originalname);
          fileType = parsed.fileType;
          extractedText = parsed.text;
          validation = parsed.validation;
        } else if (typeof req.body?.scriptText === 'string' && req.body.scriptText.trim().length >= 20) {
          fileName =
            typeof req.body?.fileName === 'string' && req.body.fileName.trim()
              ? req.body.fileName.trim()
              : `episode_${ep.episodeNumber}_script.txt`;
          extractedText = req.body.scriptText.replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim();
          fileSizeBytes = Buffer.byteLength(extractedText, 'utf8');
          validation = validateScriptText(extractedText);
        } else {
          return res.status(400).json({
            error:
              'Upload a TXT, PDF, or DOCX screenplay file or paste at least 20 characters of script text.',
          });
        }

        const existingVersions = await db
          .select({ id: scripts.id, versionNumber: scripts.versionNumber })
          .from(scripts)
          .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, req.workspace!.id)))
          .orderBy(desc(scripts.versionNumber));

        const nextVersionNumber =
          existingVersions.length > 0 ? existingVersions[0].versionNumber + 1 : 1;

        const rawTitle =
          typeof req.body?.scriptTitle === 'string' ? req.body.scriptTitle.trim() : '';
        const scriptTitle =
          rawTitle.slice(0, 140) ||
          `${ep.title} — Draft ${nextVersionNumber}`;

        const rawLabel =
          typeof req.body?.versionLabel === 'string' ? req.body.versionLabel.trim() : '';
        const versionLabel =
          rawLabel.slice(0, 100) ||
          (nextVersionNumber === 1
            ? 'v1 — Original Draft'
            : `v${nextVersionNumber} — Revised Draft`);

        const parsedDuration = Number(req.body?.estimatedDurationSeconds);
        const estimatedDurationSeconds =
          Number.isFinite(parsedDuration) && parsedDuration >= 10 && parsedDuration <= 7200
            ? Math.round(parsedDuration)
            : validation.estimatedDurationSeconds;

        // Mark older versions inactive before saving new active version
        if (existingVersions.length > 0) {
          await db
            .update(scripts)
            .set({ isActive: false, updatedAt: new Date() })
            .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, req.workspace!.id)));
        }

        const [saved] = await db
          .insert(scripts)
          .values({
            workspaceId: req.workspace!.id,
            episodeId,
            scriptTitle,
            versionNumber: nextVersionNumber,
            versionLabel,
            estimatedDurationSeconds,
            fileName,
            fileType,
            fileSizeBytes,
            extractedText,
            wordCount: validation.wordCount,
            validationStatus: validation.status,
            validationNotes: validation.notes,
            isActive: true,
            uploadedByUserId: req.authUser!.id,
          })
          .returning();

        await recordAuditLog({
          workspaceId: req.workspace!.id,
          userId: req.authUser!.id,
          action: 'script.uploaded',
          resourceType: 'script',
          resourceId: saved.id,
          details: {
            episodeId,
            versionNumber: nextVersionNumber,
            versionLabel,
            fileName,
            fileType,
            wordCount: validation.wordCount,
            validationStatus: validation.status,
          },
          ipAddress: req.ip,
        });

        return res.status(201).json({ script: saved, validation });
      } catch (error: any) {
        console.error('Script upload error:', error);
        return res.status(400).json({ error: error?.message || 'Unable to process script upload.' });
      }
    }
  );

  router.delete(
    '/scripts/:scriptId',
    requireAuth,
    requireWorkspace(WRITER_ROLES),
    async (req: AuthedRequest, res) => {
      const scriptId = Number(req.params.scriptId);
      if (!Number.isInteger(scriptId) || scriptId <= 0) {
        return res.status(400).json({ error: 'Invalid scriptId.' });
      }
      try {
        const [target] = await db
          .select()
          .from(scripts)
          .where(and(eq(scripts.id, scriptId), eq(scripts.workspaceId, req.workspace!.id)))
          .limit(1);
        if (!target) {
          return res.status(404).json({ error: 'Script version not found in this workspace.' });
        }

        // Remove analyses tied specifically to this script version, then delete the script
        await db
          .delete(aiScriptAnalyses)
          .where(
            and(
              eq(aiScriptAnalyses.scriptId, scriptId),
              eq(aiScriptAnalyses.workspaceId, req.workspace!.id)
            )
          );
        await db
          .delete(scripts)
          .where(and(eq(scripts.id, scriptId), eq(scripts.workspaceId, req.workspace!.id)));

        // Promote newest remaining version to active if needed
        const [latestRemaining] = await db
          .select()
          .from(scripts)
          .where(
            and(eq(scripts.episodeId, target.episodeId), eq(scripts.workspaceId, req.workspace!.id))
          )
          .orderBy(desc(scripts.versionNumber), desc(scripts.createdAt))
          .limit(1);
        if (latestRemaining) {
          await db
            .update(scripts)
            .set({ isActive: true, updatedAt: new Date() })
            .where(eq(scripts.id, latestRemaining.id));
        }

        await recordAuditLog({
          workspaceId: req.workspace!.id,
          userId: req.authUser!.id,
          action: 'script.deleted',
          resourceType: 'script',
          resourceId: scriptId,
          details: {
            episodeId: target.episodeId,
            versionNumber: target.versionNumber,
            fileName: target.fileName,
          },
          ipAddress: req.ip,
        });

        return res.json({ deleted: true, scriptId });
      } catch (error) {
        console.error('Delete script version error:', error);
        return res.status(500).json({ error: 'Unable to delete script version.' });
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

        const requestedScriptId = Number(req.body?.scriptId);
        const inlineText =
          typeof req.body?.scriptText === 'string'
            ? req.body.scriptText.replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim()
            : '';

        let targetScript: typeof scripts.$inferSelect | null = null;

        if (inlineText.length >= 20) {
          const existingVersions = await db
            .select({ versionNumber: scripts.versionNumber })
            .from(scripts)
            .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, req.workspace!.id)))
            .orderBy(desc(scripts.versionNumber));
          const nextVersion = existingVersions.length > 0 ? existingVersions[0].versionNumber + 1 : 1;
          const validation = validateScriptText(inlineText);

          const rawTitle =
            typeof req.body?.scriptTitle === 'string' ? req.body.scriptTitle.trim() : '';
          const rawLabel =
            typeof req.body?.versionLabel === 'string' ? req.body.versionLabel.trim() : '';
          const parsedDuration = Number(req.body?.estimatedDurationSeconds);

          await db
            .update(scripts)
            .set({ isActive: false, updatedAt: new Date() })
            .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, req.workspace!.id)));

          const [savedScript] = await db
            .insert(scripts)
            .values({
              workspaceId: req.workspace!.id,
              episodeId,
              scriptTitle: rawTitle.slice(0, 140) || `${ep.title} — Draft ${nextVersion}`,
              versionNumber: nextVersion,
              versionLabel:
                rawLabel.slice(0, 100) ||
                (nextVersion === 1 ? 'v1 — Original Draft' : `v${nextVersion} — Revised Draft`),
              estimatedDurationSeconds:
                Number.isFinite(parsedDuration) && parsedDuration >= 10 && parsedDuration <= 7200
                  ? Math.round(parsedDuration)
                  : validation.estimatedDurationSeconds,
              fileName: `episode_${ep.episodeNumber}_v${nextVersion}.txt`,
              fileType: 'txt',
              fileSizeBytes: Buffer.byteLength(inlineText, 'utf8'),
              extractedText: inlineText,
              wordCount: validation.wordCount,
              validationStatus: validation.status,
              validationNotes: validation.notes,
              isActive: true,
              uploadedByUserId: req.authUser!.id,
            })
            .returning();
          targetScript = savedScript;
        } else if (Number.isInteger(requestedScriptId) && requestedScriptId > 0) {
          const [foundScript] = await db
            .select()
            .from(scripts)
            .where(
              and(
                eq(scripts.id, requestedScriptId),
                eq(scripts.episodeId, episodeId),
                eq(scripts.workspaceId, req.workspace!.id)
              )
            )
            .limit(1);
          if (!foundScript) {
            return res.status(404).json({ error: 'Requested script version not found.' });
          }
          targetScript = foundScript;
        } else {
          const [latestScript] = await db
            .select()
            .from(scripts)
            .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, req.workspace!.id)))
            .orderBy(desc(scripts.versionNumber), desc(scripts.createdAt))
            .limit(1);
          if (!latestScript) {
            return res.status(400).json({
              error: 'No script uploaded for this episode yet. Upload a TXT, PDF, or DOCX screenplay first.',
            });
          }
          targetScript = latestScript;
        }

        const { model, analysis, overallScore } = await analyzeScriptWithGemini({
          seriesTitle: sr?.title || 'Untitled Series',
          genre: sr?.genre || 'Microdrama',
          language: sr?.language || 'English',
          episodeNumber: ep.episodeNumber,
          episodeTitle: ep.title,
          scriptTitle: targetScript.scriptTitle,
          versionLabel: targetScript.versionLabel,
          estimatedDurationSeconds: targetScript.estimatedDurationSeconds,
          scriptText: targetScript.extractedText,
        });

        const [stored] = await db
          .insert(aiScriptAnalyses)
          .values({
            workspaceId: req.workspace!.id,
            episodeId,
            scriptId: targetScript.id,
            scriptVersionNumber: targetScript.versionNumber,
            modelName: model,
            rubricVersion: STORY_AI_SCORING_RUBRIC.version,
            overallScore,
            episodeSummary: analysis.episode_summary,
            openingHook: analysis.opening_hook,
            conflict: analysis.conflict,
            emotionalEngagement: analysis.emotional_engagement,
            pacing: analysis.pacing,
            characterDevelopment: analysis.character_development,
            dialogueQuality: analysis.dialogue_quality,
            cliffhanger: analysis.cliffhanger,
            episodeStructure: analysis.episode_structure,
            strengths: analysis.strengths,
            weaknesses: analysis.weaknesses,
            suggestedExperiments: analysis.suggested_experiments,
            isDemoData: false,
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
          details: {
            episodeId,
            scriptId: targetScript.id,
            versionNumber: targetScript.versionNumber,
            overallScore,
            model,
          },
          ipAddress: req.ip,
        });

        return res.status(201).json({
          analysis: stored,
          script: targetScript,
          rubric: STORY_AI_SCORING_RUBRIC,
          editorialDisclaimer: STORY_AI_SCORING_RUBRIC.disclaimer,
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
    const requestedScriptId = Number(req.query.scriptId);
    if (!Number.isInteger(episodeId) || episodeId <= 0) {
      return res.status(400).json({ error: 'Invalid episodeId.' });
    }
    try {
      const versionRows = await db
        .select()
        .from(scripts)
        .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, req.workspace!.id)))
        .orderBy(desc(scripts.versionNumber), desc(scripts.createdAt));

      const allAnalyses = await db
        .select()
        .from(aiScriptAnalyses)
        .where(and(eq(aiScriptAnalyses.episodeId, episodeId), eq(aiScriptAnalyses.workspaceId, req.workspace!.id)))
        .orderBy(desc(aiScriptAnalyses.createdAt));

      const latestByScriptId = new Map<number, typeof allAnalyses[number]>();
      for (const a of allAnalyses) {
        if (a.scriptId && !latestByScriptId.has(a.scriptId)) {
          latestByScriptId.set(a.scriptId, a);
        }
      }

      const selectedScript =
        (Number.isInteger(requestedScriptId) && requestedScriptId > 0
          ? versionRows.find((v) => v.id === requestedScriptId)
          : null) ??
        versionRows[0] ??
        null;

      const selectedAnalysis = selectedScript
        ? (latestByScriptId.get(selectedScript.id) ??
            (versionRows.length === 1 ? allAnalyses[0] ?? null : null))
        : (allAnalyses[0] ?? null);

      const versions = versionRows.map((v) => {
        const a = latestByScriptId.get(v.id) ?? null;
        return {
          ...v,
          latestAnalysisId: a?.id ?? null,
          overallScore: a
            ? (a.overallScore ??
              computeOverallEditorialScore({
                openingHook: a.openingHook as ScoreDimension | null,
                conflict: a.conflict as ScoreDimension | null,
                emotionalEngagement: a.emotionalEngagement as ScoreDimension | null,
                pacing: a.pacing as ScoreDimension | null,
                characterDevelopment: a.characterDevelopment as ScoreDimension | null,
                dialogueQuality: a.dialogueQuality as ScoreDimension | null,
                cliffhanger: a.cliffhanger as ScoreDimension | null,
              }))
            : null,
          analyzedAt: a?.createdAt ?? null,
        };
      });

      const [epRow] = await db
        .select()
        .from(episodes)
        .where(and(eq(episodes.id, episodeId), eq(episodes.workspaceId, req.workspace!.id)))
        .limit(1);

      const requestedSource = parseDataSourceParam(req.query.dataSource);
      const importId =
        req.query.importId && /^\d+$/.test(String(req.query.importId))
          ? Number(req.query.importId)
          : undefined;
      const dataSourceMeta = await resolveWorkspaceDataSource(
        req.workspace!.id,
        requestedSource,
        epRow?.seriesId
      );

      const epSummaries = epRow
        ? await buildEpisodeMetricSummaries(
            req.workspace!.id,
            req.workspace!.retentionStrongThreshold,
            req.workspace!.retentionWeakThreshold,
            {
              seriesId: epRow.seriesId,
              dataSource: dataSourceMeta.activeSource,
              importId,
            }
          )
        : [];
      const episodeMetrics = epSummaries.find((m) => m.episodeId === episodeId) ?? null;

      const correlationReadiness = assessCorrelationReadiness({
        episode: episodeMetrics,
        hasScript: Boolean(selectedScript),
        hasScriptAnalysis: Boolean(selectedAnalysis),
        dataSourceLabel: dataSourceMeta.sourceLabel,
        isDemoData: dataSourceMeta.activeSource === 'demo',
        seriesEpisodeCount: epSummaries.length,
      });

      const insightConds = [
        eq(aiInsights.episodeId, episodeId),
        eq(aiInsights.workspaceId, req.workspace!.id),
      ];
      if (dataSourceMeta.activeSource === 'uploaded') {
        insightConds.push(eq(aiInsights.dataSource, 'uploaded'));
      } else if (dataSourceMeta.activeSource === 'demo') {
        insightConds.push(eq(aiInsights.dataSource, 'demo'));
      }

      const insightRows = await db
        .select({
          insight: aiInsights,
          scriptVersionLabel: scripts.versionLabel,
          scriptTitle: scripts.scriptTitle,
        })
        .from(aiInsights)
        .leftJoin(scripts, eq(aiInsights.scriptId, scripts.id))
        .where(and(...insightConds))
        .orderBy(desc(aiInsights.createdAt));

      const combinedInsights = insightRows.map((r) => ({
        ...r.insight,
        confidenceLevel: normalizeConfidenceLevel(r.insight.confidenceLevel),
        scriptVersionLabel: r.scriptVersionLabel,
        scriptTitle: r.scriptTitle,
        alternativeExplanations: Array.isArray(r.insight.alternativeExplanations)
          ? r.insight.alternativeExplanations
          : [],
        dataLimitations: Array.isArray(r.insight.dataLimitations) ? r.insight.dataLimitations : [],
      }));

      return res.json({
        script: selectedScript,
        versions,
        analysis: selectedAnalysis,
        analysisHistory: allAnalyses.slice(0, 12),
        episodeMetrics,
        dataSourceMeta,
        correlationReadiness,
        combinedInsights,
        confidenceTaxonomy: CORRELATION_CONFIDENCE_TAXONOMY,
        rubric: STORY_AI_SCORING_RUBRIC,
      });
    } catch (error) {
      console.error('Get AI analysis error:', error);
      return res.status(500).json({ error: 'Unable to fetch script analysis.' });
    }
  });

  router.get('/ai/compare', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    const episodeId = Number(req.query.episodeId);
    const baseScriptId = Number(req.query.baseScriptId);
    const compareScriptId = Number(req.query.compareScriptId);

    if (
      !Number.isInteger(episodeId) ||
      !Number.isInteger(baseScriptId) ||
      !Number.isInteger(compareScriptId) ||
      episodeId <= 0 ||
      baseScriptId <= 0 ||
      compareScriptId <= 0
    ) {
      return res.status(400).json({
        error: 'Valid episodeId, baseScriptId, and compareScriptId query parameters are required.',
      });
    }

    try {
      const pairScripts = await db
        .select()
        .from(scripts)
        .where(
          and(
            eq(scripts.workspaceId, req.workspace!.id),
            eq(scripts.episodeId, episodeId),
            inArray(scripts.id, [baseScriptId, compareScriptId])
          )
        );

      const baseScript = pairScripts.find((s) => s.id === baseScriptId) ?? null;
      const compareScript = pairScripts.find((s) => s.id === compareScriptId) ?? null;
      if (!baseScript || !compareScript) {
        return res.status(404).json({ error: 'One or both script versions were not found for this episode.' });
      }

      const analyses = await db
        .select()
        .from(aiScriptAnalyses)
        .where(
          and(
            eq(aiScriptAnalyses.workspaceId, req.workspace!.id),
            eq(aiScriptAnalyses.episodeId, episodeId),
            inArray(aiScriptAnalyses.scriptId, [baseScriptId, compareScriptId])
          )
        )
        .orderBy(desc(aiScriptAnalyses.createdAt));

      const baseAnalysisRow = analyses.find((a) => a.scriptId === baseScriptId) ?? null;
      const compareAnalysisRow = analyses.find((a) => a.scriptId === compareScriptId) ?? null;

      const toComparable = (row: typeof baseAnalysisRow): StoredAnalysisLike | null =>
        row
          ? {
              id: row.id,
              scriptId: row.scriptId,
              scriptVersionNumber: row.scriptVersionNumber,
              overallScore: row.overallScore,
              episodeSummary: row.episodeSummary,
              openingHook: row.openingHook as ScoreDimension | null,
              conflict: row.conflict as ScoreDimension | null,
              emotionalEngagement: row.emotionalEngagement as ScoreDimension | null,
              pacing: row.pacing as ScoreDimension | null,
              characterDevelopment: row.characterDevelopment as ScoreDimension | null,
              dialogueQuality: row.dialogueQuality as ScoreDimension | null,
              cliffhanger: row.cliffhanger as ScoreDimension | null,
              createdAt: row.createdAt,
            }
          : null;

      const comparison = compareScriptAnalyses(
        toComparable(baseAnalysisRow),
        toComparable(compareAnalysisRow)
      );

      return res.json({
        baseScript,
        compareScript,
        baseAnalysis: baseAnalysisRow,
        compareAnalysis: compareAnalysisRow,
        wordCountDelta: compareScript.wordCount - baseScript.wordCount,
        durationDeltaSeconds:
          compareScript.estimatedDurationSeconds !== null &&
          baseScript.estimatedDurationSeconds !== null
            ? compareScript.estimatedDurationSeconds - baseScript.estimatedDurationSeconds
            : null,
        comparison,
        rubric: STORY_AI_SCORING_RUBRIC,
      });
    } catch (error) {
      console.error('Compare script versions error:', error);
      return res.status(500).json({ error: 'Unable to compare script versions.' });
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
        const requestedScriptId = Number(req.body?.scriptId);
        const requestedSource = parseDataSourceParam(req.body?.dataSource);
        const requestedImportId = Number(req.body?.importId);
        const importId =
          Number.isInteger(requestedImportId) && requestedImportId > 0
            ? requestedImportId
            : undefined;

        if (!Number.isInteger(episodeId) || episodeId <= 0) {
          return res.status(400).json({ error: 'Valid episodeId is required.' });
        }

        const [epRow] = await db
          .select()
          .from(episodes)
          .where(and(eq(episodes.id, episodeId), eq(episodes.workspaceId, req.workspace!.id)))
          .limit(1);
        if (!epRow) {
          return res.status(404).json({ error: 'Episode not found in this workspace.' });
        }

        const dataSourceMeta = await resolveWorkspaceDataSource(
          req.workspace!.id,
          requestedSource,
          epRow.seriesId
        );

        const seriesSummaries = await buildEpisodeMetricSummaries(
          req.workspace!.id,
          req.workspace!.retentionStrongThreshold,
          req.workspace!.retentionWeakThreshold,
          {
            seriesId: epRow.seriesId,
            dataSource: dataSourceMeta.activeSource,
            importId,
          }
        );

        const episodeMetrics = seriesSummaries.find((s) => s.episodeId === episodeId) ?? null;

        // Resolve requested (or active latest) script version
        const scriptRows = await db
          .select()
          .from(scripts)
          .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, req.workspace!.id)))
          .orderBy(desc(scripts.versionNumber), desc(scripts.createdAt));

        const targetScript =
          (Number.isInteger(requestedScriptId) && requestedScriptId > 0
            ? scriptRows.find((s) => s.id === requestedScriptId)
            : scriptRows[0]) ?? null;

        const analysisFilters = [
          eq(aiScriptAnalyses.episodeId, episodeId),
          eq(aiScriptAnalyses.workspaceId, req.workspace!.id),
        ];
        if (targetScript) {
          analysisFilters.push(eq(aiScriptAnalyses.scriptId, targetScript.id));
        }

        let [latestAnalysis] = await db
          .select()
          .from(aiScriptAnalyses)
          .where(and(...analysisFilters))
          .orderBy(desc(aiScriptAnalyses.createdAt))
          .limit(1);

        // Fallback if legacy analysis row had null scriptId and only 1 script version exists
        if (!latestAnalysis && scriptRows.length <= 1) {
          const [fallback] = await db
            .select()
            .from(aiScriptAnalyses)
            .where(
              and(
                eq(aiScriptAnalyses.episodeId, episodeId),
                eq(aiScriptAnalyses.workspaceId, req.workspace!.id)
              )
            )
            .orderBy(desc(aiScriptAnalyses.createdAt))
            .limit(1);
          latestAnalysis = fallback;
        }

        const readiness = assessCorrelationReadiness({
          episode: episodeMetrics,
          hasScript: Boolean(targetScript),
          hasScriptAnalysis: Boolean(latestAnalysis),
          dataSourceLabel: dataSourceMeta.sourceLabel,
          isDemoData: dataSourceMeta.activeSource === 'demo',
          seriesEpisodeCount: seriesSummaries.length,
        });

        if (!readiness.canCorrelate || !episodeMetrics || !latestAnalysis) {
          return res.status(400).json({
            error: readiness.missingRequirements[0] || 'Required script analysis or analytics data is missing.',
            missingRequirements: readiness.missingRequirements,
            readiness,
          });
        }

        const seriesIntel = generateRetentionIntelligence(
          seriesSummaries,
          req.workspace!.retentionStrongThreshold,
          req.workspace!.retentionWeakThreshold
        );

        const resolvedDataSource: 'uploaded' | 'demo' = episodeMetrics.isDemoData
          ? 'demo'
          : 'uploaded';
        const resolvedDatasetLabel =
          episodeMetrics.datasetLabel ||
          (resolvedDataSource === 'demo' ? 'Simulated Demo Data' : 'Uploaded Dataset');
        const scriptVersionLabel = targetScript
          ? `v${targetScript.versionNumber} — ${targetScript.versionLabel}`
          : `v${latestAnalysis.scriptVersionNumber ?? 1}`;

        const generated = await generateCombinedIntelligenceWithGemini({
          seriesTitle: episodeMetrics.seriesTitle || 'Series',
          episode: episodeMetrics,
          datasetLabel: resolvedDatasetLabel,
          scriptVersionLabel,
          seriesBenchmarks: {
            meanCompletionRate: seriesIntel.seriesStats.meanCompletionRate,
            meanContinuationRate: seriesIntel.seriesStats.meanContinuationRate,
            episodeCount: seriesSummaries.length,
          },
          deterministicLimitations: readiness.dataLimitations,
          maxRecommendedConfidence: readiness.maxRecommendedConfidence,
          scriptAnalysis: {
            episode_summary: latestAnalysis.episodeSummary,
            opening_hook: latestAnalysis.openingHook as ScoreDimension,
            conflict: latestAnalysis.conflict as ScoreDimension,
            emotional_engagement: latestAnalysis.emotionalEngagement as ScoreDimension,
            pacing: latestAnalysis.pacing as ScoreDimension,
            character_development: latestAnalysis.characterDevelopment as ScoreDimension | null,
            dialogue_quality: latestAnalysis.dialogueQuality as ScoreDimension | null,
            cliffhanger: latestAnalysis.cliffhanger as ScoreDimension,
          },
        });

        // Replace only previous insights for this episode + dataSource (preserve separation between uploaded & demo)
        await db
          .delete(aiInsights)
          .where(
            and(
              eq(aiInsights.episodeId, episodeId),
              eq(aiInsights.workspaceId, req.workspace!.id),
              eq(aiInsights.dataSource, resolvedDataSource)
            )
          );

        const inserted = await db
          .insert(aiInsights)
          .values(
            generated.map((item) => ({
              workspaceId: req.workspace!.id,
              seriesId: episodeMetrics.seriesId,
              episodeId,
              scriptId: targetScript?.id ?? latestAnalysis.scriptId ?? null,
              scriptVersionNumber: targetScript?.versionNumber ?? latestAnalysis.scriptVersionNumber ?? 1,
              analysisId: latestAnalysis.id,
              importId: episodeMetrics.importId ?? importId ?? null,
              dataSource: resolvedDataSource,
              datasetLabel: resolvedDatasetLabel,
              insightCategory: 'correlation',
              title: item.title,
              measuredEvidence: item.measured_evidence,
              scriptEvidence: item.script_evidence,
              combinedInterpretation: item.combined_interpretation,
              confidenceLevel: item.confidence_level,
              alternativeExplanations: item.alternative_explanations,
              dataLimitations: item.data_limitations,
              suggestedExperiment: item.suggested_experiment,
              isDemoData: resolvedDataSource === 'demo',
            }))
          )
          .returning();

        await recordAuditLog({
          workspaceId: req.workspace!.id,
          userId: req.authUser!.id,
          action: 'ai.correlation_generated',
          resourceType: 'ai_insight',
          resourceId: inserted[0]?.id ?? episodeId,
          details: {
            episodeId,
            scriptId: targetScript?.id ?? null,
            scriptVersionNumber: targetScript?.versionNumber ?? null,
            dataSource: resolvedDataSource,
            importId: episodeMetrics.importId ?? null,
            count: inserted.length,
          },
          ipAddress: req.ip,
        });

        return res.status(201).json({
          insights: inserted.map((ins) => ({
            ...ins,
            scriptVersionLabel: targetScript?.versionLabel ?? null,
            scriptTitle: targetScript?.scriptTitle ?? null,
          })),
          readiness,
          confidenceTaxonomy: CORRELATION_CONFIDENCE_TAXONOMY,
          methodologyNote:
            'Combined insights represent observational correlations and creative hypotheses to test—never proven causation.',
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
      const seriesId =
        req.query.seriesId && /^\d+$/.test(String(req.query.seriesId))
          ? Number(req.query.seriesId)
          : undefined;
      const episodeId =
        req.query.episodeId && /^\d+$/.test(String(req.query.episodeId))
          ? Number(req.query.episodeId)
          : undefined;
      const importId =
        req.query.importId && /^\d+$/.test(String(req.query.importId))
          ? Number(req.query.importId)
          : undefined;
      const requestedSource = parseDataSourceParam(req.query.dataSource);

      const dataSourceMeta = await resolveWorkspaceDataSource(
        req.workspace!.id,
        requestedSource,
        seriesId
      );

      const conditions = [eq(aiInsights.workspaceId, req.workspace!.id)];
      if (seriesId) conditions.push(eq(aiInsights.seriesId, seriesId));
      if (episodeId) conditions.push(eq(aiInsights.episodeId, episodeId));
      if (dataSourceMeta.activeSource === 'uploaded') {
        conditions.push(eq(aiInsights.dataSource, 'uploaded'));
      } else if (dataSourceMeta.activeSource === 'demo') {
        conditions.push(eq(aiInsights.dataSource, 'demo'));
      }
      if (importId) {
        conditions.push(eq(aiInsights.importId, importId));
      }

      const rows = await db
        .select({
          insight: aiInsights,
          episodeNumber: episodes.episodeNumber,
          episodeTitle: episodes.title,
          seriesTitle: series.title,
          scriptVersionLabel: scripts.versionLabel,
          scriptTitle: scripts.scriptTitle,
        })
        .from(aiInsights)
        .leftJoin(episodes, eq(aiInsights.episodeId, episodes.id))
        .leftJoin(series, eq(aiInsights.seriesId, series.id))
        .leftJoin(scripts, eq(aiInsights.scriptId, scripts.id))
        .where(and(...conditions))
        .orderBy(desc(aiInsights.createdAt));

      // Build series-level correlation readiness matrix so UI can show exact missing-data reasons
      let readinessSummary: {
        totalEpisodes: number;
        withAnalyticsCount: number;
        withScriptCount: number;
        withAnalysisCount: number;
        readyCount: number;
        episodes: Array<{
          episodeId: number;
          episodeNumber: number;
          episodeTitle: string;
          hasAnalytics: boolean;
          hasRetentionCurve: boolean;
          hasScript: boolean;
          hasScriptAnalysis: boolean;
          canCorrelate: boolean;
          missingRequirements: string[];
          scripts: Array<{
            id: number;
            versionNumber: number;
            versionLabel: string;
            hasAnalysis: boolean;
          }>;
        }>;
      } | null = null;

      if (seriesId) {
        const epRows = await db
          .select()
          .from(episodes)
          .where(and(eq(episodes.seriesId, seriesId), eq(episodes.workspaceId, req.workspace!.id)))
          .orderBy(episodes.episodeNumber);

        const epIds = epRows.map((e) => e.id);
        const metricSummaries = await buildEpisodeMetricSummaries(
          req.workspace!.id,
          req.workspace!.retentionStrongThreshold,
          req.workspace!.retentionWeakThreshold,
          {
            seriesId,
            dataSource: dataSourceMeta.activeSource,
            importId,
          }
        );
        const metricsByEpId = new Map(metricSummaries.map((m) => [m.episodeId, m]));

        const allScripts =
          epIds.length > 0
            ? await db
                .select()
                .from(scripts)
                .where(and(eq(scripts.workspaceId, req.workspace!.id), inArray(scripts.episodeId, epIds)))
                .orderBy(desc(scripts.versionNumber), desc(scripts.createdAt))
            : [];

        const allAnalyses =
          epIds.length > 0
            ? await db
                .select({
                  id: aiScriptAnalyses.id,
                  episodeId: aiScriptAnalyses.episodeId,
                  scriptId: aiScriptAnalyses.scriptId,
                })
                .from(aiScriptAnalyses)
                .where(
                  and(
                    eq(aiScriptAnalyses.workspaceId, req.workspace!.id),
                    inArray(aiScriptAnalyses.episodeId, epIds)
                  )
                )
            : [];

        const analyzedScriptIds = new Set(
          allAnalyses.map((a) => a.scriptId).filter((id): id is number => id !== null)
        );
        const analyzedEpisodeIds = new Set(allAnalyses.map((a) => a.episodeId));

        const episodeReadiness = epRows.map((ep) => {
          const epScripts = allScripts.filter((s) => s.episodeId === ep.id);
          const epMetric = metricsByEpId.get(ep.id) ?? null;
          const hasScript = epScripts.length > 0;
          const hasScriptAnalysis =
            analyzedEpisodeIds.has(ep.id) &&
            (epScripts.some((s) => analyzedScriptIds.has(s.id)) || epScripts.length === 1);

          const check = assessCorrelationReadiness({
            episode: epMetric,
            hasScript,
            hasScriptAnalysis,
            dataSourceLabel: dataSourceMeta.sourceLabel,
            isDemoData: dataSourceMeta.activeSource === 'demo',
            seriesEpisodeCount: metricSummaries.length,
          });

          return {
            episodeId: ep.id,
            episodeNumber: ep.episodeNumber,
            episodeTitle: ep.title,
            hasAnalytics: check.hasAnalytics,
            hasRetentionCurve: check.hasRetentionCurve,
            hasScript: check.hasScript,
            hasScriptAnalysis: check.hasScriptAnalysis,
            canCorrelate: check.canCorrelate,
            missingRequirements: check.missingRequirements,
            scripts: epScripts.map((s) => ({
              id: s.id,
              versionNumber: s.versionNumber,
              versionLabel: s.versionLabel,
              hasAnalysis:
                analyzedScriptIds.has(s.id) ||
                (epScripts.length === 1 && analyzedEpisodeIds.has(ep.id)),
            })),
          };
        });

        readinessSummary = {
          totalEpisodes: episodeReadiness.length,
          withAnalyticsCount: episodeReadiness.filter((e) => e.hasAnalytics).length,
          withScriptCount: episodeReadiness.filter((e) => e.hasScript).length,
          withAnalysisCount: episodeReadiness.filter((e) => e.hasScriptAnalysis).length,
          readyCount: episodeReadiness.filter((e) => e.canCorrelate).length,
          episodes: episodeReadiness,
        };
      }

      return res.json({
        dataSourceMeta,
        confidenceTaxonomy: CORRELATION_CONFIDENCE_TAXONOMY,
        readinessSummary,
        insights: rows.map((r) => ({
          ...r.insight,
          confidenceLevel: normalizeConfidenceLevel(r.insight.confidenceLevel),
          episodeNumber: r.episodeNumber,
          episodeTitle: r.episodeTitle,
          seriesTitle: r.seriesTitle,
          scriptVersionLabel: r.scriptVersionLabel,
          scriptTitle: r.scriptTitle,
          alternativeExplanations: Array.isArray(r.insight.alternativeExplanations)
            ? r.insight.alternativeExplanations
            : [],
          dataLimitations: Array.isArray(r.insight.dataLimitations)
            ? r.insight.dataLimitations
            : [],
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
    baselineScriptId: z.coerce.number().int().positive().optional().nullable(),
    revisedScriptId: z.coerce.number().int().positive().optional().nullable(),
    name: z.string().trim().min(2).max(160),
    changeCategory: z.enum(CREATIVE_CHANGE_CATEGORIES).default('Opening Hook'),
    hypothesis: z.string().trim().min(5).max(1000),
    expectedOutcome: z.string().trim().max(1000).default(''),
    originalVersion: z.string().trim().min(2).max(1000),
    testVersion: z.string().trim().min(2).max(1000),
    primarySuccessMetric: z.string().trim().min(2).max(120).default('Completion Rate (%)'),
    secondaryMetrics: z.array(z.string().trim().min(1).max(120)).max(6).default([]),
    comparisonDesign: z.enum(COMPARISON_DESIGNS).default('Before-and-After Observational Comparison'),
    startDate: z.string().trim().max(30).optional().nullable(),
    endDate: z.string().trim().max(30).optional().nullable(),
    status: z.enum(['Draft', 'Planned', 'Running', 'Completed', 'Archived']).default('Draft'),
    notes: z.string().trim().max(1500).default(''),
  });

  // Lightweight saved script version list for Experiment Lab script-version pickers
  router.get(
    '/episodes/:episodeId/scripts',
    requireAuth,
    requireWorkspace(ALL_ROLES),
    async (req: AuthedRequest, res) => {
      const episodeId = Number(req.params.episodeId);
      if (!Number.isInteger(episodeId) || episodeId <= 0) {
        return res.status(400).json({ error: 'Invalid episode id.' });
      }
      try {
        const wsId = req.workspace!.id;
        const [ep] = await db
          .select({ id: episodes.id })
          .from(episodes)
          .where(and(eq(episodes.id, episodeId), eq(episodes.workspaceId, wsId)))
          .limit(1);
        if (!ep) {
          return res.status(404).json({ error: 'Episode not found in this workspace.' });
        }

        const scriptRows = await db
          .select({
            id: scripts.id,
            scriptTitle: scripts.scriptTitle,
            versionNumber: scripts.versionNumber,
            versionLabel: scripts.versionLabel,
            wordCount: scripts.wordCount,
            estimatedDurationSeconds: scripts.estimatedDurationSeconds,
            fileName: scripts.fileName,
            createdAt: scripts.createdAt,
          })
          .from(scripts)
          .where(and(eq(scripts.episodeId, episodeId), eq(scripts.workspaceId, wsId)))
          .orderBy(desc(scripts.versionNumber), desc(scripts.createdAt));

        const scriptIds = scriptRows.map((s) => s.id);
        const scoreByScriptId = new Map<number, number | null>();
        if (scriptIds.length > 0) {
          const analyses = await db
            .select({
              scriptId: aiScriptAnalyses.scriptId,
              overallScore: aiScriptAnalyses.overallScore,
              createdAt: aiScriptAnalyses.createdAt,
            })
            .from(aiScriptAnalyses)
            .where(
              and(
                eq(aiScriptAnalyses.workspaceId, wsId),
                inArray(aiScriptAnalyses.scriptId, scriptIds)
              )
            )
            .orderBy(desc(aiScriptAnalyses.createdAt));

          for (const a of analyses) {
            if (a.scriptId && !scoreByScriptId.has(a.scriptId)) {
              scoreByScriptId.set(a.scriptId, a.overallScore ?? null);
            }
          }
        }

        return res.json({
          scripts: scriptRows.map((s) => ({
            ...s,
            overallScore: scoreByScriptId.get(s.id) ?? null,
          })),
        });
      } catch (error) {
        console.error('List episode scripts error:', error);
        return res.status(500).json({ error: 'Unable to load episode script versions.' });
      }
    }
  );

  router.get('/experiments', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const wsId = req.workspace!.id;
      const filterSeriesId = req.query.seriesId ? Number(req.query.seriesId) : null;
      const filterStatus = typeof req.query.status === 'string' ? req.query.status : '';
      const filterCategory = typeof req.query.category === 'string' ? req.query.category : '';

      const whereClauses = [eq(experiments.workspaceId, wsId)];
      if (filterSeriesId && Number.isInteger(filterSeriesId)) {
        whereClauses.push(eq(experiments.seriesId, filterSeriesId));
      }
      if (filterStatus && filterStatus !== 'All') {
        whereClauses.push(eq(experiments.status, filterStatus));
      }
      if (filterCategory && filterCategory !== 'All') {
        whereClauses.push(eq(experiments.changeCategory, filterCategory));
      }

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
        .where(and(...whereClauses))
        .orderBy(desc(experiments.createdAt));

      const results = await db
        .select()
        .from(experimentResults)
        .where(eq(experimentResults.workspaceId, wsId))
        .orderBy(desc(experimentResults.recordedAt));

      const linkedScriptIds = Array.from(
        new Set(
          rows
            .flatMap((r) => [r.exp.baselineScriptId, r.exp.revisedScriptId])
            .filter((id): id is number => typeof id === 'number' && id > 0)
        )
      );

      const scriptMetaMap = new Map<
        number,
        {
          id: number;
          scriptTitle: string;
          versionNumber: number;
          versionLabel: string;
          wordCount: number;
          overallScore: number | null;
        }
      >();

      if (linkedScriptIds.length > 0) {
        const linkedScripts = await db
          .select({
            id: scripts.id,
            scriptTitle: scripts.scriptTitle,
            versionNumber: scripts.versionNumber,
            versionLabel: scripts.versionLabel,
            wordCount: scripts.wordCount,
          })
          .from(scripts)
          .where(and(eq(scripts.workspaceId, wsId), inArray(scripts.id, linkedScriptIds)));

        const linkedAnalyses = await db
          .select({
            scriptId: aiScriptAnalyses.scriptId,
            overallScore: aiScriptAnalyses.overallScore,
          })
          .from(aiScriptAnalyses)
          .where(
            and(
              eq(aiScriptAnalyses.workspaceId, wsId),
              inArray(aiScriptAnalyses.scriptId, linkedScriptIds)
            )
          )
          .orderBy(desc(aiScriptAnalyses.createdAt));

        const scoreMap = new Map<number, number | null>();
        for (const a of linkedAnalyses) {
          if (a.scriptId && !scoreMap.has(a.scriptId)) {
            scoreMap.set(a.scriptId, a.overallScore ?? null);
          }
        }

        for (const s of linkedScripts) {
          scriptMetaMap.set(s.id, {
            ...s,
            overallScore: scoreMap.get(s.id) ?? null,
          });
        }
      }

      const resultsByExp = new Map<number, Array<typeof results[number] & { deltaRelativePercent: number | null }>>();
      for (const r of results) {
        const calc = computeExperimentResultDelta(r.baselineValue, r.testValue);
        const enriched = {
          ...r,
          deltaAbsolute: calc.deltaAbsolute,
          deltaRelativePercent:
            typeof r.deltaRelativePercent === 'number'
              ? r.deltaRelativePercent
              : calc.deltaRelativePercent,
        };
        const list = resultsByExp.get(r.experimentId) ?? [];
        list.push(enriched);
        resultsByExp.set(r.experimentId, list);
      }

      const enrichedExperiments = rows.map((r) => {
        const expResults = resultsByExp.get(r.exp.id) ?? [];
        const designMeta = getComparisonDesignMeta(r.exp.comparisonDesign);
        const outcomeSummary = summarizeExperimentOutcomes(expResults, r.exp.comparisonDesign);
        return {
          ...r.exp,
          secondaryMetrics: Array.isArray(r.exp.secondaryMetrics) ? r.exp.secondaryMetrics : [],
          isControlledAbTest: designMeta.isControlledAbTest,
          seriesTitle: r.seriesTitle,
          episodeNumber: r.episodeNumber,
          episodeTitle: r.episodeTitle,
          baselineScript: r.exp.baselineScriptId
            ? scriptMetaMap.get(r.exp.baselineScriptId) ?? null
            : null,
          revisedScript: r.exp.revisedScriptId
            ? scriptMetaMap.get(r.exp.revisedScriptId) ?? null
            : null,
          results: expResults,
          outcomeSummary,
        };
      });

      return res.json({
        experiments: enrichedExperiments,
        summary: {
          total: enrichedExperiments.length,
          runningCount: enrichedExperiments.filter((e) => e.status === 'Running').length,
          completedCount: enrichedExperiments.filter((e) => e.status === 'Completed').length,
          observationalCount: enrichedExperiments.filter((e) => !e.isControlledAbTest).length,
          controlledAbCount: enrichedExperiments.filter((e) => e.isControlledAbTest).length,
        },
        changeCategories: CREATIVE_CHANGE_CATEGORY_META,
        comparisonDesigns: COMPARISON_DESIGNS.map((design) => ({
          design,
          ...COMPARISON_DESIGN_META[design],
        })),
        metricOptions: EXPERIMENT_METRIC_OPTIONS,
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
      const wsId = req.workspace!.id;
      const [sr] = await db
        .select()
        .from(series)
        .where(and(eq(series.id, parsed.data.seriesId), eq(series.workspaceId, wsId)))
        .limit(1);
      if (!sr) return res.status(404).json({ error: 'Selected series not found in this workspace.' });

      if (parsed.data.episodeId) {
        const [ep] = await db
          .select({ id: episodes.id })
          .from(episodes)
          .where(
            and(
              eq(episodes.id, parsed.data.episodeId),
              eq(episodes.seriesId, parsed.data.seriesId),
              eq(episodes.workspaceId, wsId)
            )
          )
          .limit(1);
        if (!ep) {
          return res.status(404).json({ error: 'Selected episode does not belong to this series.' });
        }
      }

      if (
        parsed.data.baselineScriptId &&
        parsed.data.revisedScriptId &&
        parsed.data.baselineScriptId === parsed.data.revisedScriptId
      ) {
        return res
          .status(400)
          .json({ error: 'Original and revised script versions must be two different saved drafts.' });
      }

      for (const sid of [parsed.data.baselineScriptId, parsed.data.revisedScriptId]) {
        if (sid) {
          const [sc] = await db
            .select({ id: scripts.id })
            .from(scripts)
            .where(and(eq(scripts.id, sid), eq(scripts.workspaceId, wsId)))
            .limit(1);
          if (!sc) {
            return res
              .status(404)
              .json({ error: 'Selected script version was not found in this workspace.' });
          }
        }
      }

      const designMeta = getComparisonDesignMeta(parsed.data.comparisonDesign);

      const [created] = await db
        .insert(experiments)
        .values({
          workspaceId: wsId,
          ...parsed.data,
          episodeId: parsed.data.episodeId || null,
          baselineScriptId: parsed.data.baselineScriptId || null,
          revisedScriptId: parsed.data.revisedScriptId || null,
          secondaryMetrics: parsed.data.secondaryMetrics ?? [],
          isControlledAbTest: designMeta.isControlledAbTest,
          isDemoData: false,
          startDate: parsed.data.startDate || null,
          endDate: parsed.data.endDate || null,
          createdByUserId: req.authUser!.id,
        })
        .returning();

      await recordAuditLog({
        workspaceId: wsId,
        userId: req.authUser!.id,
        action: 'experiment.created',
        resourceType: 'experiment',
        resourceId: String(created.id),
        details: {
          name: created.name,
          changeCategory: created.changeCategory,
          comparisonDesign: created.comparisonDesign,
          isControlledAbTest: created.isControlledAbTest,
        },
        ipAddress: req.ip,
      });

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
      const wsId = req.workspace!.id;

      if (
        parsed.data.baselineScriptId &&
        parsed.data.revisedScriptId &&
        parsed.data.baselineScriptId === parsed.data.revisedScriptId
      ) {
        return res
          .status(400)
          .json({ error: 'Original and revised script versions must be two different saved drafts.' });
      }

      for (const sid of [parsed.data.baselineScriptId, parsed.data.revisedScriptId]) {
        if (sid) {
          const [sc] = await db
            .select({ id: scripts.id })
            .from(scripts)
            .where(and(eq(scripts.id, sid), eq(scripts.workspaceId, wsId)))
            .limit(1);
          if (!sc) {
            return res
              .status(404)
              .json({ error: 'Selected script version was not found in this workspace.' });
          }
        }
      }

      const updatePayload: Record<string, any> = {
        ...parsed.data,
        updatedAt: new Date(),
      };
      if (parsed.data.comparisonDesign) {
        updatePayload.isControlledAbTest = getComparisonDesignMeta(
          parsed.data.comparisonDesign
        ).isControlledAbTest;
      }

      const [updated] = await db
        .update(experiments)
        .set(updatePayload)
        .where(and(eq(experiments.id, expId), eq(experiments.workspaceId, wsId)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Experiment not found.' });

      await recordAuditLog({
        workspaceId: wsId,
        userId: req.authUser!.id,
        action: 'experiment.updated',
        resourceType: 'experiment',
        resourceId: String(updated.id),
        details: { status: updated.status, changeCategory: updated.changeCategory },
        ipAddress: req.ip,
      });

      return res.json({ experiment: updated });
    } catch (error) {
      console.error('Update experiment error:', error);
      return res.status(500).json({ error: 'Unable to update experiment.' });
    }
  });

  router.delete('/experiments/:id', requireAuth, requireWorkspace(CREATOR_ROLES), async (req: AuthedRequest, res) => {
    const expId = Number(req.params.id);
    if (!Number.isInteger(expId) || expId <= 0) {
      return res.status(400).json({ error: 'Invalid experiment id.' });
    }
    try {
      const wsId = req.workspace!.id;
      const [deleted] = await db
        .delete(experiments)
        .where(and(eq(experiments.id, expId), eq(experiments.workspaceId, wsId)))
        .returning();
      if (!deleted) return res.status(404).json({ error: 'Experiment not found.' });

      await recordAuditLog({
        workspaceId: wsId,
        userId: req.authUser!.id,
        action: 'experiment.deleted',
        resourceType: 'experiment',
        resourceId: String(expId),
        details: { name: deleted.name },
        ipAddress: req.ip,
      });

      return res.json({ deleted: true, id: expId });
    } catch (error) {
      console.error('Delete experiment error:', error);
      return res.status(500).json({ error: 'Unable to delete experiment.' });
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
        metricUnit: z.enum(['%', 'sec', 'USD', 'count']).default('%'),
        baselineValue: z.coerce.number().finite(),
        testValue: z.coerce.number().finite(),
        sampleSizeBaseline: z.coerce.number().int().min(1).optional().nullable(),
        sampleSizeTest: z.coerce.number().int().min(1).optional().nullable(),
        notes: z.string().trim().max(500).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!Number.isInteger(expId) || !parsed.success) {
        return res.status(400).json({ error: 'Invalid experiment result values.' });
      }
      try {
        const wsId = req.workspace!.id;
        const [exp] = await db
          .select()
          .from(experiments)
          .where(and(eq(experiments.id, expId), eq(experiments.workspaceId, wsId)))
          .limit(1);
        if (!exp) return res.status(404).json({ error: 'Experiment not found.' });

        const calc = computeExperimentResultDelta(parsed.data.baselineValue, parsed.data.testValue);
        const designMeta = getComparisonDesignMeta(exp.comparisonDesign);

        const [saved] = await db
          .insert(experimentResults)
          .values({
            workspaceId: wsId,
            experimentId: expId,
            metricName: parsed.data.metricName,
            metricUnit: parsed.data.metricUnit,
            baselineValue: parsed.data.baselineValue,
            testValue: parsed.data.testValue,
            deltaAbsolute: calc.deltaAbsolute,
            deltaRelativePercent: calc.deltaRelativePercent,
            comparisonIntegrityLabel: designMeta.integrityLabel,
            sampleSizeBaseline: parsed.data.sampleSizeBaseline ?? null,
            sampleSizeTest: parsed.data.sampleSizeTest ?? null,
            notes: parsed.data.notes,
          })
          .returning();

        await recordAuditLog({
          workspaceId: wsId,
          userId: req.authUser!.id,
          action: 'experiment.result_logged',
          resourceType: 'experiment_result',
          resourceId: String(saved.id),
          details: {
            experimentId: expId,
            metricName: saved.metricName,
            deltaAbsolute: saved.deltaAbsolute,
            deltaRelativePercent: saved.deltaRelativePercent,
          },
          ipAddress: req.ip,
        });

        return res.status(201).json({ result: saved });
      } catch (error) {
        console.error('Log experiment result error:', error);
        return res.status(500).json({ error: 'Unable to log experiment result.' });
      }
    }
  );

  router.delete(
    '/experiments/:id/results/:resultId',
    requireAuth,
    requireWorkspace(ANALYST_ROLES),
    async (req: AuthedRequest, res) => {
      const expId = Number(req.params.id);
      const resultId = Number(req.params.resultId);
      if (!Number.isInteger(expId) || !Number.isInteger(resultId)) {
        return res.status(400).json({ error: 'Invalid result identifier.' });
      }
      try {
        const wsId = req.workspace!.id;
        const [deleted] = await db
          .delete(experimentResults)
          .where(
            and(
              eq(experimentResults.id, resultId),
              eq(experimentResults.experimentId, expId),
              eq(experimentResults.workspaceId, wsId)
            )
          )
          .returning();
        if (!deleted) return res.status(404).json({ error: 'Experiment result not found.' });
        return res.json({ deleted: true, id: resultId });
      } catch (error) {
        console.error('Delete experiment result error:', error);
        return res.status(500).json({ error: 'Unable to delete experiment result.' });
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
      dataSource: z.enum(['uploaded', 'demo', 'all']).optional(),
      importId: z.coerce.number().int().positive().optional().nullable(),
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

      const dataSourceMeta = await resolveWorkspaceDataSource(
        wsId,
        parsed.data.dataSource,
        parsed.data.seriesId ?? undefined
      );

      const summaries = await buildEpisodeMetricSummaries(
        wsId,
        req.workspace!.retentionStrongThreshold,
        req.workspace!.retentionWeakThreshold,
        {
          seriesId: parsed.data.seriesId ?? undefined,
          episodeIds: parsed.data.episodeId ? [parsed.data.episodeId] : undefined,
          dataSource: parsed.data.importId ? undefined : dataSourceMeta.activeSource,
          importId: parsed.data.importId ?? undefined,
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
        dataSource: dataSourceMeta.sourceLabel,
        kpis: {
          totalViews: seriesStats.totalViews,
          avgCompletionRate: seriesStats.meanCompletionRate,
          avgRetentionPercent: seriesStats.meanRetentionPercent,
          avgContinuationRate: seriesStats.meanContinuationRate,
          avgRewatchRate: seriesStats.meanRewatchRate,
          paywallConversionRate: seriesStats.overallPaywallConversionRate,
          totalRevenue: seriesStats.totalRevenue,
          episodesIncluded: summaries.length,
        },
        episodes: summaries.map((e) => ({
          episodeNumber: e.episodeNumber,
          episodeTitle: e.episodeTitle,
          views: e.views,
          completionRate: e.completionRate,
          averageRetentionPercent: e.averageRetentionPercent,
          rewatchRate: e.rewatchRate,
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

  // ==========================================================================
  // PILOT READINESS, CONTEXTUAL FEEDBACK & DATA PRIVACY / DELETION
  // ==========================================================================
  router.get('/pilot/status', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const wsId = req.workspace!.id;
      const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, wsId)).limit(1);

      const [
        importsRows,
        seriesRows,
        scriptRows,
        analysesRows,
        insightsRows,
        expRows,
        expResultRows,
        reportRows,
        feedbackRows,
        memberRows,
      ] = await Promise.all([
        db
          .select({ id: analyticsImports.id, isDemoData: analyticsImports.isDemoData })
          .from(analyticsImports)
          .where(eq(analyticsImports.workspaceId, wsId)),
        db
          .select({ id: series.id, isDemoData: series.isDemoData })
          .from(series)
          .where(eq(series.workspaceId, wsId)),
        db
          .select({
            id: scripts.id,
            versionNumber: scripts.versionNumber,
            fileName: scripts.fileName,
            seriesIsDemo: series.isDemoData,
          })
          .from(scripts)
          .innerJoin(episodes, eq(scripts.episodeId, episodes.id))
          .innerJoin(series, eq(episodes.seriesId, series.id))
          .where(eq(scripts.workspaceId, wsId)),
        db
          .select({ id: aiScriptAnalyses.id, isDemoData: aiScriptAnalyses.isDemoData })
          .from(aiScriptAnalyses)
          .where(eq(aiScriptAnalyses.workspaceId, wsId)),
        db
          .select({
            id: aiInsights.id,
            isDemoData: aiInsights.isDemoData,
            dataSource: aiInsights.dataSource,
          })
          .from(aiInsights)
          .where(eq(aiInsights.workspaceId, wsId)),
        db
          .select({ id: experiments.id, isDemoData: experiments.isDemoData })
          .from(experiments)
          .where(eq(experiments.workspaceId, wsId)),
        db
          .select({ id: experimentResults.id, expIsDemo: experiments.isDemoData })
          .from(experimentResults)
          .innerJoin(experiments, eq(experimentResults.experimentId, experiments.id))
          .where(eq(experimentResults.workspaceId, wsId)),
        db
          .select({ id: reports.id })
          .from(reports)
          .where(eq(reports.workspaceId, wsId)),
        db
          .select({
            id: pilotFeedback.id,
            rating: pilotFeedback.rating,
            category: pilotFeedback.category,
            status: pilotFeedback.status,
            wouldUseWeekly: pilotFeedback.wouldUseWeekly,
          })
          .from(pilotFeedback)
          .where(eq(pilotFeedback.workspaceId, wsId)),
        db
          .select({ id: workspaceMembers.id })
          .from(workspaceMembers)
          .where(eq(workspaceMembers.workspaceId, wsId)),
      ]);

      const isDemoSeedScript = (s: {
        versionNumber: number;
        fileName: string;
        seriesIsDemo: boolean;
      }) => s.seriesIsDemo && s.versionNumber === 1 && s.fileName.startsWith('the_last_promise_ep');

      const readiness = evaluatePilotReadiness({
        isDemoWorkspace: Boolean(ws?.isDemo),
        uploadedCsvImports: importsRows.filter((i) => !i.isDemoData).length,
        demoCsvImports: importsRows.filter((i) => i.isDemoData).length,
        studioSeriesCount: seriesRows.filter((s) => !s.isDemoData).length,
        demoSeriesCount: seriesRows.filter((s) => s.isDemoData).length,
        studioScriptsCount: scriptRows.filter((s) => !isDemoSeedScript(s)).length,
        demoScriptsCount: scriptRows.filter((s) => isDemoSeedScript(s)).length,
        studioAnalysesCount: analysesRows.filter((a) => !a.isDemoData).length,
        demoAnalysesCount: analysesRows.filter((a) => a.isDemoData).length,
        studioCorrelationsCount: insightsRows.filter(
          (i) => !i.isDemoData && i.dataSource !== 'demo'
        ).length,
        demoCorrelationsCount: insightsRows.filter(
          (i) => i.isDemoData || i.dataSource === 'demo'
        ).length,
        studioExperimentsCount: expRows.filter((e) => !e.isDemoData).length,
        demoExperimentsCount: expRows.filter((e) => e.isDemoData).length,
        studioExperimentResultsCount: expResultRows.filter((r) => !r.expIsDemo).length,
        demoExperimentResultsCount: expResultRows.filter((r) => r.expIsDemo).length,
        reportsCount: reportRows.length,
        feedbackCount: feedbackRows.length,
        activeMembersCount: memberRows.length,
      });

      const feedbackSummary = summarizePilotFeedback(feedbackRows);

      return res.json({
        readiness,
        feedbackSummary,
        feedbackCategories: PILOT_FEEDBACK_CATEGORIES,
      });
    } catch (error) {
      console.error('Pilot status error:', error);
      return res.status(500).json({ error: 'Unable to compute pilot readiness status.' });
    }
  });

  router.get('/pilot/feedback', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    try {
      const wsId = req.workspace!.id;
      const rows = await db
        .select({
          feedback: pilotFeedback,
          authorName: users.name,
          authorEmail: users.email,
        })
        .from(pilotFeedback)
        .leftJoin(users, eq(pilotFeedback.userId, users.id))
        .where(eq(pilotFeedback.workspaceId, wsId))
        .orderBy(desc(pilotFeedback.createdAt))
        .limit(100);

      const items = rows.map((r) => ({
        ...r.feedback,
        authorName: r.authorName || 'Workspace Member',
        authorEmail: r.authorEmail || '',
      }));

      return res.json({
        feedback: items,
        summary: summarizePilotFeedback(items),
        categories: PILOT_FEEDBACK_CATEGORIES,
        statuses: PILOT_FEEDBACK_STATUSES,
      });
    } catch (error) {
      console.error('List pilot feedback error:', error);
      return res.status(500).json({ error: 'Unable to load pilot feedback.' });
    }
  });

  router.post('/pilot/feedback', requireAuth, requireWorkspace(ALL_ROLES), async (req: AuthedRequest, res) => {
    const schema = z.object({
      pagePath: z.string().trim().min(1).max(200).default('/'),
      pageTitle: z.string().trim().min(1).max(120).default('Overview'),
      contextEntityType: z.string().trim().max(60).optional().nullable(),
      contextEntityId: z.string().trim().max(80).optional().nullable(),
      contextLabel: z.string().trim().max(200).optional().nullable(),
      category: z.enum(PILOT_FEEDBACK_CATEGORIES).default('Usefulness'),
      rating: z.coerce.number().int().min(1).max(5),
      wouldUseWeekly: z.boolean().optional().nullable(),
      comment: z.string().trim().min(5, 'Please include at least 5 characters of feedback.').max(2000),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message || 'Invalid pilot feedback submission.' });
    }

    try {
      const wsId = req.workspace!.id;
      const [created] = await db
        .insert(pilotFeedback)
        .values({
          workspaceId: wsId,
          userId: req.authUser!.id,
          pagePath: parsed.data.pagePath,
          pageTitle: parsed.data.pageTitle,
          contextEntityType: parsed.data.contextEntityType || null,
          contextEntityId: parsed.data.contextEntityId || null,
          contextLabel: parsed.data.contextLabel || null,
          category: parsed.data.category,
          rating: parsed.data.rating,
          wouldUseWeekly:
            typeof parsed.data.wouldUseWeekly === 'boolean' ? parsed.data.wouldUseWeekly : null,
          comment: parsed.data.comment,
          status: 'Open',
        })
        .returning();

      await recordAuditLog({
        workspaceId: wsId,
        userId: req.authUser!.id,
        action: 'pilot.feedback_submitted',
        resourceType: 'pilot_feedback',
        resourceId: String(created.id),
        details: {
          pagePath: created.pagePath,
          category: created.category,
          rating: created.rating,
        },
        ipAddress: req.ip,
      });

      return res.status(201).json({ feedback: created });
    } catch (error) {
      console.error('Submit pilot feedback error:', error);
      return res.status(500).json({ error: 'Unable to submit pilot feedback.' });
    }
  });

  router.put('/pilot/feedback/:id', requireAuth, requireWorkspace(ADMIN_ROLES), async (req: AuthedRequest, res) => {
    const fbId = Number(req.params.id);
    const schema = z.object({
      status: z.enum(PILOT_FEEDBACK_STATUSES),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(fbId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid feedback status update.' });
    }
    try {
      const wsId = req.workspace!.id;
      const [updated] = await db
        .update(pilotFeedback)
        .set({ status: parsed.data.status })
        .where(and(eq(pilotFeedback.id, fbId), eq(pilotFeedback.workspaceId, wsId)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Feedback record not found.' });
      return res.json({ feedback: updated });
    } catch (error) {
      console.error('Update pilot feedback error:', error);
      return res.status(500).json({ error: 'Unable to update feedback status.' });
    }
  });

  router.post(
    '/workspaces/current/purge-data',
    requireAuth,
    requireWorkspace(ADMIN_ROLES),
    async (req: AuthedRequest, res) => {
      const schema = z.object({
        scope: z.enum(['uploaded_data', 'all_workspace_data']),
        confirmationText: z.literal('DELETE', {
          message: 'Type DELETE exactly to confirm permanent data removal.',
        }),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ error: parsed.error.issues[0]?.message || 'Confirmation required.' });
      }

      try {
        const wsId = req.workspace!.id;
        const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, wsId)).limit(1);
        if (!ws) return res.status(404).json({ error: 'Workspace not found.' });

        if (parsed.data.scope === 'all_workspace_data' && ws.isDemo) {
          return res.status(400).json({
            error:
              'The shared Simulated Demo Studio cannot be wiped completely. Use "Delete Uploaded Studio Data" to remove custom uploads from this workspace, or create a dedicated Studio Workspace.',
          });
        }

        const deletedSummary: Record<string, number> = {};

        if (parsed.data.scope === 'uploaded_data') {
          const delInsights = await db
            .delete(aiInsights)
            .where(and(eq(aiInsights.workspaceId, wsId), eq(aiInsights.isDemoData, false)))
            .returning({ id: aiInsights.id });
          const delAnalyses = await db
            .delete(aiScriptAnalyses)
            .where(
              and(eq(aiScriptAnalyses.workspaceId, wsId), eq(aiScriptAnalyses.isDemoData, false))
            )
            .returning({ id: aiScriptAnalyses.id });
          const delExps = await db
            .delete(experiments)
            .where(and(eq(experiments.workspaceId, wsId), eq(experiments.isDemoData, false)))
            .returning({ id: experiments.id });
          const delAnalytics = await db
            .delete(episodeAnalytics)
            .where(
              and(eq(episodeAnalytics.workspaceId, wsId), eq(episodeAnalytics.isDemoData, false))
            )
            .returning({ id: episodeAnalytics.id });
          const delImports = await db
            .delete(analyticsImports)
            .where(
              and(eq(analyticsImports.workspaceId, wsId), eq(analyticsImports.isDemoData, false))
            )
            .returning({ id: analyticsImports.id });
          const delSeries = await db
            .delete(series)
            .where(and(eq(series.workspaceId, wsId), eq(series.isDemoData, false)))
            .returning({ id: series.id });
          const delFeedback = await db
            .delete(pilotFeedback)
            .where(eq(pilotFeedback.workspaceId, wsId))
            .returning({ id: pilotFeedback.id });

          deletedSummary.series = delSeries.length;
          deletedSummary.analyticsImports = delImports.length;
          deletedSummary.episodeAnalytics = delAnalytics.length;
          deletedSummary.aiScriptAnalyses = delAnalyses.length;
          deletedSummary.aiInsights = delInsights.length;
          deletedSummary.experiments = delExps.length;
          deletedSummary.pilotFeedback = delFeedback.length;
        } else {
          // all_workspace_data on a non-demo studio workspace
          const delSeries = await db
            .delete(series)
            .where(eq(series.workspaceId, wsId))
            .returning({ id: series.id });
          const delImports = await db
            .delete(analyticsImports)
            .where(eq(analyticsImports.workspaceId, wsId))
            .returning({ id: analyticsImports.id });
          const delReports = await db
            .delete(reports)
            .where(eq(reports.workspaceId, wsId))
            .returning({ id: reports.id });
          const delFeedback = await db
            .delete(pilotFeedback)
            .where(eq(pilotFeedback.workspaceId, wsId))
            .returning({ id: pilotFeedback.id });

          deletedSummary.series = delSeries.length;
          deletedSummary.analyticsImports = delImports.length;
          deletedSummary.reports = delReports.length;
          deletedSummary.pilotFeedback = delFeedback.length;
        }

        await recordAuditLog({
          workspaceId: wsId,
          userId: req.authUser!.id,
          action: 'workspace.data_purged',
          resourceType: 'workspace',
          resourceId: String(wsId),
          details: { scope: parsed.data.scope, deletedSummary },
          ipAddress: req.ip,
        });

        return res.json({
          purged: true,
          scope: parsed.data.scope,
          deletedSummary,
        });
      } catch (error) {
        console.error('Purge workspace data error:', error);
        return res.status(500).json({ error: 'Unable to delete workspace data.' });
      }
    }
  );

  return router;
}
