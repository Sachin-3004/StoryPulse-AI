import Papa from 'papaparse';

export interface RetentionPointInput {
  label: string;
  positionPercent: number;
  timestampSeconds: number | null;
  retentionPercent: number;
  sortOrder: number;
}

export interface DropOffSegment {
  fromLabel: string;
  toLabel: string;
  fromPercent: number;
  toPercent: number;
  dropPercent: number; // positive number representing percentage-point decline
  relativeDropPercent: number; // % of remaining viewers lost in this segment: (prev - curr) / prev * 100
  isLargestDrop: boolean;
}

export interface EpisodeMetricSummary {
  episodeId: number;
  episodeNumber: number;
  episodeTitle: string;
  seriesId: number;
  seriesTitle?: string;
  importId?: number | null;
  datasetLabel?: string | null;
  date: string;
  views: number;
  uniqueViewers: number | null;
  completedViews: number | null;
  nextEpisodeViews: number | null;
  rewatches: number | null;
  averageWatchDurationSeconds: number | null;
  episodeDurationSeconds: number | null;
  completionRate: number | null;
  averageRetentionPercent: number | null;
  rewatchRate: number | null;
  nextEpisodeContinuationRate: number | null;
  paywallViews: number | null;
  paidConversions: number | null;
  paywallConversionRate: number | null;
  revenue: number | null;
  isDemoData: boolean;
  retentionPoints: RetentionPointInput[];
  dropOffSegments: DropOffSegment[];
  largestDropSegment: DropOffSegment | null;
  retentionClassification: 'Strong retention' | 'Average retention' | 'Weak retention' | 'Not available';
}

export interface DeterministicInsight {
  id: string;
  category: 'drop_off' | 'comparison' | 'continuation' | 'paywall' | 'strong_interval' | 'period_trend';
  severity: 'positive' | 'warning' | 'critical' | 'neutral';
  episodeId?: number;
  episodeNumber?: number;
  title: string;
  statement: string;
  supportingMetrics: Record<string, string | number | null>;
  dataBasis: 'Measured Fact';
}

export interface MetricDefinition {
  key: string;
  label: string;
  formula: string;
  denominator: string;
  missingPolicy: string;
}

export const METRIC_DEFINITIONS: MetricDefinition[] = [
  {
    key: 'completionRate',
    label: 'Completion Rate',
    formula: 'Completed Views / Eligible Views × 100',
    denominator: 'Total Views (falls back to supplied completion_rate, 100% checkpoint, or watch/video duration ratio only when present)',
    missingPolicy: 'Displays "Not available" when none of the required source fields exist.',
  },
  {
    key: 'averageRetentionPercent',
    label: 'Average Audience Retention',
    formula: 'Mean of supplied post-start retention checkpoints (10s, 25%, 50%, 75%, 100%)',
    denominator: 'Count of supplied post-start checkpoints per episode',
    missingPolicy: 'Displays "Not available" when no retention checkpoints are supplied.',
  },
  {
    key: 'dropOffRate',
    label: 'Interval Drop-Off Rate',
    formula: '(Previous Interval % − Current Interval %) / Previous Interval % × 100',
    denominator: 'Audience remaining at the start of the interval (also displays absolute percentage-point decline)',
    missingPolicy: 'Safe zero guard when previous interval is 0%; omitted when fewer than 2 checkpoints exist.',
  },
  {
    key: 'nextEpisodeContinuationRate',
    label: 'Next-Episode Continuation Rate',
    formula: 'Next-Episode Views / Eligible Previous-Episode Views × 100',
    denominator: 'Total Views of the current episode (or supplied continuation rate)',
    missingPolicy: 'Displays "Not available" when neither next_episode_views nor continuation rate is supplied.',
  },
  {
    key: 'averageWatchDurationSeconds',
    label: 'Average Watch Duration',
    formula: 'Arithmetic mean of supplied watch_duration_seconds across selected episodes',
    denominator: 'Episodes with supplied watch duration',
    missingPolicy: 'Displays "Not available" when watch duration is absent.',
  },
  {
    key: 'rewatchRate',
    label: 'Rewatch Rate',
    formula: 'Rewatches / Eligible Views × 100',
    denominator: 'Total Views (or supplied rewatch_rate)',
    missingPolicy: 'Displays "Not available" unless rewatches or rewatch_rate is included in the dataset.',
  },
  {
    key: 'paywallConversionRate',
    label: 'Paywall Conversion Rate',
    formula: 'Paid Conversions / Paywall Views × 100',
    denominator: 'Paywall Views (> 0)',
    missingPolicy: 'Displays "Not available" when paywall_views is missing or 0.',
  },
  {
    key: 'revenue',
    label: 'Revenue Totals',
    formula: 'Sum of supplied episode revenue values',
    denominator: 'No denominator (direct sum)',
    missingPolicy: 'Hidden or marked "Not available" unless revenue rows are explicitly supplied.',
  },
];

/**
 * Computes completion rate deterministically from supplied fields.
 * Precedence:
 *   1. completedViews / totalViews * 100 (when both are supplied and totalViews > 0)
 *   2. explicitCompletionRate (when supplied)
 *   3. retention100 (when supplied)
 *   4. avgWatchSeconds / episodeDurationSeconds * 100 (when both supplied and duration > 0)
 * Never fabricates values if none exist.
 */
export function calculateCompletionRate(
  explicitCompletionRate: number | null | undefined,
  avgWatchSeconds: number | null | undefined,
  episodeDurationSeconds: number | null | undefined,
  retention100: number | null | undefined,
  completedViews?: number | null,
  totalViews?: number | null
): number | null {
  if (
    typeof completedViews === 'number' &&
    typeof totalViews === 'number' &&
    Number.isFinite(completedViews) &&
    Number.isFinite(totalViews) &&
    totalViews > 0 &&
    completedViews >= 0
  ) {
    return round2(clamp((completedViews / totalViews) * 100, 0, 100));
  }
  if (typeof explicitCompletionRate === 'number' && Number.isFinite(explicitCompletionRate)) {
    return round2(clamp(explicitCompletionRate, 0, 100));
  }
  if (typeof retention100 === 'number' && Number.isFinite(retention100)) {
    return round2(clamp(retention100, 0, 100));
  }
  if (
    typeof avgWatchSeconds === 'number' &&
    typeof episodeDurationSeconds === 'number' &&
    Number.isFinite(avgWatchSeconds) &&
    Number.isFinite(episodeDurationSeconds) &&
    episodeDurationSeconds > 0
  ) {
    return round2(clamp((avgWatchSeconds / episodeDurationSeconds) * 100, 0, 100));
  }
  return null;
}

