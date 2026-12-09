import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Users (supports both Firebase Auth UIDs and local email/password accounts)
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    name: text('name').notNull(),
    passwordHash: text('password_hash'),
    avatarUrl: text('avatar_url'),
    resetTokenHash: text('reset_token_hash'),
    resetTokenExpiresAt: timestamp('reset_token_expires_at'),
    onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_users_email').on(table.email)]
);

// 2. Workspaces (studio-level data isolation)
export const workspaces = pgTable(
  'workspaces',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    studioType: text('studio_type').notNull().default('Microdrama Production Studio'),
    country: text('country').notNull().default('India'),
    primaryLanguage: text('primary_language').notNull().default('Tamil'),
    seriesCountEstimate: text('series_count_estimate').notNull().default('3-5'),
    teamSize: text('team_size').notNull().default('6-20'),
    mainObjective: text('main_objective').notNull().default('Improve episode-to-episode retention'),
    isDemo: boolean('is_demo').notNull().default(false),
    retentionStrongThreshold: doublePrecision('retention_strong_threshold').notNull().default(65),
    retentionWeakThreshold: doublePrecision('retention_weak_threshold').notNull().default(45),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_workspaces_slug').on(table.slug)]
);

// 3. Workspace Members (RBAC: Owner, Admin, Analyst, Writer, Viewer)
export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('Viewer'), // Owner | Admin | Analyst | Writer | Viewer
    status: text('status').notNull().default('active'), // active | invited
    invitedEmail: text('invited_email'),
    invitedByUserId: integer('invited_by_user_id'),
    lastActiveAt: timestamp('last_active_at').defaultNow(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_workspace_member').on(table.workspaceId, table.userId),
    index('idx_wm_workspace').on(table.workspaceId),
    index('idx_wm_user').on(table.userId),
  ]
);

// 4. Series
export const series = pgTable(
  'series',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    genre: text('genre').notNull().default('Drama'),
    language: text('language').notNull().default('English'),
    format: text('format').notNull().default('Vertical microdrama'),
    plannedEpisodes: integer('planned_episodes').notNull().default(12),
    releaseDate: text('release_date'),
    targetAudience: text('target_audience').notNull().default('18-34 Mobile-First'),
    platform: text('platform').notNull().default('Vertical OTT App'),
    coverImage: text('cover_image'),
    status: text('status').notNull().default('Active'), // Active | In Production | Completed | Draft
    isDemoData: boolean('is_demo_data').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_series_workspace').on(table.workspaceId)]
);

// 5. Episodes
export const episodes = pgTable(
  'episodes',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    seriesId: integer('series_id')
      .notNull()
      .references(() => series.id, { onDelete: 'cascade' }),
    episodeNumber: integer('episode_number').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    durationSeconds: integer('duration_seconds').notNull().default(120),
    releaseDate: text('release_date'),
    openingHook: text('opening_hook').notNull().default(''),
    mainConflict: text('main_conflict').notNull().default(''),
    emotionalTurningPoint: text('emotional_turning_point').notNull().default(''),
    reveal: text('reveal').notNull().default(''),
    cliffhanger: text('cliffhanger').notNull().default(''),
    endingType: text('ending_type').notNull().default('Cliffhanger'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_series_episode_number').on(table.seriesId, table.episodeNumber),
    index('idx_episodes_workspace').on(table.workspaceId),
    index('idx_episodes_series').on(table.seriesId),
  ]
);

// 6. Scripts (multi-version screenplay repository per episode)
export const scripts = pgTable(
  'scripts',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    episodeId: integer('episode_id')
      .notNull()
      .references(() => episodes.id, { onDelete: 'cascade' }),
    scriptTitle: text('script_title').notNull().default('Untitled Script'),
    versionNumber: integer('version_number').notNull().default(1),
    versionLabel: text('version_label').notNull().default('v1 — Original Draft'),
    estimatedDurationSeconds: integer('estimated_duration_seconds'),
    fileName: text('file_name').notNull(),
    fileType: text('file_type').notNull().default('txt'), // txt | pdf | docx
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    extractedText: text('extracted_text').notNull(),
    wordCount: integer('word_count').notNull().default(0),
    validationStatus: text('validation_status').notNull().default('valid'), // valid | warning
    validationNotes: text('validation_notes'),
    isActive: boolean('is_active').notNull().default(true),
    uploadedByUserId: integer('uploaded_by_user_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_scripts_workspace').on(table.workspaceId),
    index('idx_scripts_episode').on(table.episodeId),
    index('idx_scripts_ep_ver').on(table.episodeId, table.versionNumber),
  ]
);

