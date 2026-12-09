import { describe, expect, it } from 'vitest';
import {
  canManageRole,
  hasRolePermission,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '../server/auth.ts';
import {
  calculateAverageRetention,
  calculateCompletionRate,
  calculateContinuationRate,
  calculateDropOffSegments,
  calculatePaywallConversionRate,
  calculateRewatchRate,
  classifyRetention,
  detectCsvHeaderMappings,
  escapeCsvCell,
  generateRetentionIntelligence,
  METRIC_DEFINITIONS,
  validateAnalyticsCsv,
  type EpisodeMetricSummary,
} from '../server/analytics-engine.ts';
import {
  CORRELATION_CONFIDENCE_TAXONOMY,
  CombinedInsightsResponseSchema,
  STORY_AI_SCORING_RUBRIC,
  ScriptAnalysisResultSchema,
  assessCorrelationReadiness,
  clampConfidenceLevel,
  compareScriptAnalyses,
  computeOverallEditorialScore,
  normalizeConfidenceLevel,
} from '../server/ai-story-engine.ts';
import {
  extractScriptTextFromBuffer,
  validateScriptText,
} from '../server/document-parser.ts';
import {
  COMPARISON_DESIGNS,
  CREATIVE_CHANGE_CATEGORIES,
  computeExperimentResultDelta,
  getComparisonDesignMeta,
  summarizeExperimentOutcomes,
} from '../server/experiment-engine.ts';
import {
  PILOT_FEEDBACK_CATEGORIES,
  PRIVACY_AND_RETENTION_POLICY,
  evaluatePilotReadiness,
  summarizePilotFeedback,
} from '../server/pilot-engine.ts';

describe('Authentication & Session Security', () => {
  it('hashes and verifies passwords with per-user salt', () => {
    const h1 = hashPassword('StudioSecret#2026');
    const h2 = hashPassword('StudioSecret#2026');
    expect(h1).not.toEqual(h2);
    expect(verifyPassword('StudioSecret#2026', h1)).toBe(true);
    expect(verifyPassword('WrongPassword', h1)).toBe(false);
    expect(verifyPassword('StudioSecret#2026', null)).toBe(false);
  });

  it('signs and verifies session tokens and rejects tampered tokens', () => {
    const token = signSessionToken({ userId: 42, uid: 'u-42', email: 'exec@studio.com' });
    const decoded = verifySessionToken(token);
    expect(decoded?.userId).toBe(42);
    expect(decoded?.email).toBe('exec@studio.com');

    const tampered = `${token.slice(0, -4)}xxxx`;
    expect(verifySessionToken(tampered)).toBeNull();
  });
});

describe('Role-Based Access Control (RBAC)', () => {
  it('enforces role permissions and role management hierarchy', () => {
    expect(hasRolePermission('Owner', ['Owner', 'Admin'])).toBe(true);
    expect(hasRolePermission('Viewer', ['Owner', 'Admin', 'Analyst'])).toBe(false);
    expect(canManageRole('Owner', 'Admin')).toBe(true);
    expect(canManageRole('Admin', 'Analyst')).toBe(true);
    expect(canManageRole('Admin', 'Owner')).toBe(false);
    expect(canManageRole('Analyst', 'Viewer')).toBe(false);
  });
});

describe('CSV Analytics Validation & Column Mapping', () => {
  it('validates clean CSV rows and maps alternate column headers', () => {
    const csv = [
      'ep_no,title,report_date,total_views,unique_users,avg_watch_time,duration,retention_10s,retention_50,retention_100,continuation_rate',
      '1,Rain on Bridge,2026-10-01,100000,88000,96,120,94.2,83.1,76.4,84.5',
      '2,Second Ledger,2026-10-02,82000,74000,90,120,92.8,79.2,71.2,79.8',
    ].join('\n');

    const report = validateAnalyticsCsv(csv);
    expect(report.missingMandatoryColumns).toHaveLength(0);
    expect(report.errors).toHaveLength(0);
    expect(report.validRows).toHaveLength(2);
    expect(report.validRows[0].completionRate).toBe(76.4);
    expect(report.validRows[0].revenue).toBeNull();
    expect(report.validRows[0].rewatchRate).toBeNull();
  });

  it('supports flexible 22-column studio CSV with completed_views, next_episode_views, rewatches, and ISO timestamps', () => {
    const csv = [
      'series_id,series_name,episode_id,episode_name,total_views,unique_viewers,timestamp,video_duration_seconds,watch_duration_seconds,retention_0_seconds,retention_10_seconds,retention_25_percent,retention_50_percent,retention_75_percent,retention_100_percent,completed_views,next_episode_views,rewatches,paywall_views,paid_conversions,revenue',
      'S-101,Harbor Secrets,EP-01,The Signal,100000,85000,2026-11-01T10:00:00Z,120,95,100,92,84,74,66,60,62000,78000,8500,,,',
      'S-101,Harbor Secrets,EP-02,The Dock,80000,70000,2026-11-02T10:00:00Z,120,88,100,90,80,70,60,55,44000,60000,4000,25000,2500,5000',
    ].join('\n');

    const report = validateAnalyticsCsv(csv);
    expect(report.missingMandatoryColumns).toHaveLength(0);
    expect(report.errors).toHaveLength(0);
    expect(report.warnings).toHaveLength(0);
    expect(report.validRows).toHaveLength(2);

    const ep1 = report.validRows[0];
    expect(ep1.episodeNumber).toBe(1);
    expect(ep1.date).toBe('2026-11-01');
    expect(ep1.completedViews).toBe(62000);
    expect(ep1.completionRate).toBe(62); // 62000 / 100000 * 100
    expect(ep1.nextEpisodeContinuationRate).toBe(78); // 78000 / 100000 * 100
    expect(ep1.rewatchRate).toBe(8.5); // 8500 / 100000 * 100
    expect(ep1.averageRetentionPercent).toBe(75.2); // mean(92,84,74,66,60)
    expect(ep1.paywallViews).toBeNull();
    expect(ep1.paidConversions).toBeNull();
    expect(ep1.revenue).toBeNull();

    const ep2 = report.validRows[1];
    expect(ep2.paywallViews).toBe(25000);
    expect(ep2.paidConversions).toBe(2500);
    expect(ep2.revenue).toBe(5000);
    expect(report.missingValueSummary.find((m) => m.field === 'revenue')?.missingCount).toBe(1);
  });

  it('flags ambiguous column headers without silently assigning them and clears ambiguity once explicitly mapped', () => {
    const csv = [
      'episode,date,total_views,duration',
      '1,2026-11-01,50000,120',
    ].join('\n');

    const auto = detectCsvHeaderMappings(['episode', 'date', 'total_views', 'duration']);
    expect(auto.ambiguousMappings.length).toBeGreaterThanOrEqual(2);
    expect(auto.mapping.episode_name).toBeNull();
    expect(auto.mapping.video_duration_seconds).toBeNull();

    const unresolved = validateAnalyticsCsv(csv);
    expect(unresolved.ambiguousMappings.length).toBeGreaterThanOrEqual(2);

    const resolved = validateAnalyticsCsv(csv, {
      episode_number: 'episode',
      video_duration_seconds: 'duration',
    });
    expect(resolved.ambiguousMappings).toHaveLength(0);
    expect(resolved.missingMandatoryColumns).toHaveLength(0);
    expect(resolved.validRows).toHaveLength(1);
    expect(resolved.validRows[0].episodeDurationSeconds).toBe(120);
  });

  it('rejects impossible metrics (completed > views, continuation > views, conversions > paywall, negatives, duplicates)', () => {
    const csv = [
      'episode_number,date,views,unique_viewers,average_watch_duration_seconds,episode_duration_seconds,completion_rate,completed_views,next_episode_views,paywall_views,paid_conversions',
      '1,2026-10-01,1000,1500,500,100,125,1200,1400,500,700',
      '1,2026-10-01,1000,900,80,120,65,650,700,500,50',
      '2,2026-10-02,-50,40,60,120,50,25,20,10,5',
    ].join('\n');

    const report = validateAnalyticsCsv(csv);
    expect(report.errors.length).toBeGreaterThanOrEqual(7);
    expect(report.rejectedRowNumbers).toContain(2);
    expect(report.rejectedRowNumbers).toContain(3); // duplicate of row 2
    expect(report.rejectedRowNumbers).toContain(4); // negative views
    expect(report.duplicateRows).toContain(3);
    expect(report.validRows).toHaveLength(0);
    expect(report.errorReportCsv).toContain('row_number,severity,field,supplied_value,reason');
  });

  it('warns on non-monotonic retention checkpoints without silently modifying supplied values', () => {
    const csv = [
      'episode_number,date,total_views,retention_25_percent,retention_50_percent,retention_75_percent',
      '1,2026-11-03,20000,60,72,50',
    ].join('\n');

    const report = validateAnalyticsCsv(csv);
    expect(report.errors).toHaveLength(0);
    expect(report.warnings.length).toBeGreaterThanOrEqual(1);
    expect(report.warningRowNumbers).toContain(2);
    expect(report.validRows).toHaveLength(1);
    // Original values must be preserved unmodified
    expect(report.validRows[0].retention25).toBe(60);
    expect(report.validRows[0].retention50).toBe(72);
    expect(report.validRows[0].hasWarnings).toBe(true);
    expect(report.errorReportCsv).toContain('warning');
  });

  it('neutralizes CSV formula injection in exported error reports and CSV cells', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe('"\'=SUM(A1:A2)"');
    expect(escapeCsvCell('+cmd|calc')).toBe('"\'+cmd|calc"');
    expect(escapeCsvCell('Normal Episode, Pt 1')).toBe('"Normal Episode, Pt 1"');
  });
});