export function calculateContinuationRate(
  explicitRate: number | null | undefined,
  nextEpisodeViews: number | null | undefined,
  eligibleViews: number | null | undefined
): number | null {
  if (
    typeof nextEpisodeViews === 'number' &&
    typeof eligibleViews === 'number' &&
    Number.isFinite(nextEpisodeViews) &&
    Number.isFinite(eligibleViews) &&
    eligibleViews > 0 &&
    nextEpisodeViews >= 0
  ) {
    return round2(clamp((nextEpisodeViews / eligibleViews) * 100, 0, 100));
  }
  if (typeof explicitRate === 'number' && Number.isFinite(explicitRate)) {
    return round2(clamp(explicitRate, 0, 100));
  }
  return null;
}

export function calculateRewatchRate(
  explicitRate: number | null | undefined,
  rewatches: number | null | undefined,
  eligibleViews: number | null | undefined
): number | null {
  if (
    typeof rewatches === 'number' &&
    typeof eligibleViews === 'number' &&
    Number.isFinite(rewatches) &&
    Number.isFinite(eligibleViews) &&
    eligibleViews > 0 &&
    rewatches >= 0
  ) {
    return round2((rewatches / eligibleViews) * 100);
  }
  if (typeof explicitRate === 'number' && Number.isFinite(explicitRate) && explicitRate >= 0) {
    return round2(explicitRate);
  }
  return null;
}

/**
 * Computes average audience retention across supplied post-start checkpoints (10s, 25%, 50%, 75%, 100%).
 * Returns null when no post-start checkpoints exist.
 */
export function calculateAverageRetention(points: RetentionPointInput[]): number | null {
  if (!points || points.length === 0) return null;
  const postStart = points.filter((p) => p.label !== '0s' && p.positionPercent > 0);
  if (postStart.length === 0) return null;
  return round2(mean(postStart.map((p) => p.retentionPercent)));
}

/**
 * Computes consecutive drop-off deltas between sorted retention checkpoints.
 * Avoids division-by-zero when previous checkpoint is 0%.
 */
export function calculateDropOffSegments(points: RetentionPointInput[]): DropOffSegment[] {
  if (!points || points.length < 2) return [];
  const sorted = [...points].sort((a, b) => a.sortOrder - b.sortOrder || a.positionPercent - b.positionPercent);
  const segments: DropOffSegment[] = [];

  for (let i = 0; i < sorted.length - 1; i++) {
    const curr = sorted[i];
    const next = sorted[i + 1];
    const dropPercent = round2(Math.max(0, curr.retentionPercent - next.retentionPercent));
    const relativeDropPercent =
      curr.retentionPercent > 0 ? round2((dropPercent / curr.retentionPercent) * 100) : 0;

    segments.push({
      fromLabel: curr.label,
      toLabel: next.label,
      fromPercent: round2(curr.retentionPercent),
      toPercent: round2(next.retentionPercent),
      dropPercent,
      relativeDropPercent,
      isLargestDrop: false,
    });
  }

  if (segments.length > 0) {
    let maxIdx = 0;
    for (let i = 1; i < segments.length; i++) {
      if (segments[i].dropPercent > segments[maxIdx].dropPercent) {
        maxIdx = i;
      }
    }
    if (segments[maxIdx].dropPercent > 0) {
      segments[maxIdx].isLargestDrop = true;
    }
  }

  return segments;
}

/**
 * Classifies retention using workspace-configurable thresholds (never claimed as universal benchmarks).
 */
export function classifyRetention(
  completionRate: number | null,
  strongThreshold = 65,
  weakThreshold = 45
): 'Strong retention' | 'Average retention' | 'Weak retention' | 'Not available' {
  if (completionRate === null || !Number.isFinite(completionRate)) {
    return 'Not available';
  }
  if (completionRate >= strongThreshold) return 'Strong retention';
  if (completionRate < weakThreshold) return 'Weak retention';
  return 'Average retention';
}

export function calculatePaywallConversionRate(
  paywallViews: number | null | undefined,
  paidConversions: number | null | undefined
): number | null {
  if (
    typeof paywallViews === 'number' &&
    typeof paidConversions === 'number' &&
    Number.isFinite(paywallViews) &&
    Number.isFinite(paidConversions) &&
    paywallViews > 0 &&
    paidConversions >= 0
  ) {
    return round2((paidConversions / paywallViews) * 100);
  }
  return null;
}

/**
 * Statistical Retention Intelligence Engine.
 * Performs purely deterministic math & comparative statistics (mean, std dev, segment deltas).
 * Only generates statements strictly supported by supplied data.
 */
