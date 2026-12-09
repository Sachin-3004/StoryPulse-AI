/**
 * Deterministic Experiment Lab calculation engine and methodological integrity taxonomy.
 * Separates observational before-and-after comparisons from external randomized split tests
 * and computes exact absolute + relative percentage improvements without zero-division errors.
 */

export const CREATIVE_CHANGE_CATEGORIES = [
  'Opening Hook',
  'Conflict Timing',
  'Pacing & Scene Cuts',
  'Dialogue Compression',
  'Emotional Beat',
  'Cliffhanger & Ending',
  'Paywall Placement',
] as const;

export type CreativeChangeCategory = (typeof CREATIVE_CHANGE_CATEGORIES)[number];

export const CREATIVE_CHANGE_CATEGORY_META: Array<{
  category: CreativeChangeCategory;
  focusWindow: string;
  description: string;
}> = [
  {
    category: 'Opening Hook',
    focusWindow: '0s – 10s',
    description: 'Cold-open framing, immediate curiosity gap, or first-line dramatic hook.',
  },
  {
    category: 'Conflict Timing',
    focusWindow: '10% – 35%',
    description: 'Moving the central dramatic stakes or confrontation earlier in the episode.',
  },
  {
    category: 'Pacing & Scene Cuts',
    focusWindow: '25% – 75%',
    description: 'Tightening scene transitions, trimming static holds, or restructuring beat cadence.',
  },
  {
    category: 'Dialogue Compression',
    focusWindow: 'Full Episode',
    description: 'Cutting exposition-heavy monologues in favour of subtext and visual action.',
  },
  {
    category: 'Emotional Beat',
    focusWindow: '40% – 80%',
    description: 'Sharpening character decisions, reveals, vulnerability, or relational turning points.',
  },
  {
    category: 'Cliffhanger & Ending',
    focusWindow: '80% – 100%',
    description: 'Reworking the final twist, unresolved question, or cut-to-black timing for continuation.',
  },
  {
    category: 'Paywall Placement',
    focusWindow: 'Episode Boundary / Unlock Gate',
    description: 'Adjusting unlock gate timing, preview teaser length, or value framing before conversion.',
  },
];

export const COMPARISON_DESIGNS = [
  'Before-and-After Observational Comparison',
  'Cohort / Release-Window Comparison',
  'Randomized Controlled Split (External Platform)',
] as const;

export type ComparisonDesign = (typeof COMPARISON_DESIGNS)[number];

export const COMPARISON_DESIGN_META: Record<
  ComparisonDesign,
  {
    isControlledAbTest: boolean;
    integrityLabel: string;
    shortBadge: string;
    caveat: string;
  }
> = {
  'Before-and-After Observational Comparison': {
    isControlledAbTest: false,
    integrityLabel: 'Observational Comparison (Not Randomized A/B)',
    shortBadge: 'Observational — Before vs. After',
    caveat:
      'Observational before-and-after measurement only. Traffic mix, promotion cycles, day-of-week effects, or organic audience decay can influence results—do not treat as proven causal A/B lift.',
  },
  'Cohort / Release-Window Comparison': {
    isControlledAbTest: false,
    integrityLabel: 'Observational Cohort Comparison (Not Randomized A/B)',
    shortBadge: 'Observational — Cohort Window',
    caveat:
      'Non-randomized cohort comparison across release windows or channels. Acquisition source and audience composition differences may confound observed metric changes.',
  },
  'Randomized Controlled Split (External Platform)': {
    isControlledAbTest: true,
    integrityLabel: 'External Randomized A/B Split Test (User-Reported)',
    shortBadge: 'External Controlled A/B Split',
    caveat:
      'External randomized split test reported by the studio. StoryPulse AI calculates exact metric deltas from supplied figures; confirm equal traffic randomization and statistical power in your distribution platform.',
  },
};

export const EXPERIMENT_METRIC_OPTIONS = [
  'Completion Rate (%)',
  '10-Second Retention (%)',
  '25% Checkpoint Retention (%)',
  '50% Midpoint Retention (%)',
  '75% Checkpoint Retention (%)',
  'Average Retention (%)',
  'Next-Episode Continuation Rate (%)',
  'Rewatch Rate (%)',
  'Paywall Conversion Rate (%)',
  'Average Watch Duration (sec)',
  'Revenue (USD)',
] as const;

