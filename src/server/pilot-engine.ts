/**
 * Deterministic Pilot Readiness, Guided Studio Onboarding & Privacy Policy Engine.
 * Evaluates workspace pilot progress strictly from verified PostgreSQL activity counts,
 * clearly distinguishing real uploaded studio activity from simulated demo seeds.
 */

export const PILOT_FEEDBACK_CATEGORIES = [
  'Usefulness',
  'Accuracy',
  'Data Quality',
  'Feature Request',
  'Bug / Issue',
] as const;

export type PilotFeedbackCategory = (typeof PILOT_FEEDBACK_CATEGORIES)[number];

export const PILOT_FEEDBACK_STATUSES = ['Open', 'Reviewed', 'Resolved'] as const;

export type PilotFeedbackStatus = (typeof PILOT_FEEDBACK_STATUSES)[number];

export interface WorkspaceActivityCounts {
  isDemoWorkspace: boolean;
  uploadedCsvImports: number;
  demoCsvImports: number;
  studioSeriesCount: number;
  demoSeriesCount: number;
  studioScriptsCount: number;
  demoScriptsCount: number;
  studioAnalysesCount: number;
  demoAnalysesCount: number;
  studioCorrelationsCount: number;
  demoCorrelationsCount: number;
  studioExperimentsCount: number;
  demoExperimentsCount: number;
  studioExperimentResultsCount: number;
  demoExperimentResultsCount: number;
  reportsCount: number;
  feedbackCount: number;
  activeMembersCount: number;
}

export interface OnboardingChecklistStep {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  actionPath: string;
  completedReal: boolean;
  completedViaDemoOnly: boolean;
  realCount: number;
  demoCount: number;
}

export type PilotStage = 'Setup' | 'Active Onboarding' | 'Workflow Validated' | 'Pilot Ready';

export interface PilotReadinessSummary {
  pilotStage: PilotStage;
  completedRealSteps: number;
  totalSteps: number;
  completionPercent: number;
  isDemoWorkspace: boolean;
  activityNotice: string;
  steps: OnboardingChecklistStep[];
  counts: WorkspaceActivityCounts;
  privacyAndRetention: {
    workspaceIsolation: string;
    aiDataHandling: string;
    retentionPolicy: string;
    deletionControl: string;
    demoSeparation: string;
  };
}

export const PRIVACY_AND_RETENTION_POLICY = {
  workspaceIsolation:
    'Every series, episode, CSV import, script draft, AI analysis, experiment, and feedback entry is scoped to your studio workspace ID in PostgreSQL and protected by role-based access control (Owner, Admin, Analyst, Writer, Viewer).',
  aiDataHandling:
    'Script text and episode metrics are sent to Gemini exclusively from the backend server using server-side credentials. API keys are never exposed to the browser, and editorial scores are explicitly framed as creative suggestions rather than audience measurements.',
  retentionPolicy:
    'Uploaded analytics CSVs, versioned screenplays, generated reports, and audit logs remain stored in your studio database until deleted by a workspace Owner or Admin.',
  deletionControl:
    'Workspace Owners and Admins can permanently purge uploaded studio datasets or reset all workspace records on demand from Settings, cascading across linked retention curves, scripts, analyses, correlations, experiments, and reports.',
  demoSeparation:
    'Simulated demo data is flagged at the record level and isolated from uploaded studio CSVs so evaluation walkthroughs never contaminate real production metrics.',
};

/**
 * Computes studio pilot readiness from actual workspace activity counts.
 * Real studio completion requires non-demo records; demo-only records are transparently flagged.
 */