export function generateRetentionIntelligence(
  episodes: EpisodeMetricSummary[],
  strongThreshold = 65,
  weakThreshold = 45
): {
  seriesStats: {
    meanCompletionRate: number | null;
    stdDevCompletionRate: number | null;
    meanRetentionPercent: number | null;
    meanContinuationRate: number | null;
    meanWatchDurationSeconds: number | null;
    meanRewatchRate: number | null;
    totalViews: number;
    totalPaywallViews: number | null;
    totalPaidConversions: number | null;
    overallPaywallConversionRate: number | null;
    totalRevenue: number | null;
    strongCount: number;
    averageCount: number;
    weakCount: number;
  };
  insights: DeterministicInsight[];
} {
  const sorted = [...episodes].sort((a, b) => a.episodeNumber - b.episodeNumber);
  const completionValues = sorted
    .map((e) => e.completionRate)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const retentionValues = sorted
    .map((e) => e.averageRetentionPercent)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const continuationValues = sorted
    .map((e) => e.nextEpisodeContinuationRate)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const watchValues = sorted
    .map((e) => e.averageWatchDurationSeconds)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const rewatchValues = sorted
    .map((e) => e.rewatchRate)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const meanCompletion = completionValues.length > 0 ? round2(mean(completionValues)) : null;
  const stdCompletion = completionValues.length > 1 ? round2(stdDev(completionValues)) : null;
  const meanRetention = retentionValues.length > 0 ? round2(mean(retentionValues)) : null;
  const meanContinuation = continuationValues.length > 0 ? round2(mean(continuationValues)) : null;
  const meanWatchDuration = watchValues.length > 0 ? Math.round(mean(watchValues)) : null;
  const meanRewatch = rewatchValues.length > 0 ? round2(mean(rewatchValues)) : null;

  const totalViews = sorted.reduce((acc, e) => acc + (e.views || 0), 0);
  const hasPaywall = sorted.some((e) => e.paywallViews !== null && e.paidConversions !== null);
  const totalPaywallViews = hasPaywall
    ? sorted.reduce((acc, e) => acc + (e.paywallViews ?? 0), 0)
    : null;
  const totalPaidConversions = hasPaywall
    ? sorted.reduce((acc, e) => acc + (e.paidConversions ?? 0), 0)
    : null;
  const overallPaywallConversionRate = calculatePaywallConversionRate(
    totalPaywallViews,
    totalPaidConversions
  );

  const hasRevenue = sorted.some((e) => e.revenue !== null && Number.isFinite(e.revenue));
  const totalRevenue = hasRevenue
    ? round2(sorted.reduce((acc, e) => acc + (e.revenue ?? 0), 0))
    : null;

  let strongCount = 0;
  let averageCount = 0;
  let weakCount = 0;
  for (const ep of sorted) {
    const cls = classifyRetention(ep.completionRate, strongThreshold, weakThreshold);
    if (cls === 'Strong retention') strongCount += 1;
    else if (cls === 'Average retention') averageCount += 1;
    else if (cls === 'Weak retention') weakCount += 1;
  }

  const insights: DeterministicInsight[] = [];

  // 1. Largest measured drop-off per episode
  const dropOffCandidates = sorted
    .filter((e) => e.largestDropSegment && e.largestDropSegment.dropPercent >= 12)
    .sort((a, b) => (b.largestDropSegment?.dropPercent ?? 0) - (a.largestDropSegment?.dropPercent ?? 0));

  for (const ep of dropOffCandidates.slice(0, 4)) {
    const seg = ep.largestDropSegment!;
    const sectionLabel = describeTimelineSection(seg.fromLabel, seg.toLabel);
    insights.push({
      id: `dropoff-ep-${ep.episodeId}`,
      category: 'drop_off',
      severity: seg.dropPercent >= 18 ? 'critical' : 'warning',
      episodeId: ep.episodeId,
      episodeNumber: ep.episodeNumber,
      title: `Episode ${pad2(ep.episodeNumber)} steep decline (${seg.fromLabel} to ${seg.toLabel})`,
      statement: `Episode ${pad2(ep.episodeNumber)} ("${ep.episodeTitle}") experienced its largest measured audience decline during the ${sectionLabel} (${seg.fromLabel} to ${seg.toLabel}), dropping ${seg.dropPercent} percentage points (${seg.relativeDropPercent}% of remaining audience) from ${seg.fromPercent}% to ${seg.toPercent}%.`,
      supportingMetrics: {
        dropPercentagePoints: `${seg.dropPercent} pp`,
        relativeDropRate: `${seg.relativeDropPercent}%`,
        fromRetention: `${seg.fromPercent}%`,
        toRetention: `${seg.toPercent}%`,
        completionRate: ep.completionRate !== null ? `${ep.completionRate}%` : 'Not available',
      },
      dataBasis: 'Measured Fact',
    });
  }

  // 2. Episode-to-episode completion comparisons
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (prev.completionRate !== null && curr.completionRate !== null) {
      const diff = round2(curr.completionRate - prev.completionRate);
      if (Math.abs(diff) >= 8) {
        insights.push({
          id: `comp-ep-${prev.episodeId}-${curr.episodeId}`,
          category: 'comparison',
          severity: diff < 0 ? 'warning' : 'positive',
          episodeId: curr.episodeId,
          episodeNumber: curr.episodeNumber,
          title:
            diff < 0
              ? `Completion decline from Ep ${pad2(prev.episodeNumber)} to Ep ${pad2(curr.episodeNumber)}`
              : `Completion lift from Ep ${pad2(prev.episodeNumber)} to Ep ${pad2(curr.episodeNumber)}`,
          statement:
            diff < 0
              ? `Episode ${pad2(prev.episodeNumber)} had a higher measured completion rate (${prev.completionRate}%) than Episode ${pad2(curr.episodeNumber)} (${curr.completionRate}%), a difference of ${Math.abs(diff)} percentage points.`
              : `Episode ${pad2(curr.episodeNumber)} achieved a higher measured completion rate (${curr.completionRate}%) than Episode ${pad2(prev.episodeNumber)} (${prev.completionRate}%), up ${diff} percentage points.`,
          supportingMetrics: {
            previousEpisodeCompletion: `${prev.completionRate}%`,
            currentEpisodeCompletion: `${curr.completionRate}%`,
            deltaPoints: diff,
          },
          dataBasis: 'Measured Fact',
        });
      }
    }
  }

  // 3. Strong retention intervals
  for (const ep of sorted) {
    if (ep.dropOffSegments.length >= 3) {
      const midSegments = ep.dropOffSegments.filter(
        (s) => s.fromLabel !== '0s' && s.dropPercent <= 6
      );
      if (midSegments.length > 0 && ep.completionRate !== null && ep.completionRate >= strongThreshold) {
        const best = midSegments.sort((a, b) => a.dropPercent - b.dropPercent)[0];
        insights.push({
          id: `strong-int-${ep.episodeId}`,
          category: 'strong_interval',
          severity: 'positive',
          episodeId: ep.episodeId,
          episodeNumber: ep.episodeNumber,
          title: `Episode ${pad2(ep.episodeNumber)} strong hold (${best.fromLabel} to ${best.toLabel})`,
          statement: `Episode ${pad2(ep.episodeNumber)} retained viewers tightly between ${best.fromLabel} and ${best.toLabel} (only ${best.dropPercent} percentage points lost), finishing with ${ep.completionRate}% completion.`,
          supportingMetrics: {
            interval: `${best.fromLabel} → ${best.toLabel}`,
            intervalDrop: `${best.dropPercent} pp`,
            completionRate: `${ep.completionRate}%`,
          },
          dataBasis: 'Measured Fact',
        });
      }
    }
  }

  // 4. Next-episode continuation analysis
  if (meanContinuation !== null) {
    const bestCont = [...sorted]
      .filter((e) => e.nextEpisodeContinuationRate !== null)
      .sort((a, b) => (b.nextEpisodeContinuationRate ?? 0) - (a.nextEpisodeContinuationRate ?? 0))[0];
    const worstCont = [...sorted]
      .filter((e) => e.nextEpisodeContinuationRate !== null)
      .sort((a, b) => (a.nextEpisodeContinuationRate ?? 0) - (b.nextEpisodeContinuationRate ?? 0))[0];

    if (bestCont && worstCont && bestCont.episodeId !== worstCont.episodeId) {
      const spread = round2(
        (bestCont.nextEpisodeContinuationRate ?? 0) - (worstCont.nextEpisodeContinuationRate ?? 0)
      );
      if (spread >= 10) {
        insights.push({
          id: `cont-spread-${bestCont.episodeId}-${worstCont.episodeId}`,
          category: 'continuation',
          severity: 'neutral',
          episodeId: worstCont.episodeId,
          episodeNumber: worstCont.episodeNumber,
          title: `Next-episode continuation varies by ${spread} pp across the season`,
          statement: `Episode ${pad2(bestCont.episodeNumber)} achieved the highest measured continuation rate (${bestCont.nextEpisodeContinuationRate}%), whereas Episode ${pad2(worstCont.episodeNumber)} recorded the lowest (${worstCont.nextEpisodeContinuationRate}%) against a series mean of ${meanContinuation}%.`,
          supportingMetrics: {
            highestContinuation: `Ep ${pad2(bestCont.episodeNumber)} (${bestCont.nextEpisodeContinuationRate}%)`,
            lowestContinuation: `Ep ${pad2(worstCont.episodeNumber)} (${worstCont.nextEpisodeContinuationRate}%)`,
            seriesMean: `${meanContinuation}%`,
          },
          dataBasis: 'Measured Fact',
        });
      }
    }
  }

  // 5. Paywall conversion bottleneck detection
  const paywallEps = sorted.filter(
    (e) => e.paywallViews !== null && e.paywallViews > 0 && e.paywallConversionRate !== null
  );
  if (paywallEps.length >= 2) {
    const highestPaywall = [...paywallEps].sort(
      (a, b) => (b.paywallConversionRate ?? 0) - (a.paywallConversionRate ?? 0)
    )[0];
    const lowestPaywall = [...paywallEps].sort(
      (a, b) => (a.paywallConversionRate ?? 0) - (b.paywallConversionRate ?? 0)
    )[0];
    if (highestPaywall.episodeId !== lowestPaywall.episodeId) {
      insights.push({
        id: `paywall-bottleneck-${lowestPaywall.episodeId}`,
        category: 'paywall',
        severity: 'warning',
        episodeId: lowestPaywall.episodeId,
        episodeNumber: lowestPaywall.episodeNumber,
        title: `Paywall conversion bottleneck observed on Episode ${pad2(lowestPaywall.episodeNumber)}`,
        statement: `Among episodes with paywall data, Episode ${pad2(highestPaywall.episodeNumber)} converted ${highestPaywall.paywallConversionRate}% of paywall views (${highestPaywall.paidConversions?.toLocaleString()} paid), while Episode ${pad2(lowestPaywall.episodeNumber)} converted ${lowestPaywall.paywallConversionRate}% across ${lowestPaywall.paywallViews?.toLocaleString()} paywall views.`,
        supportingMetrics: {
          topConverter: `Ep ${pad2(highestPaywall.episodeNumber)} (${highestPaywall.paywallConversionRate}%)`,
          bottleneckEpisode: `Ep ${pad2(lowestPaywall.episodeNumber)} (${lowestPaywall.paywallConversionRate}%)`,
          overallConversion:
            overallPaywallConversionRate !== null ? `${overallPaywallConversionRate}%` : 'Not available',
        },
        dataBasis: 'Measured Fact',
      });
    }
  }

  return {
    seriesStats: {
      meanCompletionRate: meanCompletion,
      stdDevCompletionRate: stdCompletion,
      meanRetentionPercent: meanRetention,
      meanContinuationRate: meanContinuation,
      meanWatchDurationSeconds: meanWatchDuration,
      meanRewatchRate: meanRewatch,
      totalViews,
      totalPaywallViews,
      totalPaidConversions,
      overallPaywallConversionRate,
      totalRevenue,
      strongCount,
      averageCount,
      weakCount,
    },
    insights: insights.slice(0, 12),
  };
}