export function getComparisonDesignMeta(design: string | null | undefined) {
  if (design === 'Randomized Controlled Split (External Platform)') {
    return COMPARISON_DESIGN_META['Randomized Controlled Split (External Platform)'];
  }
  if (design === 'Cohort / Release-Window Comparison') {
    return COMPARISON_DESIGN_META['Cohort / Release-Window Comparison'];
  }
  return COMPARISON_DESIGN_META['Before-and-After Observational Comparison'];
}

export interface ExperimentDeltaCalculation {
  deltaAbsolute: number;
  deltaRelativePercent: number | null;
  direction: 'improved' | 'declined' | 'unchanged';
}

/**
 * Deterministic calculation of absolute delta and relative percentage improvement.
 * Guarded against division by zero: returns deltaRelativePercent = null when baselineValue === 0.
 */
export function computeExperimentResultDelta(
  baselineValue: number,
  testValue: number
): ExperimentDeltaCalculation {
  const deltaAbsolute = Math.round((testValue - baselineValue) * 100) / 100;
  const deltaRelativePercent =
    baselineValue === 0
      ? null
      : Math.round(((testValue - baselineValue) / Math.abs(baselineValue)) * 10000) / 100;

  const direction: 'improved' | 'declined' | 'unchanged' =
    deltaAbsolute > 0 ? 'improved' : deltaAbsolute < 0 ? 'declined' : 'unchanged';

  return {
    deltaAbsolute,
    deltaRelativePercent,
    direction,
  };
}

export interface ExperimentOutcomeSummary {
  totalMeasurements: number;
  improvedCount: number;
  declinedCount: number;
  unchangedCount: number;
  averageRelativeLiftPercent: number | null;
  hasLowSampleWarning: boolean;
  sampleSizeWarningMessage: string | null;
  isControlledAbTest: boolean;
  integrityLabel: string;
  shortBadge: string;
  integrityCaveat: string;
}

export function summarizeExperimentOutcomes(
  results: Array<{
    baselineValue: number;
    testValue: number;
    deltaAbsolute: number;
    deltaRelativePercent?: number | null;
    sampleSizeBaseline?: number | null;
    sampleSizeTest?: number | null;
  }>,
  comparisonDesign: string | null | undefined
): ExperimentOutcomeSummary {
  const meta = getComparisonDesignMeta(comparisonDesign);

  let improvedCount = 0;
  let declinedCount = 0;
  let unchangedCount = 0;
  const validRelatives: number[] = [];
  let missingSampleCount = 0;
  let smallSampleCount = 0;

  for (const r of results) {
    const calc = computeExperimentResultDelta(r.baselineValue, r.testValue);
    if (calc.direction === 'improved') improvedCount += 1;
    else if (calc.direction === 'declined') declinedCount += 1;
    else unchangedCount += 1;

    const rel =
      typeof r.deltaRelativePercent === 'number'
        ? r.deltaRelativePercent
        : calc.deltaRelativePercent;
    if (typeof rel === 'number' && Number.isFinite(rel)) {
      validRelatives.push(rel);
    }

    if (r.sampleSizeBaseline == null || r.sampleSizeTest == null) {
      missingSampleCount += 1;
    } else if (r.sampleSizeBaseline < 1000 || r.sampleSizeTest < 1000) {
      smallSampleCount += 1;
    }
  }

  const averageRelativeLiftPercent =
    validRelatives.length > 0
      ? Math.round(
          (validRelatives.reduce((sum, v) => sum + v, 0) / validRelatives.length) * 100
        ) / 100
      : null;

  let sampleSizeWarningMessage: string | null = null;
  if (results.length > 0) {
    if (smallSampleCount > 0) {
      sampleSizeWarningMessage =
        'One or more logged metrics have a sample size under 1,000 viewers — small cohorts carry higher variance.';
    } else if (missingSampleCount > 0) {
      sampleSizeWarningMessage =
        'Baseline or test sample sizes were not supplied on all logged rows; add viewer counts to judge reliability.';
    }
  }

  return {
    totalMeasurements: results.length,
    improvedCount,
    declinedCount,
    unchangedCount,
    averageRelativeLiftPercent,
    hasLowSampleWarning: Boolean(sampleSizeWarningMessage),
    sampleSizeWarningMessage,
    isControlledAbTest: meta.isControlledAbTest,
    integrityLabel: meta.integrityLabel,
    shortBadge: meta.shortBadge,
    integrityCaveat: meta.caveat,
  };
}
