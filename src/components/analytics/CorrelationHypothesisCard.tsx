import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Database,
  FileText,
  FlaskConical,
  HelpCircle,
  Sparkles,
} from 'lucide-react';
import { padEpisode } from '../../lib/utils.ts';
import { Button } from '../ui/primitives.tsx';

export interface CorrelationInsightRecord {
  id: number;
  seriesId?: number | null;
  episodeId?: number | null;
  seriesTitle?: string | null;
  episodeNumber?: number | null;
  episodeTitle?: string | null;
  scriptId?: number | null;
  scriptVersionNumber?: number | null;
  scriptVersionLabel?: string | null;
  dataSource?: string | null;
  datasetLabel?: string | null;
  isDemoData?: boolean;
  title: string;
  measuredEvidence: string;
  scriptEvidence: string;
  combinedInterpretation: string;
  confidenceLevel: string;
  alternativeExplanations?: string[];
  dataLimitations?: string[];
  suggestedExperiment: string;
}

function confidenceStyle(level: string): string {
  const norm = level.toLowerCase();
  if (norm.includes('strong')) {
    return 'text-[#21C58E] border-[#21C58E]/30 bg-[#21C58E]/10';
  }
  if (norm.includes('low')) {
    return 'text-[#F06464] border-[#F06464]/30 bg-[#F06464]/10';
  }
  return 'text-[#F5B942] border-[#F5B942]/30 bg-[#F5B942]/10';
}

export function CorrelationHypothesisCard({
  insight,
  onTestExperiment,
}: {
  insight: CorrelationInsightRecord;
  onTestExperiment?: () => void;
}) {
  const [showCaveats, setShowCaveats] = useState(true);
  const altList = Array.isArray(insight.alternativeExplanations)
    ? insight.alternativeExplanations
    : [];
  const limList = Array.isArray(insight.dataLimitations) ? insight.dataLimitations : [];

  const datasetDisplay =
    insight.datasetLabel ||
    (insight.dataSource === 'demo' || insight.isDemoData
      ? 'Simulated Demo Data'
      : 'Uploaded Dataset');

  const scriptDisplay = insight.scriptVersionNumber
    ? `Script v${insight.scriptVersionNumber}${insight.scriptVersionLabel ? ` (${insight.scriptVersionLabel})` : ''}`
    : 'Episode Script';

  return (
    <div className="py-5 first:pt-0 last:pb-0 space-y-4">
      {/* Header & Provenance Bar */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            {insight.seriesTitle && (
              <span className="text-[#CBD5E1]">{insight.seriesTitle}</span>
            )}
            {insight.episodeNumber ? (
              <span className="text-[#35A7FF]">{padEpisode(insight.episodeNumber)}</span>
            ) : null}
            <span className="text-[#64748B]">·</span>
            <span className="text-[#94A3B8] inline-flex items-center gap-1">
              <FileText className="w-3 h-3 text-[#7C5CFC]" />
              {scriptDisplay}
            </span>
            <span className="text-[#64748B]">·</span>
            <span className="text-[#94A3B8] inline-flex items-center gap-1">
              <Database className="w-3 h-3 text-[#35A7FF]" />
              {datasetDisplay}
            </span>
            <span
              className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${confidenceStyle(insight.confidenceLevel)}`}
            >
              {insight.confidenceLevel}
            </span>
          </div>
          <h3 className="text-sm sm:text-base font-semibold text-[#F8FAFC]">{insight.title}</h3>
        </div>

        {onTestExperiment && (
          <Button variant="outline" size="sm" onClick={onTestExperiment} className="shrink-0">
            <FlaskConical className="w-3.5 h-3.5" />
            Test in Experiment Lab
          </Button>
        )}
      </div>

      {/* Strict 4-Section Correlation Layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        {/* Section 1: Measured Facts */}
        <div className="p-3.5 rounded-lg bg-[#0B1020] border border-white/[0.07] space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#35A7FF]">
            <Activity className="w-3.5 h-3.5" />
            1. Measured Facts (Analytics)
          </div>
          <p className="text-[#CBD5E1] leading-relaxed">{insight.measuredEvidence}</p>
        </div>

        {/* Section 2: AI Script Observations */}
        <div className="p-3.5 rounded-lg bg-[#0B1020] border border-white/[0.07] space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#7C5CFC]">
            <FileText className="w-3.5 h-3.5" />
            2. AI Script Observations
          </div>
          <p className="text-[#CBD5E1] leading-relaxed">{insight.scriptEvidence}</p>
        </div>

        {/* Section 3: Combined Hypothesis */}
        <div className="p-3.5 rounded-lg bg-[#0B1020] border border-[#F5B942]/20 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#F5B942]">
            <Sparkles className="w-3.5 h-3.5" />
            3. Combined Hypothesis (Observational — Not Proven Causation)
          </div>
          <p className="text-[#CBD5E1] leading-relaxed">{insight.combinedInterpretation}</p>
        </div>

        {/* Section 4: Recommended Experiment */}
        <div className="p-3.5 rounded-lg bg-[#0B1020] border border-[#21C58E]/25 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#21C58E]">
            <FlaskConical className="w-3.5 h-3.5" />
            4. Recommended Experiment
          </div>
          <p className="text-[#CBD5E1] leading-relaxed">{insight.suggestedExperiment}</p>
        </div>
      </div>

      {/* Alternative Explanations & Data Limitations */}
      {(altList.length > 0 || limList.length > 0) && (
        <div className="rounded-lg bg-[#0B1020]/70 border border-white/[0.06] px-3.5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setShowCaveats((v) => !v)}
            className="w-full flex items-center justify-between text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] transition-colors"
          >
            <span className="inline-flex items-center gap-1.5">
              <HelpCircle className="w-3.5 h-3.5 text-[#F5B942]" />
              Alternative Explanations ({altList.length}) & Data Limitations ({limList.length})
            </span>
            {showCaveats ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {showCaveats && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3 pt-2.5 border-t border-white/[0.06]">
              <div>
                <div className="text-[11px] font-semibold text-[#F5B942] mb-1.5">
                  Alternative Explanations (Non-Script Confounders)
                </div>
                {altList.length > 0 ? (
                  <ul className="space-y-1 text-[11px] text-[#94A3B8] leading-relaxed">
                    {altList.map((alt, idx) => (
                      <li key={idx}>• {alt}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-[#64748B]">None recorded.</p>
                )}
              </div>

              <div>
                <div className="text-[11px] font-semibold text-[#CBD5E1] mb-1.5 inline-flex items-center gap-1">
                  <AlertCircle className="w-3 h-3 text-[#94A3B8]" />
                  Data Limitations
                </div>
                {limList.length > 0 ? (
                  <ul className="space-y-1 text-[11px] text-[#94A3B8] leading-relaxed">
                    {limList.map((lim, idx) => (
                      <li key={idx}>• {lim}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-[#64748B]">
                    Observational correlation only — validate via Experiment Lab.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