// ============================================================================
// CSV Parsing, Ambiguity-Aware Column Mapping, and Strict Row-Level Validation
// ============================================================================

export const CANONICAL_CSV_FIELDS = [
  'series_id',
  'series_name',
  'episode_id',
  'episode_number',
  'episode_name',
  'viewer_id',
  'date',
  'timestamp',
  'total_views',
  'unique_viewers',
  'video_duration_seconds',
  'watch_duration_seconds',
  'completion_rate',
  'completed_views',
  'retention_0_seconds',
  'retention_10_seconds',
  'retention_25_percent',
  'retention_50_percent',
  'retention_75_percent',
  'retention_100_percent',
  'next_episode_views',
  'next_episode_continuation_rate',
  'rewatches',
  'rewatch_rate',
  'paywall_views',
  'paid_conversions',
  'revenue',
] as const;

export type CanonicalCsvField = (typeof CANONICAL_CSV_FIELDS)[number];

// Backward-compatible legacy alias map for customMapping callers
const LEGACY_FIELD_KEYS: Record<string, CanonicalCsvField> = {
  views: 'total_views',
  episode_title: 'episode_name',
  average_watch_duration_seconds: 'watch_duration_seconds',
  episode_duration_seconds: 'video_duration_seconds',
};

export const MANDATORY_CSV_FIELDS: CanonicalCsvField[] = [
  'episode_number',
  'date',
  'total_views',
];

export interface CsvValidationIssue {
  rowNumber: number;
  field: string;
  value: string;
  severity: 'error' | 'warning';
  message: string;
}

// Keep CsvValidationError alias for backward compatibility
export type CsvValidationError = CsvValidationIssue;

export interface AmbiguousMapping {
  field: CanonicalCsvField;
  candidateHeaders: string[];
  reason: string;
}