// 7. Analytics Imports
export const analyticsImports = pgTable(
  'analytics_imports',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    seriesId: integer('series_id').references(() => series.id, { onDelete: 'set null' }),
    fileName: text('file_name').notNull(),
    datasetLabel: text('dataset_label').notNull().default('Uploaded Dataset'),
    contentHash: text('content_hash'),
    rowCount: integer('row_count').notNull().default(0),
    validRows: integer('valid_rows').notNull().default(0),
    warningRows: integer('warning_rows').notNull().default(0),
    errorRows: integer('error_rows').notNull().default(0),
    validationSummary: jsonb('validation_summary'),
    status: text('status').notNull().default('completed'),
    isDemoData: boolean('is_demo_data').notNull().default(false),
    uploadedByUserId: integer('uploaded_by_user_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_imports_workspace').on(table.workspaceId),
    index('idx_imports_hash').on(table.workspaceId, table.contentHash),
  ]
);

// 8. Episode Analytics (imported & measured metrics — missing optional fields stay null, never fabricated)
export const episodeAnalytics = pgTable(
  'episode_analytics',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    seriesId: integer('series_id')
      .notNull()
      .references(() => series.id, { onDelete: 'cascade' }),
    episodeId: integer('episode_id')
      .notNull()
      .references(() => episodes.id, { onDelete: 'cascade' }),
    importId: integer('import_id').references(() => analyticsImports.id, { onDelete: 'set null' }),
    date: text('date').notNull(), // YYYY-MM-DD
    views: integer('views').notNull(),
    uniqueViewers: integer('unique_viewers'),
    completedViews: integer('completed_views'),
    nextEpisodeViews: integer('next_episode_views'),
    rewatches: integer('rewatches'),
    averageWatchDurationSeconds: doublePrecision('average_watch_duration_seconds'),
    episodeDurationSeconds: doublePrecision('episode_duration_seconds'),
    completionRate: doublePrecision('completion_rate'), // 0 - 100
    averageRetentionPercent: doublePrecision('average_retention_percent'), // 0 - 100 or null
    rewatchRate: doublePrecision('rewatch_rate'), // 0 - 100 or null
    nextEpisodeContinuationRate: doublePrecision('next_episode_continuation_rate'), // 0 - 100 or null
    paywallViews: integer('paywall_views'),
    paidConversions: integer('paid_conversions'),
    revenue: doublePrecision('revenue'),
    isDemoData: boolean('is_demo_data').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_episode_analytics_date').on(table.episodeId, table.date),
    index('idx_ea_workspace').on(table.workspaceId),
    index('idx_ea_series').on(table.seriesId),
    index('idx_ea_episode').on(table.episodeId),
  ]
);

// 9. Retention Points (timestamped audience retention checkpoints)
export const retentionPoints = pgTable(
  'retention_points',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    episodeAnalyticsId: integer('episode_analytics_id')
      .notNull()
      .references(() => episodeAnalytics.id, { onDelete: 'cascade' }),
    episodeId: integer('episode_id')
      .notNull()
      .references(() => episodes.id, { onDelete: 'cascade' }),
    label: text('label').notNull(), // e.g., '0s', '10s', '25%', '50%', '75%', '100%'
    positionPercent: doublePrecision('position_percent').notNull(), // 0..100
    timestampSeconds: doublePrecision('timestamp_seconds'),
    retentionPercent: doublePrecision('retention_percent').notNull(), // 0..100
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_rp_workspace').on(table.workspaceId),
    index('idx_rp_ea').on(table.episodeAnalyticsId),
    index('idx_rp_episode').on(table.episodeId),
  ]
);