describe('Retention, Completion, Drop-Off & Intelligence Calculations', () => {
  it('computes completion, continuation, rewatch, and average retention with zero-division guards', () => {
    expect(calculateCompletionRate(null, 90, 120, null)).toBe(75);
    expect(calculateCompletionRate(68.4, 90, 120, 62)).toBe(68.4);
    expect(calculateCompletionRate(null, null, null, null, 720, 1000)).toBe(72);
    expect(calculateCompletionRate(null, null, null, null, 100, 0)).toBeNull();
    expect(calculateCompletionRate(null, null, null, null)).toBeNull();

    expect(calculateContinuationRate(null, 450, 1000)).toBe(45);
    expect(calculateContinuationRate(null, 450, 0)).toBeNull();
    expect(calculateContinuationRate(61.5, null, null)).toBe(61.5);

    expect(calculateRewatchRate(null, 120, 1000)).toBe(12);
    expect(calculateRewatchRate(null, 120, 0)).toBeNull();
    expect(calculateRewatchRate(null, null, null)).toBeNull();

    expect(
      calculateAverageRetention([
        { label: '0s', positionPercent: 0, timestampSeconds: 0, retentionPercent: 100, sortOrder: 0 },
        { label: '25%', positionPercent: 25, timestampSeconds: 30, retentionPercent: 80, sortOrder: 1 },
        { label: '50%', positionPercent: 50, timestampSeconds: 60, retentionPercent: 60, sortOrder: 2 },
      ])
    ).toBe(70);
    expect(calculateAverageRetention([])).toBeNull();
    expect(METRIC_DEFINITIONS.length).toBeGreaterThanOrEqual(8);
  });

  it('classifies retention using configurable workspace thresholds', () => {
    expect(classifyRetention(72, 65, 45)).toBe('Strong retention');
    expect(classifyRetention(55, 65, 45)).toBe('Average retention');
    expect(classifyRetention(39, 65, 45)).toBe('Weak retention');
    expect(classifyRetention(null, 65, 45)).toBe('Not available');
  });

  it('detects consecutive drop-off segments, marks the largest decline, and guards 0% denominators', () => {
    const segments = calculateDropOffSegments([
      { label: '0s', positionPercent: 0, timestampSeconds: 0, retentionPercent: 100, sortOrder: 0 },
      { label: '10s', positionPercent: 8, timestampSeconds: 10, retentionPercent: 92, sortOrder: 1 },
      { label: '25%', positionPercent: 25, timestampSeconds: 30, retentionPercent: 80, sortOrder: 2 },
      { label: '50%', positionPercent: 50, timestampSeconds: 60, retentionPercent: 58, sortOrder: 3 },
      { label: '100%', positionPercent: 100, timestampSeconds: 120, retentionPercent: 48, sortOrder: 4 },
    ]);

    expect(segments).toHaveLength(4);
    expect(segments[2].fromLabel).toBe('25%');
    expect(segments[2].toLabel).toBe('50%');
    expect(segments[2].dropPercent).toBe(22);
    expect(segments[2].relativeDropPercent).toBe(27.5); // (22 / 80) * 100
    expect(segments[2].isLargestDrop).toBe(true);

    const zeroGuard = calculateDropOffSegments([
      { label: '50%', positionPercent: 50, timestampSeconds: 60, retentionPercent: 0, sortOrder: 0 },
      { label: '100%', positionPercent: 100, timestampSeconds: 120, retentionPercent: 0, sortOrder: 1 },
    ]);
    expect(zeroGuard[0].relativeDropPercent).toBe(0);
  });

  it('calculates paywall conversion rate and deterministic series intelligence', () => {
    expect(calculatePaywallConversionRate(40000, 4000)).toBe(10);
    expect(calculatePaywallConversionRate(0, 0)).toBeNull();

    const makeEp = (num: number, comp: number, cont: number, dropMid: number): EpisodeMetricSummary => {
      const pts = [
        { label: '0s', positionPercent: 0, timestampSeconds: 0, retentionPercent: 100, sortOrder: 0 },
        { label: '25%', positionPercent: 25, timestampSeconds: 30, retentionPercent: 85, sortOrder: 1 },
        { label: '50%', positionPercent: 50, timestampSeconds: 60, retentionPercent: 85 - dropMid, sortOrder: 2 },
        { label: '100%', positionPercent: 100, timestampSeconds: 120, retentionPercent: comp, sortOrder: 3 },
      ];
      const segs = calculateDropOffSegments(pts);
      return {
        episodeId: num,
        episodeNumber: num,
        episodeTitle: `Episode ${num}`,
        seriesId: 1,
        date: `2026-10-0${num}`,
        views: 50000,
        uniqueViewers: 45000,
        completedViews: Math.round((50000 * comp) / 100),
        nextEpisodeViews: Math.round((50000 * cont) / 100),
        rewatches: null,
        averageWatchDurationSeconds: 80,
        episodeDurationSeconds: 120,
        completionRate: comp,
        averageRetentionPercent: calculateAverageRetention(pts),
        rewatchRate: null,
        nextEpisodeContinuationRate: cont,
        paywallViews: 20000,
        paidConversions: num === 9 ? 700 : 2000,
        paywallConversionRate: num === 9 ? 3.5 : 10.0,
        revenue: num === 9 ? 1400 : 4000,
        isDemoData: true,
        retentionPoints: pts,
        dropOffSegments: segs,
        largestDropSegment: segs.find((s) => s.isLargestDrop) ?? null,
        retentionClassification: classifyRetention(comp, 65, 45),
      };
    };

    const intel = generateRetentionIntelligence([makeEp(8, 72, 81, 6), makeEp(9, 41, 54, 24)], 65, 45);
    expect(intel.seriesStats.strongCount).toBe(1);
    expect(intel.seriesStats.weakCount).toBe(1);
    expect(intel.seriesStats.meanRetentionPercent).not.toBeNull();
    expect(intel.insights.some((i) => i.category === 'drop_off')).toBe(true);
    expect(intel.insights.some((i) => i.category === 'paywall')).toBe(true);
  });
});