export interface MissingValueSummaryItem {
  field: CanonicalCsvField;
  mappedHeader: string | null;
  missingCount: number;
  totalRows: number;
}

export interface ValidatedAnalyticsRow {
  rowNumber: number;
  seriesIdRaw: string | null;
  seriesNameRaw: string | null;
  episodeIdRaw: string | null;
  episodeNumber: number;
  episodeTitle: string;
  viewerIdRaw: string | null;
  date: string;
  views: number;
  uniqueViewers: number | null;
  completedViews: number | null;
  nextEpisodeViews: number | null;
  rewatches: number | null;
  averageWatchDurationSeconds: number | null;
  episodeDurationSeconds: number | null;
  completionRate: number | null;
  averageRetentionPercent: number | null;
  rewatchRate: number | null;
  retention0s: number | null;
  retention10s: number | null;
  retention25: number | null;
  retention50: number | null;
  retention75: number | null;
  retention100: number | null;
  nextEpisodeContinuationRate: number | null;
  paywallViews: number | null;
  paidConversions: number | null;
  revenue: number | null;
  hasWarnings: boolean;
}

export interface CsvValidationReport {
  headers: string[];
  suggestedMapping: Record<CanonicalCsvField, string | null>;
  ambiguousMappings: AmbiguousMapping[];
  missingMandatoryColumns: CanonicalCsvField[];
  missingValueSummary: MissingValueSummaryItem[];
  totalRows: number;
  validRows: ValidatedAnalyticsRow[];
  rejectedRowNumbers: number[];
  warningRowNumbers: number[];
  errors: CsvValidationIssue[];
  warnings: CsvValidationIssue[];
  duplicateRows: number[];
  errorReportCsv: string;
}

const EXACT_ALIASES: Record<CanonicalCsvField, string[]> = {
  series_id: ['series_id', 'show_id'],
  series_name: ['series_name', 'series_title', 'show_name', 'show_title'],
  episode_id: ['episode_id', 'ep_id'],
  episode_number: ['episode_number', 'ep_num', 'episode_no', 'ep_no', 'episode_index'],
  episode_name: ['episode_name', 'episode_title', 'ep_title', 'ep_name', 'title'],
  viewer_id: ['viewer_id', 'user_id', 'account_id'],
  date: ['date', 'report_date', 'day', 'analytics_date', 'metric_date'],
  timestamp: ['timestamp', 'event_timestamp', 'recorded_at', 'created_at', 'datetime'],
  total_views: ['total_views', 'views', 'plays', 'video_views', 'episode_views'],
  unique_viewers: ['unique_viewers', 'unique_users', 'viewers', 'distinct_viewers'],
  video_duration_seconds: [
    'video_duration_seconds',
    'episode_duration_seconds',
    'duration_seconds',
    'video_length_seconds',
    'runtime_seconds',
    'runtime',
  ],
  watch_duration_seconds: [
    'watch_duration_seconds',
    'average_watch_duration_seconds',
    'avg_watch_duration_seconds',
    'avg_watch_time',
    'average_watch_duration',
    'watch_time_seconds',
  ],
  completion_rate: ['completion_rate', 'completion_pct', 'completion_percent', 'completion'],
  completed_views: ['completed_views', 'completions', 'finished_views', 'full_views'],
  retention_0_seconds: ['retention_0_seconds', 'retention_0s', 'ret_0s', 'retention_0'],
  retention_10_seconds: ['retention_10_seconds', 'retention_10s', 'ret_10s', 'retention_10'],
  retention_25_percent: ['retention_25_percent', 'retention_25', 'ret_25', 'retention_25_pct'],
  retention_50_percent: ['retention_50_percent', 'retention_50', 'ret_50', 'retention_50_pct'],
  retention_75_percent: ['retention_75_percent', 'retention_75', 'ret_75', 'retention_75_pct'],
  retention_100_percent: ['retention_100_percent', 'retention_100', 'ret_100', 'retention_100_pct'],
  next_episode_views: ['next_episode_views', 'next_ep_views', 'continued_views'],
  next_episode_continuation_rate: [
    'next_episode_continuation_rate',
    'continuation_rate',
    'next_ep_rate',
    'next_episode_rate',
  ],
  rewatches: ['rewatches', 'rewatch_count', 'replay_views', 'replays'],
  rewatch_rate: ['rewatch_rate', 'replay_rate', 'rewatch_pct'],
  paywall_views: ['paywall_views', 'paywall_impressions', 'gate_views'],
  paid_conversions: ['paid_conversions', 'conversions', 'purchases', 'paid_unlocks'],
  revenue: ['revenue', 'gross_revenue', 'revenue_usd', 'net_revenue'],
};

/**
 * Inspects CSV headers and maps unambiguous exact/alias columns.
 * When a header is ambiguous (e.g., "episode", "duration", "series", or multiple headers match the same field),
 * it flags the ambiguity instead of silently guessing without user confirmation.
 */