// 10. AI Script Analyses (structured 8-dimension Gemini editorial assessments)
export const aiScriptAnalyses = pgTable(
  'ai_script_analyses',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    episodeId: integer('episode_id')
      .notNull()
      .references(() => episodes.id, { onDelete: 'cascade' }),
    scriptId: integer('script_id').references(() => scripts.id, { onDelete: 'set null' }),
    scriptVersionNumber: integer('script_version_number').notNull().default(1),
    modelName: text('model_name').notNull().default('gemini-4-hydrogen'),
    rubricVersion: text('rubric_version').notNull().default('v2.0'),
    overallScore: doublePrecision('overall_score'),
    episodeSummary: text('episode_summary').notNull(),
    openingHook: jsonb('opening_hook').notNull(),
    conflict: jsonb('conflict').notNull(),
    emotionalEngagement: jsonb('emotional_engagement').notNull(),
    pacing: jsonb('pacing').notNull(),
    characterDevelopment: jsonb('character_development'),
    dialogueQuality: jsonb('dialogue_quality'),
    cliffhanger: jsonb('cliffhanger').notNull(),
    episodeStructure: jsonb('episode_structure').notNull(),
    strengths: jsonb('strengths').notNull(),
    weaknesses: jsonb('weaknesses').notNull(),
    suggestedExperiments: jsonb('suggested_experiments').notNull(),
    isDemoData: boolean('is_demo_data').notNull().default(false),
    createdByUserId: integer('created_by_user_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_ai_analysis_workspace').on(table.workspaceId),
    index('idx_ai_analysis_episode').on(table.episodeId),
    index('idx_ai_analysis_script').on(table.scriptId),
  ]
);

// 11. Combined Script + Audience Intelligence Insights (observational correlations & testable hypotheses)
export const aiInsights = pgTable(
  'ai_insights',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    seriesId: integer('series_id').references(() => series.id, { onDelete: 'cascade' }),
    episodeId: integer('episode_id').references(() => episodes.id, { onDelete: 'cascade' }),
    scriptId: integer('script_id').references(() => scripts.id, { onDelete: 'set null' }),
    scriptVersionNumber: integer('script_version_number'),
    analysisId: integer('analysis_id').references(() => aiScriptAnalyses.id, { onDelete: 'set null' }),
    importId: integer('import_id').references(() => analyticsImports.id, { onDelete: 'set null' }),
    dataSource: text('data_source').notNull().default('uploaded'), // uploaded | demo
    datasetLabel: text('dataset_label'),
    insightCategory: text('insight_category').notNull().default('correlation'), // measured | correlation | hypothesis
    title: text('title').notNull(),
    measuredEvidence: text('measured_evidence').notNull(),
    scriptEvidence: text('script_evidence').notNull(),
    combinedInterpretation: text('combined_interpretation').notNull(),
    confidenceLevel: text('confidence_level').notNull().default('Moderate evidence'), // Low evidence | Moderate evidence | Strong observational support
    alternativeExplanations: jsonb('alternative_explanations'),
    dataLimitations: jsonb('data_limitations'),
    suggestedExperiment: text('suggested_experiment').notNull(),
    isDemoData: boolean('is_demo_data').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_ai_insights_workspace').on(table.workspaceId),
    index('idx_ai_insights_episode').on(table.episodeId),
    index('idx_ai_insights_script').on(table.scriptId),
  ]
);

// 12. Experiments
export const experiments = pgTable(
  'experiments',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    seriesId: integer('series_id')
      .notNull()
      .references(() => series.id, { onDelete: 'cascade' }),
    episodeId: integer('episode_id').references(() => episodes.id, { onDelete: 'set null' }),
    baselineScriptId: integer('baseline_script_id').references(() => scripts.id, {
      onDelete: 'set null',
    }),
    revisedScriptId: integer('revised_script_id').references(() => scripts.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    changeCategory: text('change_category').notNull().default('Opening Hook'),
    hypothesis: text('hypothesis').notNull(),
    expectedOutcome: text('expected_outcome').notNull().default(''),
    originalVersion: text('original_version').notNull(),
    testVersion: text('test_version').notNull(),
    primarySuccessMetric: text('primary_success_metric').notNull().default('Completion Rate'),
    secondaryMetrics: jsonb('secondary_metrics').notNull().default([]),
    comparisonDesign: text('comparison_design')
      .notNull()
      .default('Before-and-After Observational Comparison'),
    isControlledAbTest: boolean('is_controlled_ab_test').notNull().default(false),
    isDemoData: boolean('is_demo_data').notNull().default(false),
    startDate: text('start_date'),
    endDate: text('end_date'),
    status: text('status').notNull().default('Draft'), // Draft | Planned | Running | Completed | Archived
    notes: text('notes').notNull().default(''),
    createdByUserId: integer('created_by_user_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_experiments_workspace').on(table.workspaceId),
    index('idx_experiments_category').on(table.workspaceId, table.changeCategory),
  ]
);