describe('Story AI 8-Dimension Schema, Rubric, Version Comparison & Document Validation', () => {
  it('validates 8-dimension Story AI script analysis payloads and rejects out-of-range scores', () => {
    const validPayload = {
      episode_summary: 'Meera confronts Vikram at the harbor.',
      opening_hook: { score: 88, observation: 'Immediate urgency.', evidence: '[00:00] Voice note plays.' },
      conflict: { score: 82, observation: 'Clear tension.', evidence: 'Forged manifest shown.' },
      emotional_engagement: { score: 85, observation: 'High empathy.', evidence: 'Brass token callback.' },
      pacing: { score: 80, observation: 'Tight cuts.', evidence: 'New beat every 25s.' },
      character_development: { score: 84, observation: 'Active protagonist choice.', evidence: 'Meera inspects GPS metadata.' },
      dialogue_quality: { score: 87, observation: 'Crisp subtext.', evidence: '"Vikram knows you listened."' },
      cliffhanger: { score: 91, observation: 'Strong hook.', evidence: 'Sedan door opens.' },
      episode_structure: {
        opening: 'Bridge voice note',
        setup: 'Banquet flashback',
        conflict: 'Token found',
        escalation: 'Metadata check',
        reveal: 'Dockyard link',
        cliffhanger: 'Karthik warning',
      },
      strengths: ['Fast hook'],
      weaknesses: ['Brief flashback transition'],
      suggested_experiments: ['Test audio waveform teaser'],
    };

    expect(ScriptAnalysisResultSchema.safeParse(validPayload).success).toBe(true);
    expect(STORY_AI_SCORING_RUBRIC.dimensions).toHaveLength(8);
    expect(STORY_AI_SCORING_RUBRIC.bands.length).toBeGreaterThanOrEqual(5);

    expect(
      ScriptAnalysisResultSchema.safeParse({
        ...validPayload,
        opening_hook: { ...validPayload.opening_hook, score: 150 },
      }).success
    ).toBe(false);

    const parsedInsights = CombinedInsightsResponseSchema.safeParse({
      insights: [
        {
          title: 'Delayed conflict coincides with drop',
          measured_evidence: 'Drop of 21 pp between 25% and 50%.',
          script_evidence: 'Legal monologue at 00:18.',
          combined_interpretation: 'Worth testing shorter exposition.',
          confidence_level: 'High',
          alternative_explanations: ['Thumbnail mismatch or mid-roll buffering.'],
          data_limitations: ['Observational single-episode correlation only.'],
          suggested_experiment: 'Trim dialogue by 40 seconds.',
        },
      ],
    });
    expect(parsedInsights.success).toBe(true);
    if (parsedInsights.success) {
      expect(parsedInsights.data.insights[0].confidence_level).toBe('Strong observational support');
    }
  });

  it('computes overall editorial score and side-by-side version comparison deltas accurately', () => {
    const base = {
      id: 1,
      scriptId: 10,
      episodeSummary: 'v1 draft',
      openingHook: { score: 50, observation: 'Slow intro', evidence: '[00:00]' },
      conflict: { score: 60, observation: 'Moderate', evidence: '[00:30]' },
      emotionalEngagement: { score: 70, observation: 'Good', evidence: '[00:50]' },
      pacing: { score: 45, observation: 'Dragged', evidence: '[01:00]' },
      characterDevelopment: { score: 65, observation: 'Steady', evidence: '[01:10]' },
      dialogueQuality: { score: 55, observation: 'Expository', evidence: '[01:20]' },
      cliffhanger: { score: 40, observation: 'Flat', evidence: '[01:50]' },
    };
    const revised = {
      id: 2,
      scriptId: 11,
      episodeSummary: 'v2 draft',
      openingHook: { score: 82, observation: 'Cold open hook', evidence: '[00:00]' },
      conflict: { score: 75, observation: 'Faster escalation', evidence: '[00:20]' },
      emotionalEngagement: { score: 70, observation: 'Same', evidence: '[00:50]' },
      pacing: { score: 78, observation: 'Tighter beats', evidence: '[01:00]' },
      characterDevelopment: { score: 62, observation: 'Slightly trimmed', evidence: '[01:10]' },
      dialogueQuality: { score: 74, observation: 'Sharper lines', evidence: '[01:20]' },
      cliffhanger: { score: 85, observation: 'Urgent call', evidence: '[01:50]' },
    };

    expect(computeOverallEditorialScore(base)).toBe(55);
    expect(computeOverallEditorialScore(revised)).toBe(75.1);

    const cmp = compareScriptAnalyses(base, revised);
    expect(cmp.baseOverallScore).toBe(55);
    expect(cmp.compareOverallScore).toBe(75.1);
    expect(cmp.overallDelta).toBe(20.1);
    expect(cmp.improvedCount).toBe(5);
    expect(cmp.declinedCount).toBe(1);
    expect(cmp.unchangedCount).toBe(1);
    expect(cmp.dimensions.find((d) => d.key === 'cliffhanger')?.delta).toBe(45);
  });

  it('extracts TXT screenplays, flags short-draft warnings, estimates duration, and blocks unsupported extensions', async () => {
    const shortTxt = Buffer.from('[00:00] EXT. HARBOR — NIGHT\nMeera opens the voice note in the rain.', 'utf8');
    const extracted = await extractScriptTextFromBuffer(shortTxt, 'episode_01.txt');
    expect(extracted.fileType).toBe('txt');
    expect(extracted.wordCount).toBeGreaterThan(8);
    expect(extracted.validation.status).toBe('warning'); // < 40 words
    expect(extracted.validation.hasTimestamps).toBe(true);
    expect(extracted.validation.estimatedDurationSeconds).toBeGreaterThanOrEqual(15);

    const fullDraft = [
      '[00:00] EXT. HARBOR — NIGHT',
      'MEERA: "He moved the registry to seven in the morning, Arjun. We have less than six hours."',
      'ARJUN: "Then we stop reading manifests and intercept the courier at Gate Four right now."',
      '[00:24] Rain hammers the dockyard floodlights as Meera grabs the encrypted drive and sprints toward the sedan.',
      'KARTHIK: "Vikram already knows you found the brass token. Get inside before the patrol sweeps the pier."',
      'MEERA: "If I leave my father at that hall, he loses everything we built."',
    ].join('\n');
    const fullMeta = validateScriptText(fullDraft);
    expect(fullMeta.status).toBe('valid');
    expect(fullMeta.hasDialogueMarkers).toBe(true);
    expect(fullMeta.wordCount).toBeGreaterThanOrEqual(40);

    await expect(
      extractScriptTextFromBuffer(Buffer.from('binary'), 'malicious.exe')
    ).rejects.toThrow(/Unsupported script file type/);
  });
});