export function detectCsvHeaderMappings(headers: string[]): {
  mapping: Record<CanonicalCsvField, string | null>;
  ambiguousMappings: AmbiguousMapping[];
} {
  const normalized = headers.map((h) => ({
    original: h,
    norm: h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
  }));

  const mapping = {} as Record<CanonicalCsvField, string | null>;
  const ambiguousMappings: AmbiguousMapping[] = [];
  const usedHeaders = new Set<string>();

  for (const field of CANONICAL_CSV_FIELDS) {
    const exactMatch = normalized.find((h) => h.norm === field);
    if (exactMatch) {
      mapping[field] = exactMatch.original;
      usedHeaders.add(exactMatch.original);
      continue;
    }

    const aliasMatches = normalized.filter(
      (h) => !usedHeaders.has(h.original) && EXACT_ALIASES[field].includes(h.norm)
    );
    if (aliasMatches.length === 1) {
      mapping[field] = aliasMatches[0].original;
      usedHeaders.add(aliasMatches[0].original);
    } else if (aliasMatches.length > 1) {
      mapping[field] = null;
      ambiguousMappings.push({
        field,
        candidateHeaders: aliasMatches.map((m) => m.original),
        reason: `Multiple columns (${aliasMatches.map((m) => `"${m.original}"`).join(', ')}) match ${field}. Select one explicitly.`,
      });
    } else {
      mapping[field] = null;
    }
  }

  // Detect inherently ambiguous generic column names that were not mapped above
  const unmappedHeaders = normalized.filter((h) => !usedHeaders.has(h.original));
  for (const h of unmappedHeaders) {
    if (h.norm === 'duration') {
      // If watch_duration_seconds is already mapped, 'duration' clearly refers to video_duration_seconds
      if (mapping.watch_duration_seconds && !mapping.video_duration_seconds) {
        mapping.video_duration_seconds = h.original;
        usedHeaders.add(h.original);
      } else if (!mapping.video_duration_seconds && !mapping.watch_duration_seconds) {
        ambiguousMappings.push({
          field: 'video_duration_seconds',
          candidateHeaders: [h.original],
          reason: `Column "${h.original}" is ambiguous — confirm whether it represents video_duration_seconds or watch_duration_seconds.`,
        });
      }
    } else if (h.norm === 'episode') {
      if (!mapping.episode_name && !mapping.episode_number) {
        ambiguousMappings.push({
          field: 'episode_name',
          candidateHeaders: [h.original],
          reason: `Column "${h.original}" could be episode_name, episode_number, or episode_id — please map it explicitly.`,
        });
      }
    } else if (h.norm === 'series') {
      if (!mapping.series_name && !mapping.series_id) {
        ambiguousMappings.push({
          field: 'series_name',
          candidateHeaders: [h.original],
          reason: `Column "${h.original}" could be series_id or series_name — please confirm mapping.`,
        });
      }
    } else if (h.norm === 'retention' || h.norm === 'rate') {
      ambiguousMappings.push({
        field: 'retention_50_percent',
        candidateHeaders: [h.original],
        reason: `Generic column "${h.original}" cannot be auto-assigned safely — map it manually if needed.`,
      });
    }
  }

  return { mapping, ambiguousMappings };
}

export function autoMapCsvHeaders(headers: string[]): Record<CanonicalCsvField, string | null> {
  return detectCsvHeaderMappings(headers).mapping;
}