// 13. Experiment Results
export const experimentResults = pgTable(
  'experiment_results',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    experimentId: integer('experiment_id')
      .notNull()
      .references(() => experiments.id, { onDelete: 'cascade' }),
    metricName: text('metric_name').notNull(),
    metricUnit: text('metric_unit').notNull().default('%'),
    baselineValue: doublePrecision('baseline_value').notNull(),
    testValue: doublePrecision('test_value').notNull(),
    deltaAbsolute: doublePrecision('delta_absolute').notNull(),
    deltaRelativePercent: doublePrecision('delta_relative_percent'),
    comparisonIntegrityLabel: text('comparison_integrity_label')
      .notNull()
      .default('Observational Comparison (Not Randomized A/B)'),
    sampleSizeBaseline: integer('sample_size_baseline'),
    sampleSizeTest: integer('sample_size_test'),
    notes: text('notes').notNull().default(''),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (table) => [index('idx_exp_results_exp').on(table.experimentId)]
);

// 14. Reports
export const reports = pgTable(
  'reports',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    seriesId: integer('series_id').references(() => series.id, { onDelete: 'set null' }),
    episodeId: integer('episode_id').references(() => episodes.id, { onDelete: 'set null' }),
    reportType: text('report_type').notNull(),
    title: text('title').notNull(),
    dateRangeLabel: text('date_range_label').notNull().default('All Available Dates'),
    payload: jsonb('payload').notNull(),
    createdByUserId: integer('created_by_user_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_reports_workspace').on(table.workspaceId)]
);

// 15. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    category: text('category').notNull().default('analytics'), // analytics | ai | experiment | team
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_notifications_workspace').on(table.workspaceId)]
);

// 16. Subscriptions
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .unique()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    planName: text('plan_name').notNull().default('Studio Pro'),
    billingCycle: text('billing_cycle').notNull().default('Monthly'),
    seatLimit: integer('seat_limit').notNull().default(15),
    aiAnalysesMonthlyLimit: integer('ai_analyses_monthly_limit').notNull().default(250),
    aiAnalysesUsed: integer('ai_analyses_used').notNull().default(14),
    status: text('status').notNull().default('Active'),
    renewalDate: text('renewal_date').notNull().default('2027-01-08'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_subscriptions_workspace').on(table.workspaceId)]
);

// 17. Audit Logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    details: jsonb('details'),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_workspace').on(table.workspaceId),
    index('idx_audit_created').on(table.createdAt),
  ]
);

// 18. Pilot Feedback (contextual studio feedback linked to active page/analysis)
export const pilotFeedback = pgTable(
  'pilot_feedback',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    pagePath: text('page_path').notNull().default('/'),
    pageTitle: text('page_title').notNull().default('Overview'),
    contextEntityType: text('context_entity_type'),
    contextEntityId: text('context_entity_id'),
    contextLabel: text('context_label'),
    category: text('category').notNull().default('Usefulness'), // Usefulness | Accuracy | Data Quality | Feature Request | Bug / Issue
    rating: integer('rating').notNull(), // 1..5
    wouldUseWeekly: boolean('would_use_weekly'),
    comment: text('comment').notNull(),
    status: text('status').notNull().default('Open'), // Open | Reviewed | Resolved
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_pilot_feedback_workspace').on(table.workspaceId),
    index('idx_pilot_feedback_created').on(table.createdAt),
  ]
);

// Relations
export const workspacesRelations = relations(workspaces, ({ many, one }) => ({
  members: many(workspaceMembers),
  seriesList: many(series),
  subscription: one(subscriptions, {
    fields: [workspaces.id],
    references: [subscriptions.workspaceId],
  }),
}));

export const seriesRelations = relations(series, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [series.workspaceId],
    references: [workspaces.id],
  }),
  episodes: many(episodes),
}));

export const episodesRelations = relations(episodes, ({ one, many }) => ({
  series: one(series, {
    fields: [episodes.seriesId],
    references: [series.id],
  }),
  scripts: many(scripts),
  analytics: many(episodeAnalytics),
  aiAnalyses: many(aiScriptAnalyses),
}));