describe('Script + Retention Correlation Readiness & Confidence Calibration', () => {
  const sampleEpisode = (overrides: Partial<EpisodeMetricSummary> = {}): EpisodeMetricSummary => ({
    episodeId: 9,
    episodeNumber: 9,
    episodeTitle: 'The Ledger Clause',
    seriesId: 1,
    date: '2026-10-09',
    views: 42000,
    uniqueViewers: 38000,
    completedViews: 17220,
    nextEpisodeViews: 22680,
    rewatches: 2100,
    averageWatchDurationSeconds: 74,
    episodeDurationSeconds: 120,
    completionRate: 41,
    averageRetentionPercent: 64.5,
    rewatchRate: 5,
    nextEpisodeContinuationRate: 54,
    paywallViews: 18000,
    paidConversions: 630,
    paywallConversionRate: 3.5,
    revenue: 1260,
    isDemoData: false,
    retentionPoints: [
      { label: '0s', positionPercent: 0, timestampSeconds: 0, retentionPercent: 100, sortOrder: 0 },
      { label: '25%', positionPercent: 25, timestampSeconds: 30, retentionPercent: 82, sortOrder: 1 },
      { label: '50%', positionPercent: 50, timestampSeconds: 60, retentionPercent: 58, sortOrder: 2 },
      { label: '100%', positionPercent: 100, timestampSeconds: 120, retentionPercent: 41, sortOrder: 3 },
    ],
    dropOffSegments: [],
    largestDropSegment: null,
    retentionClassification: 'Weak retention',
    ...overrides,
  });

  it('normalizes legacy and calibrated evidence taxonomy levels and clamps ceilings', () => {
    expect(CORRELATION_CONFIDENCE_TAXONOMY).toHaveLength(3);
    expect(normalizeConfidenceLevel('High')).toBe('Strong observational support');
    expect(normalizeConfidenceLevel('Medium')).toBe('Moderate evidence');
    expect(normalizeConfidenceLevel('Low')).toBe('Low evidence');
    expect(normalizeConfidenceLevel('Strong observational support')).toBe(
      'Strong observational support'
    );
    expect(normalizeConfidenceLevel(undefined)).toBe('Moderate evidence');

    expect(clampConfidenceLevel('Strong observational support', 'Moderate evidence')).toBe(
      'Moderate evidence'
    );
    expect(clampConfidenceLevel('Strong observational support', 'Low evidence')).toBe(
      'Low evidence'
    );
    expect(clampConfidenceLevel('Low evidence', 'Strong observational support')).toBe(
      'Low evidence'
    );
  });

  it('flags explicit missing requirements when analytics or script analysis are absent', () => {
    const missingBoth = assessCorrelationReadiness({
      episode: null,
      hasScript: false,
      hasScriptAnalysis: false,
      dataSourceLabel: 'Uploaded Dataset',
      isDemoData: false,
    });
    expect(missingBoth.canCorrelate).toBe(false);
    expect(missingBoth.missingRequirements).toHaveLength(2);
    expect(missingBoth.missingRequirements[0]).toContain('Uploaded Dataset');

    const unanalysedScript = assessCorrelationReadiness({
      episode: sampleEpisode(),
      hasScript: true,
      hasScriptAnalysis: false,
      dataSourceLabel: 'Uploaded Dataset',
      isDemoData: false,
      seriesEpisodeCount: 10,
    });
    expect(unanalysedScript.canCorrelate).toBe(false);
    expect(unanalysedScript.missingRequirements).toHaveLength(1);
    expect(unanalysedScript.missingRequirements[0]).toContain('not been analysed');
  });

  it('clamps confidence ceiling for missing retention curves or low view volume and allows strong support when complete', () => {
    const noCurve = assessCorrelationReadiness({
      episode: sampleEpisode({ retentionPoints: [] }),
      hasScript: true,
      hasScriptAnalysis: true,
      dataSourceLabel: 'Uploaded Dataset',
      isDemoData: false,
      seriesEpisodeCount: 8,
    });
    expect(noCurve.canCorrelate).toBe(true);
    expect(noCurve.hasRetentionCurve).toBe(false);
    expect(noCurve.maxRecommendedConfidence).toBe('Moderate evidence');
    expect(noCurve.dataLimitations.some((l) => l.includes('Timestamped retention checkpoints'))).toBe(
      true
    );

    const lowViews = assessCorrelationReadiness({
      episode: sampleEpisode({ views: 450 }),
      hasScript: true,
      hasScriptAnalysis: true,
      dataSourceLabel: 'Uploaded Dataset',
      isDemoData: false,
      seriesEpisodeCount: 8,
    });
    expect(lowViews.canCorrelate).toBe(true);
    expect(lowViews.maxRecommendedConfidence).toBe('Low evidence');
    expect(lowViews.dataLimitations.some((l) => l.includes('450 views'))).toBe(true);

    const fullReady = assessCorrelationReadiness({
      episode: sampleEpisode(),
      hasScript: true,
      hasScriptAnalysis: true,
      dataSourceLabel: 'Uploaded Dataset',
      isDemoData: false,
      seriesEpisodeCount: 12,
    });
    expect(fullReady.canCorrelate).toBe(true);
    expect(fullReady.maxRecommendedConfidence).toBe('Strong observational support');
  });
});