function extractEpisodeNumber(epNumRaw: string, epIdRaw: string): number | null {
  if (epNumRaw) {
    const n = Number(epNumRaw);
    if (Number.isInteger(n) && n > 0) return n;
    const digits = epNumRaw.match(/(\d+)/);
    if (digits) {
      const parsed = Number(digits[1]);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
    return null;
  }
  if (epIdRaw) {
    const digits = epIdRaw.match(/(\d+)/);
    if (digits) {
      const parsed = Number(digits[1]);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return null;
}

function normalizeDateOrTimestamp(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // YYYY-MM-DD exact
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return trimmed;
    }
    return null;
  }
  // ISO timestamp e.g. 2026-11-01T14:30:00Z or 2026-11-01 14:30:00
  const isoPrefix = trimmed.match(/^(\d{4}-\d{2}-\d{2})[T\s]/);
  if (isoPrefix) {
    return normalizeDateOrTimestamp(isoPrefix[1]);
  }
  return null;
}

export function generateValidationErrorReportCsv(
  issues: CsvValidationIssue[]
): string {
  const header = 'row_number,severity,field,supplied_value,reason';
  const lines = issues.map((issue) =>
    [
      issue.rowNumber === 0 ? 'Header' : String(issue.rowNumber),
      issue.severity,
      escapeCsvCell(issue.field),
      escapeCsvCell(issue.value),
      escapeCsvCell(issue.message),
    ].join(',')
  );
  return [header, ...lines].join('\n');
}

export function validateAnalyticsCsv(
  csvText: string,
  customMapping?: Partial<Record<string, string | null>>
): CsvValidationReport {
  const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
  });

  const headers = (parsed.meta.fields ?? []).filter((h) => h.trim().length > 0);
  const { mapping: autoMap, ambiguousMappings: detectedAmbiguous } = detectCsvHeaderMappings(headers);
  const mapping: Record<CanonicalCsvField, string | null> = { ...autoMap };

  const explicitlyTouchedFields = new Set<string>();
  const explicitlyAssignedHeaders = new Set<string>();

  if (customMapping) {
    for (const [rawKey, val] of Object.entries(customMapping)) {
      const canonicalKey = (LEGACY_FIELD_KEYS[rawKey] ?? rawKey) as CanonicalCsvField;
      if ((CANONICAL_CSV_FIELDS as readonly string[]).includes(canonicalKey)) {
        mapping[canonicalKey] = val ?? null;
        explicitlyTouchedFields.add(canonicalKey);
        if (val) explicitlyAssignedHeaders.add(val);
      }
    }
  }

  // Filter out ambiguities that the user has resolved via customMapping
  const ambiguousMappings = detectedAmbiguous.filter(
    (amb) =>
      !explicitlyTouchedFields.has(amb.field) &&
      !amb.candidateHeaders.some((cand) => explicitlyAssignedHeaders.has(cand))
  );

  const hasHeader = (f: CanonicalCsvField) => Boolean(mapping[f] && headers.includes(mapping[f]!));

  const missingMandatoryColumns: CanonicalCsvField[] = [];
  if (!hasHeader('episode_number') && !hasHeader('episode_id')) {
    missingMandatoryColumns.push('episode_number');
  }
  if (!hasHeader('date') && !hasHeader('timestamp')) {
    missingMandatoryColumns.push('date');
  }
  if (!hasHeader('total_views')) {
    missingMandatoryColumns.push('total_views');
  }

  const errors: CsvValidationIssue[] = [];
  const warnings: CsvValidationIssue[] = [];
  const validRows: ValidatedAnalyticsRow[] = [];
  const duplicateRows: number[] = [];
  const rejectedRowSet = new Set<number>();
  const warningRowSet = new Set<number>();
  const seenKeys = new Set<string>();

  if (missingMandatoryColumns.length > 0) {
    const missingErrors: CsvValidationIssue[] = missingMandatoryColumns.map((col) => ({
      rowNumber: 0,
      field: col,
      value: '',
      severity: 'error',
      message: `Mandatory column "${col}" is missing or unmapped.`,
    }));
    return {
      headers,
      suggestedMapping: mapping,
      ambiguousMappings,
      missingMandatoryColumns,
      missingValueSummary: [],
      totalRows: parsed.data.length,
      validRows: [],
      rejectedRowNumbers: [],
      warningRowNumbers: [],
      errors: missingErrors,
      warnings: [],
      duplicateRows: [],
      errorReportCsv: generateValidationErrorReportCsv(missingErrors),
    };
  }

  // Track missing values per canonical optional column across rows
  const missingCounts = new Map<CanonicalCsvField, number>();
  for (const field of CANONICAL_CSV_FIELDS) {
    missingCounts.set(field, 0);
  }

  parsed.data.forEach((rawRow, idx) => {
    const rowNumber = idx + 2; // 1-indexed header + row
    const rowErrors: CsvValidationIssue[] = [];
    const rowWarnings: CsvValidationIssue[] = [];

    const getVal = (field: CanonicalCsvField): string => {
      const col = mapping[field];
      if (!col) return '';
      const raw = rawRow[col];
      return raw === undefined || raw === null ? '' : String(raw).trim();
    };

    for (const field of CANONICAL_CSV_FIELDS) {
      if (!mapping[field] || getVal(field) === '') {
        missingCounts.set(field, (missingCounts.get(field) ?? 0) + 1);
      }
    }

    const parseOptionalInt = (field: CanonicalCsvField, min = 0): number | null => {
      const v = getVal(field);
      if (v === '') return null;
      const n = Number(v.replace(/,/g, ''));
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < min) {
        rowErrors.push({
          rowNumber,
          field,
          value: v,
          severity: 'error',
          message: `${field} must be a whole number >= ${min}.`,
        });
        return null;
      }
      return n;
    };

    const parseOptionalNumber = (field: CanonicalCsvField, min = 0, max?: number): number | null => {
      const v = getVal(field);
      if (v === '') return null;
      const cleaned = v.replace(/[%,$]/g, '');
      const n = Number(cleaned);
      if (!Number.isFinite(n) || n < min || (max !== undefined && n > max)) {
        rowErrors.push({
          rowNumber,
          field,
          value: v,
          severity: 'error',
          message:
            max !== undefined
              ? `${field} must be a number between ${min} and ${max}.`
              : `${field} must be a number >= ${min}.`,
        });
        return null;
      }
      return n;
    };

    // Series identifiers (when mapped, ensure non-empty if series_id is explicitly provided)
    const seriesIdRaw = getVal('series_id') || null;
    const seriesNameRaw = getVal('series_name') || null;

    // Episode identifier
    const epNumRaw = getVal('episode_number');
    const epIdRaw = getVal('episode_id') || null;
    const episodeNumber = extractEpisodeNumber(epNumRaw, epIdRaw ?? '');
    if (episodeNumber === null) {
      rowErrors.push({
        rowNumber,
        field: hasHeader('episode_number') ? 'episode_number' : 'episode_id',
        value: epNumRaw || epIdRaw || '',
        severity: 'error',
        message: 'Episode identifier must contain a valid positive episode number (e.g., 1 or EP01).',
      });
    }

    // Date / Timestamp
    const rawDateInput = getVal('date') || getVal('timestamp');
    const dateVal = normalizeDateOrTimestamp(rawDateInput);
    if (!dateVal) {
      rowErrors.push({
        rowNumber,
        field: hasHeader('date') ? 'date' : 'timestamp',
        value: rawDateInput,
        severity: 'error',
        message: 'date/timestamp must be a valid YYYY-MM-DD date or ISO-8601 timestamp.',
      });
    }

    // Total views
    const viewsRaw = getVal('total_views');
    const views = Number(viewsRaw.replace(/,/g, ''));
    if (!viewsRaw || !Number.isFinite(views) || !Number.isInteger(views) || views < 0) {
      rowErrors.push({
        rowNumber,
        field: 'total_views',
        value: viewsRaw,
        severity: 'error',
        message: 'total_views must be a non-negative integer.',
      });
    }

    // Optional integer audience fields
    const uniqueViewers = parseOptionalInt('unique_viewers', 0);
    if (uniqueViewers !== null && Number.isFinite(views) && uniqueViewers > views) {
      rowErrors.push({
        rowNumber,
        field: 'unique_viewers',
        value: String(uniqueViewers),
        severity: 'error',
        message: 'unique_viewers cannot exceed total_views.',
      });
    }

    const completedViews = parseOptionalInt('completed_views', 0);
    if (completedViews !== null && Number.isFinite(views) && completedViews > views) {
      rowErrors.push({
        rowNumber,
        field: 'completed_views',
        value: String(completedViews),
        severity: 'error',
        message: 'completed_views cannot exceed total_views.',
      });
    }

    const nextEpisodeViews = parseOptionalInt('next_episode_views', 0);
    if (nextEpisodeViews !== null && Number.isFinite(views) && nextEpisodeViews > views) {
      rowErrors.push({
        rowNumber,
        field: 'next_episode_views',
        value: String(nextEpisodeViews),
        severity: 'error',
        message: 'next_episode_views cannot exceed eligible episode audience (total_views).',
      });
    }

    const rewatches = parseOptionalInt('rewatches', 0);

    // Durations
    const avgWatch = parseOptionalNumber('watch_duration_seconds', 0);
    const epDur = parseOptionalNumber('video_duration_seconds', 1);
    if (avgWatch !== null && epDur !== null && avgWatch > epDur * 2.5) {
      rowErrors.push({
        rowNumber,
        field: 'watch_duration_seconds',
        value: String(avgWatch),
        severity: 'error',
        message: 'watch_duration_seconds is implausibly higher than video_duration_seconds (>2.5x).',
      });
    }

    // Percentage metrics
    const completionRateRaw = parseOptionalNumber('completion_rate', 0, 100);
    const retention0s = parseOptionalNumber('retention_0_seconds', 0, 100);
    const retention10s = parseOptionalNumber('retention_10_seconds', 0, 100);
    const retention25 = parseOptionalNumber('retention_25_percent', 0, 100);
    const retention50 = parseOptionalNumber('retention_50_percent', 0, 100);
    const retention75 = parseOptionalNumber('retention_75_percent', 0, 100);
    const retention100 = parseOptionalNumber('retention_100_percent', 0, 100);
    const nextContRaw = parseOptionalNumber('next_episode_continuation_rate', 0, 100);
    const rewatchRateRaw = parseOptionalNumber('rewatch_rate', 0);

    // Non-increasing retention checkpoint check (WARNING only — never silently modified)
    const rawCheckpoints: Array<{ field: CanonicalCsvField; label: string; value: number | null }> = [
      { field: 'retention_0_seconds', label: '0s', value: retention0s },
      { field: 'retention_10_seconds', label: '10s', value: retention10s },
      { field: 'retention_25_percent', label: '25%', value: retention25 },
      { field: 'retention_50_percent', label: '50%', value: retention50 },
      { field: 'retention_75_percent', label: '75%', value: retention75 },
      { field: 'retention_100_percent', label: '100%', value: retention100 },
    ];
    const checkpointSeq = rawCheckpoints.filter((c) => c.value !== null);

    for (let i = 1; i < checkpointSeq.length; i++) {
      const prev = checkpointSeq[i - 1];
      const curr = checkpointSeq[i];
      if ((curr.value as number) > (prev.value as number)) {
        rowWarnings.push({
          rowNumber,
          field: curr.field,
          value: String(curr.value),
          severity: 'warning',
          message: `Non-monotonic retention: ${curr.label} (${curr.value}%) exceeds ${prev.label} (${prev.value}%). Preserved as supplied without modification.`,
        });
      }
    }

    // Paywall & revenue
    const paywallViews = parseOptionalInt('paywall_views', 0);
    const paidConversions = parseOptionalInt('paid_conversions', 0);
    const revenue = parseOptionalNumber('revenue', 0);

    if (paywallViews !== null && paidConversions !== null && paidConversions > paywallViews) {
      rowErrors.push({
        rowNumber,
        field: 'paid_conversions',
        value: String(paidConversions),
        severity: 'error',
        message: 'paid_conversions cannot exceed paywall_views.',
      });
    }

    if (paidConversions !== null && paidConversions > 0 && paywallViews === null) {
      rowWarnings.push({
        rowNumber,
        field: 'paywall_views',
        value: '',
        severity: 'warning',
        message: 'paid_conversions supplied without paywall_views; paywall conversion rate will be "Not available".',
      });
    }

    // Duplicate record detection
    const viewerIdRaw = getVal('viewer_id') || null;
    const dedupKey = `${seriesIdRaw ?? seriesNameRaw ?? 'default'}::${episodeNumber ?? 'bad'}::${dateVal ?? rawDateInput}::${viewerIdRaw ?? 'agg'}`;
    if (seenKeys.has(dedupKey)) {
      duplicateRows.push(rowNumber);
      rowErrors.push({
        rowNumber,
        field: 'episode_number',
        value: `Ep ${episodeNumber ?? epNumRaw} on ${dateVal ?? rawDateInput}`,
        severity: 'error',
        message: 'Duplicate record detected for this episode and date.',
      });
    } else {
      seenKeys.add(dedupKey);
    }

    if (rowWarnings.length > 0) {
      warnings.push(...rowWarnings);
      warningRowSet.add(rowNumber);
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      rejectedRowSet.add(rowNumber);
    } else if (episodeNumber !== null && dateVal !== null) {
      const computedCompletion = calculateCompletionRate(
        completionRateRaw,
        avgWatch,
        epDur,
        retention100,
        completedViews,
        views
      );
      const computedContinuation = calculateContinuationRate(
        nextContRaw,
        nextEpisodeViews,
        views
      );
      const computedRewatchRate = calculateRewatchRate(rewatchRateRaw, rewatches, views);

      const postStartVals = [retention10s, retention25, retention50, retention75, retention100].filter(
        (v): v is number => v !== null
      );
      const averageRetentionPercent = postStartVals.length > 0 ? round2(mean(postStartVals)) : null;

      validRows.push({
        rowNumber,
        seriesIdRaw,
        seriesNameRaw,
        episodeIdRaw: epIdRaw,
        episodeNumber,
        episodeTitle: getVal('episode_name') || `Episode ${pad2(episodeNumber)}`,
        viewerIdRaw,
        date: dateVal,
        views,
        uniqueViewers,
        completedViews,
        nextEpisodeViews,
        rewatches,
        averageWatchDurationSeconds: avgWatch,
        episodeDurationSeconds: epDur,
        completionRate: computedCompletion,
        averageRetentionPercent,
        rewatchRate: computedRewatchRate,
        retention0s,
        retention10s,
        retention25,
        retention50,
        retention75,
        retention100,
        nextEpisodeContinuationRate: computedContinuation,
        paywallViews,
        paidConversions,
        revenue,
        hasWarnings: rowWarnings.length > 0,
      });
    }
  });

  // Cross-episode check: warn if Episode N+1 views significantly exceed Episode N views on same date/series (informational warning)
  const missingValueSummary: MissingValueSummaryItem[] = CANONICAL_CSV_FIELDS.filter(
    (f) => !['series_id', 'series_name', 'episode_id', 'episode_number', 'episode_name', 'viewer_id', 'date', 'timestamp', 'total_views'].includes(f)
  )
    .map((field) => ({
      field,
      mappedHeader: mapping[field],
      missingCount: missingCounts.get(field) ?? parsed.data.length,
      totalRows: parsed.data.length,
    }))
    .filter((item) => item.missingCount > 0);

  const allIssues = [...errors, ...warnings].sort((a, b) => a.rowNumber - b.rowNumber);

  return {
    headers,
    suggestedMapping: mapping,
    ambiguousMappings,
    missingMandatoryColumns,
    missingValueSummary,
    totalRows: parsed.data.length,
    validRows,
    rejectedRowNumbers: Array.from(rejectedRowSet).sort((a, b) => a - b),
    warningRowNumbers: Array.from(warningRowSet).sort((a, b) => a - b),
    errors,
    warnings,
    duplicateRows,
    errorReportCsv: generateValidationErrorReportCsv(allIssues),
  };
}

export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  // Neutralize leading spreadsheet formula characters on string values
  const safe = /^[=+\-@\t\r]/.test(raw) && Number.isNaN(Number(raw)) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function describeTimelineSection(fromLabel: string, toLabel: string): string {
  if (fromLabel === '0s' || toLabel === '10s') return 'opening hook window';
  if (fromLabel === '10s' || toLabel === '25%') return 'early setup section';
  if (fromLabel === '25%' || toLabel === '50%') return 'middle section';
  if (fromLabel === '50%' || toLabel === '75%') return 'late-middle escalation';
  return 'final act and ending';
}

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function stdDev(values: number[]): number {
  const m = mean(values);
  const variance = values.reduce((acc, v) => acc + (v - m) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}
