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
  relativeDropPercent: number; // % of remaining viewers lost in this segment
  isLargestDrop: boolean;
}

export interface EpisodeMetricSummary {
  episodeId: number;
  episodeNumber: number;
  episodeTitle: string;
  seriesId: number;
  seriesTitle?: string;
  date: string;
  views: number;
  uniqueViewers: number | null;
  averageWatchDurationSeconds: number | null;
  episodeDurationSeconds: number | null;
  completionRate: number | null;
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

/**
 * Computes completion rate deterministically when not supplied directly.
 * Never fabricates values if neither completionRate nor durations exist.
 */
export function calculateCompletionRate(
  explicitCompletionRate: number | null | undefined,
  avgWatchSeconds: number | null | undefined,
  episodeDurationSeconds: number | null | undefined,
  retention100: number | null | undefined
): number | null {
  if (typeof explicitCompletionRate === 'number' && Number.isFinite(explicitCompletionRate)) {
    return round2(clamp(explicitCompletionRate, 0, 100));
  }
  if (typeof retention100 === 'number' && Number.isFinite(retention100)) {
    return round2(clamp(retention100, 0, 100));
  }
  if (
    typeof avgWatchSeconds === 'number' &&
    typeof episodeDurationSeconds === 'number' &&
    episodeDurationSeconds > 0
  ) {
    return round2(clamp((avgWatchSeconds / episodeDurationSeconds) * 100, 0, 100));
  }
  return null;
}

/**
 * Computes consecutive drop-off deltas between sorted retention checkpoints.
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
    paywallViews > 0 &&
    paidConversions >= 0
  ) {
    return round2((paidConversions / paywallViews) * 100);
  }
  return null;
}

/**
 * Statistical Retention Intelligence Engine.
 * Performs purely deterministic math & comparative statistics (mean, std dev, z-score, segment deltas).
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
    meanContinuationRate: number | null;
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
  const continuationValues = sorted
    .map((e) => e.nextEpisodeContinuationRate)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const meanCompletion = completionValues.length > 0 ? round2(mean(completionValues)) : null;
  const stdCompletion = completionValues.length > 1 ? round2(stdDev(completionValues)) : null;
  const meanContinuation = continuationValues.length > 0 ? round2(mean(continuationValues)) : null;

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

  // 1. Largest measured drop-off per episode (highlighting sharpest outliers)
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
      statement: `Episode ${pad2(ep.episodeNumber)} ("${ep.episodeTitle}") experienced its largest measured audience decline during the ${sectionLabel} (${seg.fromLabel} to ${seg.toLabel}), dropping ${seg.dropPercent} percentage points from ${seg.fromPercent}% to ${seg.toPercent}%.`,
      supportingMetrics: {
        dropPercentagePoints: seg.dropPercent,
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

  // 3. Strong retention intervals (smallest drop between 10s -> 75%)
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
      meanContinuationRate: meanContinuation,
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
// CSV Parsing, Column Mapping, and Strict Row-Level Validation
// ============================================================================

export const CANONICAL_CSV_FIELDS = [
  'series_id',
  'episode_number',
  'episode_title',
  'date',
  'views',
  'unique_viewers',
  'average_watch_duration_seconds',
  'episode_duration_seconds',
  'completion_rate',
  'retention_10_seconds',
  'retention_25_percent',
  'retention_50_percent',
  'retention_75_percent',
  'retention_100_percent',
  'next_episode_continuation_rate',
  'paywall_views',
  'paid_conversions',
  'revenue',
] as const;

export type CanonicalCsvField = (typeof CANONICAL_CSV_FIELDS)[number];

export const MANDATORY_CSV_FIELDS: CanonicalCsvField[] = [
  'episode_number',
  'date',
  'views',
];

export interface CsvValidationError {
  rowNumber: number;
  field: string;
  value: string;
  message: string;
}

export interface ValidatedAnalyticsRow {
  rowNumber: number;
  seriesIdRaw: string | null;
  episodeNumber: number;
  episodeTitle: string;
  date: string;
  views: number;
  uniqueViewers: number | null;
  averageWatchDurationSeconds: number | null;
  episodeDurationSeconds: number | null;
  completionRate: number | null;
  retention10s: number | null;
  retention25: number | null;
  retention50: number | null;
  retention75: number | null;
  retention100: number | null;
  nextEpisodeContinuationRate: number | null;
  paywallViews: number | null;
  paidConversions: number | null;
  revenue: number | null;
}

export interface CsvValidationReport {
  headers: string[];
  suggestedMapping: Record<CanonicalCsvField, string | null>;
  missingMandatoryColumns: CanonicalCsvField[];
  totalRows: number;
  validRows: ValidatedAnalyticsRow[];
  errors: CsvValidationError[];
  duplicateRows: number[];
}

export function autoMapCsvHeaders(headers: string[]): Record<CanonicalCsvField, string | null> {
  const normalized = headers.map((h) => ({
    original: h,
    norm: h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
  }));

  const aliases: Record<CanonicalCsvField, string[]> = {
    series_id: ['series_id', 'series', 'show_id'],
    episode_number: ['episode_number', 'ep_num', 'episode_no', 'ep_no', 'episode'],
    episode_title: ['episode_title', 'ep_title', 'title', 'episode_name'],
    date: ['date', 'report_date', 'day', 'analytics_date'],
    views: ['views', 'total_views', 'plays', 'impressions'],
    unique_viewers: ['unique_viewers', 'unique_users', 'viewers'],
    average_watch_duration_seconds: [
      'average_watch_duration_seconds',
      'avg_watch_duration_seconds',
      'avg_watch_time',
      'average_watch_duration',
    ],
    episode_duration_seconds: ['episode_duration_seconds', 'duration_seconds', 'duration', 'runtime'],
    completion_rate: ['completion_rate', 'completion_pct', 'completion'],
    retention_10_seconds: ['retention_10_seconds', 'retention_10s', 'ret_10s'],
    retention_25_percent: ['retention_25_percent', 'retention_25', 'ret_25'],
    retention_50_percent: ['retention_50_percent', 'retention_50', 'ret_50'],
    retention_75_percent: ['retention_75_percent', 'retention_75', 'ret_75'],
    retention_100_percent: ['retention_100_percent', 'retention_100', 'ret_100'],
    next_episode_continuation_rate: [
      'next_episode_continuation_rate',
      'continuation_rate',
      'next_ep_rate',
    ],
    paywall_views: ['paywall_views', 'paywall_impressions'],
    paid_conversions: ['paid_conversions', 'conversions', 'purchases'],
    revenue: ['revenue', 'gross_revenue', 'revenue_usd'],
  };

  const result = {} as Record<CanonicalCsvField, string | null>;
  for (const field of CANONICAL_CSV_FIELDS) {
    const match = normalized.find((h) => aliases[field].includes(h.norm));
    result[field] = match ? match.original : null;
  }
  return result;
}

export function validateAnalyticsCsv(
  csvText: string,
  customMapping?: Partial<Record<CanonicalCsvField, string | null>>
): CsvValidationReport {
  const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
  });

  const headers = parsed.meta.fields ?? [];
  const autoMap = autoMapCsvHeaders(headers);
  const mapping: Record<CanonicalCsvField, string | null> = { ...autoMap };
  if (customMapping) {
    for (const field of CANONICAL_CSV_FIELDS) {
      if (field in customMapping) {
        mapping[field] = customMapping[field] ?? null;
      }
    }
  }

  const missingMandatoryColumns = MANDATORY_CSV_FIELDS.filter(
    (f) => !mapping[f] || !headers.includes(mapping[f]!)
  );

  const errors: CsvValidationError[] = [];
  const validRows: ValidatedAnalyticsRow[] = [];
  const duplicateRows: number[] = [];
  const seenKeys = new Set<string>();

  if (missingMandatoryColumns.length > 0) {
    return {
      headers,
      suggestedMapping: mapping,
      missingMandatoryColumns,
      totalRows: parsed.data.length,
      validRows: [],
      errors: missingMandatoryColumns.map((col) => ({
        rowNumber: 0,
        field: col,
        value: '',
        message: `Mandatory column "${col}" is missing or unmapped.`,
      })),
      duplicateRows: [],
    };
  }

  parsed.data.forEach((rawRow, idx) => {
    const rowNumber = idx + 2; // 1-indexed header + row
    const rowErrors: CsvValidationError[] = [];

    const getVal = (field: CanonicalCsvField): string => {
      const col = mapping[field];
      if (!col) return '';
      const raw = rawRow[col];
      return raw === undefined || raw === null ? '' : String(raw).trim();
    };

    const parseOptionalInt = (field: CanonicalCsvField, min = 0): number | null => {
      const v = getVal(field);
      if (v === '') return null;
      const n = Number(v.replace(/,/g, ''));
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < min) {
        rowErrors.push({
          rowNumber,
          field,
          value: v,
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
          message:
            max !== undefined
              ? `${field} must be a number between ${min} and ${max}.`
              : `${field} must be a number >= ${min}.`,
        });
        return null;
      }
      return n;
    };

    const epNumRaw = getVal('episode_number');
    const episodeNumber = Number(epNumRaw);
    if (!epNumRaw || !Number.isInteger(episodeNumber) || episodeNumber <= 0) {
      rowErrors.push({
        rowNumber,
        field: 'episode_number',
        value: epNumRaw,
        message: 'episode_number must be a positive integer.',
      });
    }

    const dateVal = getVal('date');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      rowErrors.push({
        rowNumber,
        field: 'date',
        value: dateVal,
        message: 'date must be in YYYY-MM-DD format.',
      });
    }

    const viewsRaw = getVal('views');
    const views = Number(viewsRaw.replace(/,/g, ''));
    if (!viewsRaw || !Number.isFinite(views) || !Number.isInteger(views) || views < 0) {
      rowErrors.push({
        rowNumber,
        field: 'views',
        value: viewsRaw,
        message: 'views must be a non-negative integer.',
      });
    }

    const uniqueViewers = parseOptionalInt('unique_viewers', 0);
    if (uniqueViewers !== null && Number.isFinite(views) && uniqueViewers > views) {
      rowErrors.push({
        rowNumber,
        field: 'unique_viewers',
        value: String(uniqueViewers),
        message: 'unique_viewers cannot exceed total views.',
      });
    }

    const avgWatch = parseOptionalNumber('average_watch_duration_seconds', 0);
    const epDur = parseOptionalNumber('episode_duration_seconds', 1);
    if (avgWatch !== null && epDur !== null && avgWatch > epDur * 2.5) {
      rowErrors.push({
        rowNumber,
        field: 'average_watch_duration_seconds',
        value: String(avgWatch),
        message: 'average_watch_duration_seconds is implausibly higher than episode_duration_seconds.',
      });
    }

    const completionRateRaw = parseOptionalNumber('completion_rate', 0, 100);
    const retention10s = parseOptionalNumber('retention_10_seconds', 0, 100);
    const retention25 = parseOptionalNumber('retention_25_percent', 0, 100);
    const retention50 = parseOptionalNumber('retention_50_percent', 0, 100);
    const retention75 = parseOptionalNumber('retention_75_percent', 0, 100);
    const retention100 = parseOptionalNumber('retention_100_percent', 0, 100);
    const nextCont = parseOptionalNumber('next_episode_continuation_rate', 0, 100);
    const paywallViews = parseOptionalInt('paywall_views', 0);
    const paidConversions = parseOptionalInt('paid_conversions', 0);
    const revenue = parseOptionalNumber('revenue', 0);

    if (paywallViews !== null && paidConversions !== null && paidConversions > paywallViews) {
      rowErrors.push({
        rowNumber,
        field: 'paid_conversions',
        value: String(paidConversions),
        message: 'paid_conversions cannot exceed paywall_views.',
      });
    }

    // Duplicate record check (series_id + episode_number + date)
    const seriesIdRaw = getVal('series_id') || null;
    const dedupKey = `${seriesIdRaw ?? 'default'}::${episodeNumber}::${dateVal}`;
    if (seenKeys.has(dedupKey)) {
      duplicateRows.push(rowNumber);
      rowErrors.push({
        rowNumber,
        field: 'episode_number',
        value: `Ep ${episodeNumber} on ${dateVal}`,
        message: 'Duplicate record detected for this episode and date.',
      });
    } else {
      seenKeys.add(dedupKey);
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
    } else {
      const computedCompletion = calculateCompletionRate(
        completionRateRaw,
        avgWatch,
        epDur,
        retention100
      );
      validRows.push({
        rowNumber,
        seriesIdRaw,
        episodeNumber,
        episodeTitle: getVal('episode_title') || `Episode ${pad2(episodeNumber)}`,
        date: dateVal,
        views,
        uniqueViewers,
        averageWatchDurationSeconds: avgWatch,
        episodeDurationSeconds: epDur,
        completionRate: computedCompletion,
        retention10s,
        retention25,
        retention50,
        retention75,
        retention100,
        nextEpisodeContinuationRate: nextCont,
        paywallViews,
        paidConversions,
        revenue,
      });
    }
  });

  return {
    headers,
    suggestedMapping: mapping,
    missingMandatoryColumns,
    totalRows: parsed.data.length,
    validRows,
    errors,
    duplicateRows,
  };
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