describe('Experiment Lab Calculations & Methodological Integrity', () => {
  it('supports all 7 creative change categories and 3 study designs with accurate A/B flags', () => {
    expect(CREATIVE_CHANGE_CATEGORIES).toHaveLength(7);
    expect(CREATIVE_CHANGE_CATEGORIES).toContain('Opening Hook');
    expect(CREATIVE_CHANGE_CATEGORIES).toContain('Paywall Placement');
    expect(COMPARISON_DESIGNS).toHaveLength(3);

    const obs = getComparisonDesignMeta('Before-and-After Observational Comparison');
    expect(obs.isControlledAbTest).toBe(false);
    expect(obs.integrityLabel).toContain('Not Randomized A/B');

    const ab = getComparisonDesignMeta('Randomized Controlled Split (External Platform)');
    expect(ab.isControlledAbTest).toBe(true);
    expect(ab.integrityLabel).toContain('External Randomized A/B');
  });

  it('calculates exact absolute and relative lift percentages and guards baseline = 0', () => {
    const lift = computeExperimentResultDelta(78.4, 89.6);
    expect(lift.deltaAbsolute).toBe(11.2);
    expect(lift.deltaRelativePercent).toBe(14.29);
    expect(lift.direction).toBe('improved');

    const drop = computeExperimentResultDelta(80, 60);
    expect(drop.deltaAbsolute).toBe(-20);
    expect(drop.deltaRelativePercent).toBe(-25);
    expect(drop.direction).toBe('declined');

    const zeroBase = computeExperimentResultDelta(0, 12.5);
    expect(zeroBase.deltaAbsolute).toBe(12.5);
    expect(zeroBase.deltaRelativePercent).toBeNull();
    expect(zeroBase.direction).toBe('improved');
  });

  it('summarizes multi-metric outcomes and flags low or missing sample sizes', () => {
    const clean = summarizeExperimentOutcomes(
      [
        {
          baselineValue: 78.4,
          testValue: 89.6,
          deltaAbsolute: 11.2,
          deltaRelativePercent: 14.29,
          sampleSizeBaseline: 34200,
          sampleSizeTest: 31800,
        },
        {
          baselineValue: 53.6,
          testValue: 64.1,
          deltaAbsolute: 10.5,
          deltaRelativePercent: 19.59,
          sampleSizeBaseline: 34200,
          sampleSizeTest: 31800,
        },
      ],
      'Before-and-After Observational Comparison'
    );
    expect(clean.improvedCount).toBe(2);
    expect(clean.declinedCount).toBe(0);
    expect(clean.averageRelativeLiftPercent).toBe(16.94);
    expect(clean.hasLowSampleWarning).toBe(false);
    expect(clean.isControlledAbTest).toBe(false);

    const smallCohort = summarizeExperimentOutcomes(
      [
        {
          baselineValue: 50,
          testValue: 55,
          deltaAbsolute: 5,
          sampleSizeBaseline: 400,
          sampleSizeTest: 380,
        },
      ],
      'Randomized Controlled Split (External Platform)'
    );
    expect(smallCohort.hasLowSampleWarning).toBe(true);
    expect(smallCohort.sampleSizeWarningMessage).toContain('1,000 viewers');
    expect(smallCohort.isControlledAbTest).toBe(true);
  });
});