export function evaluatePilotReadiness(counts: WorkspaceActivityCounts): PilotReadinessSummary {
  const steps: OnboardingChecklistStep[] = [
    {
      id: 'upload_csv',
      title: 'Upload Real Audience Analytics CSV',
      description:
        'Import an episode performance CSV with column mapping and row-level validation.',
      actionLabel: 'Import Analytics CSV',
      actionPath: '/analytics',
      completedReal: counts.uploadedCsvImports > 0,
      completedViaDemoOnly: counts.uploadedCsvImports === 0 && counts.demoCsvImports > 0,
      realCount: counts.uploadedCsvImports,
      demoCount: counts.demoCsvImports,
    },
    {
      id: 'upload_script',
      title: 'Upload or Paste a Studio Screenplay',
      description:
        'Save a TXT, PDF, or DOCX episode script in Story AI to track versioned drafts.',
      actionLabel: 'Open Story AI',
      actionPath: '/story-ai',
      completedReal: counts.studioScriptsCount > 0,
      completedViaDemoOnly: counts.studioScriptsCount === 0 && counts.demoScriptsCount > 0,
      realCount: counts.studioScriptsCount,
      demoCount: counts.demoScriptsCount,
    },
    {
      id: 'run_story_ai',
      title: 'Run 8-Dimension Story AI Evaluation',
      description:
        'Score opening hook, conflict, pacing, character, dialogue, emotional engagement, cliffhanger, and structure.',
      actionLabel: 'Analyse Script',
      actionPath: '/story-ai',
      completedReal: counts.studioAnalysesCount > 0,
      completedViaDemoOnly: counts.studioAnalysesCount === 0 && counts.demoAnalysesCount > 0,
      realCount: counts.studioAnalysesCount,
      demoCount: counts.demoAnalysesCount,
    },
    {
      id: 'run_correlation',
      title: 'Generate Script + Retention Correlation',
      description:
        'Connect an analysed script version with uploaded retention metrics to form testable hypotheses.',
      actionLabel: 'Retention Intelligence',
      actionPath: '/intelligence',
      completedReal: counts.studioCorrelationsCount > 0,
      completedViaDemoOnly:
        counts.studioCorrelationsCount === 0 && counts.demoCorrelationsCount > 0,
      realCount: counts.studioCorrelationsCount,
      demoCount: counts.demoCorrelationsCount,
    },
    {
      id: 'create_experiment',
      title: 'Design a Creative Experiment',
      description:
        'Define a hypothesis, creative change category, expected outcome, and script versions in Experiment Lab.',
      actionLabel: 'Open Experiment Lab',
      actionPath: '/experiments',
      completedReal: counts.studioExperimentsCount > 0,
      completedViaDemoOnly:
        counts.studioExperimentsCount === 0 && counts.demoExperimentsCount > 0,
      realCount: counts.studioExperimentsCount,
      demoCount: counts.demoExperimentsCount,
    },
    {
      id: 'log_experiment_result',
      title: 'Log Baseline vs. Test Outcome',
      description:
        'Record measured baseline and test figures to verify absolute and relative improvement.',
      actionLabel: 'Log Experiment Result',
      actionPath: '/experiments',
      completedReal: counts.studioExperimentResultsCount > 0,
      completedViaDemoOnly:
        counts.studioExperimentResultsCount === 0 && counts.demoExperimentResultsCount > 0,
      realCount: counts.studioExperimentResultsCount,
      demoCount: counts.demoExperimentResultsCount,
    },
  ];

  const totalSteps = steps.length;
  const completedRealSteps = steps.filter((s) => s.completedReal).length;
  const completionPercent = Math.round((completedRealSteps / totalSteps) * 100);

  let pilotStage: PilotStage = 'Setup';
  if (completedRealSteps >= totalSteps) {
    pilotStage = 'Pilot Ready';
  } else if (completedRealSteps >= 4) {
    pilotStage = 'Workflow Validated';
  } else if (completedRealSteps >= 1) {
    pilotStage = 'Active Onboarding';
  }

  let activityNotice =
    'Complete all 6 workflow steps with your studio’s own CSV data and scripts to validate full pilot readiness.';
  if (counts.isDemoWorkspace && completedRealSteps === 0) {
    activityNotice =
      'You are viewing the Simulated Demo Studio. Demo seed examples are highlighted separately—upload your own CSV or create a dedicated Studio Workspace to track real pilot progress.';
  } else if (counts.isDemoWorkspace && completedRealSteps > 0) {
    activityNotice = `Your team has completed ${completedRealSteps} of ${totalSteps} workflow steps with real uploaded data inside this workspace.`;
  } else if (completedRealSteps === totalSteps) {
    activityNotice =
      'All 6 core workflows have been verified with real studio data. Ready for weekly writers’ room reviews.';
  }

  return {
    pilotStage,
    completedRealSteps,
    totalSteps,
    completionPercent,
    isDemoWorkspace: counts.isDemoWorkspace,
    activityNotice,
    steps,
    counts,
    privacyAndRetention: PRIVACY_AND_RETENTION_POLICY,
  };
}

export interface FeedbackSummaryStats {
  totalCount: number;
  openCount: number;
  averageRating: number | null;
  weeklyAdoptionYesPercent: number | null;
  byCategory: Record<string, number>;
}

export function summarizePilotFeedback(
  rows: Array<{
    rating: number;
    category: string;
    status: string;
    wouldUseWeekly: boolean | null;
  }>
): FeedbackSummaryStats {
  const totalCount = rows.length;
  const openCount = rows.filter((r) => r.status === 'Open').length;

  const averageRating =
    totalCount > 0
      ? Math.round((rows.reduce((sum, r) => sum + r.rating, 0) / totalCount) * 100) / 100
      : null;

  const answeredWeekly = rows.filter((r) => typeof r.wouldUseWeekly === 'boolean');
  const weeklyAdoptionYesPercent =
    answeredWeekly.length > 0
      ? Math.round(
          (answeredWeekly.filter((r) => r.wouldUseWeekly === true).length / answeredWeekly.length) *
            1000
        ) / 10
      : null;

  const byCategory: Record<string, number> = {};
  for (const r of rows) {
    byCategory[r.category] = (byCategory[r.category] ?? 0) + 1;
  }

  return {
    totalCount,
    openCount,
    averageRating,
    weeklyAdoptionYesPercent,
    byCategory,
  };
}
