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
  calculateCompletionRate,
  calculateDropOffSegments,
  calculatePaywallConversionRate,
  classifyRetention,
  generateRetentionIntelligence,
  validateAnalyticsCsv,
  type EpisodeMetricSummary,
} from '../server/analytics-engine.ts';
import {
  CombinedInsightsResponseSchema,
  ScriptAnalysisResultSchema,
} from '../server/ai-story-engine.ts';
import { extractScriptTextFromBuffer } from '../server/document-parser.ts';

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
  });

  it('flags missing mandatory columns, out-of-range percentages, impossible durations, and duplicates', () => {
    const csv = [
      'episode_number,date,views,unique_viewers,average_watch_duration_seconds,episode_duration_seconds,completion_rate',
      '1,2026-10-01,1000,1500,500,100,125',
      '1,2026-10-01,1000,900,80,120,65',
    ].join('\n');

    const report = validateAnalyticsCsv(csv);
    expect(report.errors.length).toBeGreaterThanOrEqual(4);
    expect(report.duplicateRows).toContain(3);
  });
});

describe('Retention, Completion, Drop-Off & Intelligence Calculations', () => {
  it('computes completion rate without fabricating missing data', () => {
    expect(calculateCompletionRate(null, 90, 120, null)).toBe(75);
    expect(calculateCompletionRate(68.4, 90, 120, 62)).toBe(68.4);
    expect(calculateCompletionRate(null, null, null, null)).toBeNull();
  });

  it('classifies retention using configurable workspace thresholds', () => {
    expect(classifyRetention(72, 65, 45)).toBe('Strong retention');
    expect(classifyRetention(55, 65, 45)).toBe('Average retention');
    expect(classifyRetention(39, 65, 45)).toBe('Weak retention');
    expect(classifyRetention(null, 65, 45)).toBe('Not available');
  });

  it('detects consecutive drop-off segments and marks the largest decline', () => {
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
    expect(segments[2].isLargestDrop).toBe(true);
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
        averageWatchDurationSeconds: 80,
        episodeDurationSeconds: 120,
        completionRate: comp,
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
    expect(intel.insights.some((i) => i.category === 'drop_off')).toBe(true);
    expect(intel.insights.some((i) => i.category === 'paywall')).toBe(true);
  });
});

describe('Story AI Schema & Script Document Validation', () => {
  it('validates structured Story AI script analysis payloads and rejects out-of-range scores', () => {
    const validPayload = {
      episode_summary: 'Meera confronts Vikram at the harbor.',
      opening_hook: { score: 88, observation: 'Immediate urgency.', evidence: '[00:00] Voice note plays.' },
      conflict: { score: 82, observation: 'Clear tension.', evidence: 'Forged manifest shown.' },
      emotional_engagement: { score: 85, observation: 'High empathy.', evidence: 'Brass token callback.' },
      pacing: { score: 80, observation: 'Tight cuts.', evidence: 'New beat every 25s.' },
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
    expect(
      ScriptAnalysisResultSchema.safeParse({
        ...validPayload,
        opening_hook: { ...validPayload.opening_hook, score: 150 },
      }).success
    ).toBe(false);

    expect(
      CombinedInsightsResponseSchema.safeParse({
        insights: [
          {
            title: 'Delayed conflict coincides with drop',
            measured_evidence: 'Drop of 21 pp between 25% and 50%.',
            script_evidence: 'Legal monologue at 00:18.',
            combined_interpretation: 'Worth testing shorter exposition.',
            confidence_level: 'High',
            suggested_experiment: 'Trim dialogue by 40 seconds.',
          },
        ],
      }).success
    ).toBe(true);
  });

  it('extracts TXT screenplays and blocks unsupported file extensions', async () => {
    const txt = Buffer.from('[00:00] EXT. HARBOR — NIGHT\nMeera opens the voice note in the rain.', 'utf8');
    const extracted = await extractScriptTextFromBuffer(txt, 'episode_01.txt');
    expect(extracted.fileType).toBe('txt');
    expect(extracted.wordCount).toBeGreaterThan(8);

    await expect(
      extractScriptTextFromBuffer(Buffer.from('binary'), 'malicious.exe')
    ).rejects.toThrow(/Unsupported script file type/);
  });
});