describe('Pilot Readiness Onboarding & Feedback Summary Engine', () => {
  it('separates demo-only seed activity from real studio onboarding progress', () => {
    const demoOnly = evaluatePilotReadiness({
      isDemoWorkspace: true,
      uploadedCsvImports: 0,
      demoCsvImports: 1,
      studioSeriesCount: 0,
      demoSeriesCount: 2,
      studioScriptsCount: 0,
      demoScriptsCount: 3,
      studioAnalysesCount: 0,
      demoAnalysesCount: 3,
      studioCorrelationsCount: 0,
      demoCorrelationsCount: 5,
      studioExperimentsCount: 0,
      demoExperimentsCount: 3,
      studioExperimentResultsCount: 0,
      demoExperimentResultsCount: 2,
      reportsCount: 1,
      feedbackCount: 0,
      activeMembersCount: 4,
    });

    expect(demoOnly.pilotStage).toBe('Setup');
    expect(demoOnly.completedRealSteps).toBe(0);
    expect(demoOnly.completionPercent).toBe(0);
    expect(demoOnly.steps.every((s) => s.completedViaDemoOnly)).toBe(true);
    expect(demoOnly.privacyAndRetention.workspaceIsolation).toBe(
      PRIVACY_AND_RETENTION_POLICY.workspaceIsolation
    );

    const pilotReady = evaluatePilotReadiness({
      isDemoWorkspace: false,
      uploadedCsvImports: 2,
      demoCsvImports: 0,
      studioSeriesCount: 1,
      demoSeriesCount: 0,
      studioScriptsCount: 2,
      demoScriptsCount: 0,
      studioAnalysesCount: 2,
      demoAnalysesCount: 0,
      studioCorrelationsCount: 3,
      demoCorrelationsCount: 0,
      studioExperimentsCount: 1,
      demoExperimentsCount: 0,
      studioExperimentResultsCount: 2,
      demoExperimentResultsCount: 0,
      reportsCount: 1,
      feedbackCount: 2,
      activeMembersCount: 5,
    });

    expect(pilotReady.pilotStage).toBe('Pilot Ready');
    expect(pilotReady.completedRealSteps).toBe(6);
    expect(pilotReady.completionPercent).toBe(100);
  });

  it('summarizes pilot feedback ratings, weekly adoption fit, and category breakdown safely', () => {
    expect(PILOT_FEEDBACK_CATEGORIES).toHaveLength(5);

    const empty = summarizePilotFeedback([]);
    expect(empty.totalCount).toBe(0);
    expect(empty.averageRating).toBeNull();
    expect(empty.weeklyAdoptionYesPercent).toBeNull();

    const summary = summarizePilotFeedback([
      { rating: 5, category: 'Usefulness', status: 'Open', wouldUseWeekly: true },
      { rating: 4, category: 'Accuracy', status: 'Reviewed', wouldUseWeekly: true },
      { rating: 3, category: 'Usefulness', status: 'Open', wouldUseWeekly: false },
      { rating: 4, category: 'Feature Request', status: 'Resolved', wouldUseWeekly: null },
    ]);

    expect(summary.totalCount).toBe(4);
    expect(summary.openCount).toBe(2);
    expect(summary.averageRating).toBe(4);
    expect(summary.weeklyAdoptionYesPercent).toBe(66.7);
    expect(summary.byCategory.Usefulness).toBe(2);
  });
});



