import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Compass,
  FlaskConical,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiRequest } from '../../lib/api.ts';
import { Button, Card } from '../ui/primitives.tsx';

function stageBadgeClass(stage: string): string {
  if (stage === 'Pilot Ready') {
    return 'bg-[#21C58E]/15 text-[#21C58E] border-[#21C58E]/30';
  }
  if (stage === 'Workflow Validated') {
    return 'bg-[#35A7FF]/15 text-[#35A7FF] border-[#35A7FF]/30';
  }
  if (stage === 'Active Onboarding') {
    return 'bg-[#7C5CFC]/15 text-[#A78BFA] border-[#7C5CFC]/30';
  }
  return 'bg-[#F5B942]/15 text-[#F5B942] border-[#F5B942]/30';
}

export function PilotChecklistCard({
  defaultExpanded = false,
  showActivityGrid = false,
}: {
  defaultExpanded?: boolean;
  showActivityGrid?: boolean;
}) {
  const { activeWorkspace } = useAuth();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(defaultExpanded);

  const pilotQuery = useQuery({
    queryKey: ['pilot-status', activeWorkspace?.id],
    queryFn: () => apiRequest<{ readiness: any; feedbackSummary: any }>('/api/pilot/status'),
    enabled: !!activeWorkspace,
  });

  const readiness = pilotQuery.data?.readiness;
  if (!readiness) return null;

  const steps: any[] = readiness.steps ?? [];
  const counts = readiness.counts;

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Compass className="w-4 h-4 text-[#7C5CFC]" />
            <h2 className="text-sm sm:text-base font-semibold text-[#F8FAFC]">
              Studio Pilot Onboarding & Readiness
            </h2>
            <span
              className={`px-2 py-0.5 rounded border text-[11px] font-medium ${stageBadgeClass(readiness.pilotStage)}`}
            >
              {readiness.pilotStage}
            </span>
          </div>
          <p className="text-xs text-[#94A3B8] leading-relaxed">{readiness.activityNotice}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right font-mono tabular-nums">
            <div className="text-sm font-bold text-[#F8FAFC]">
              {readiness.completedRealSteps} / {readiness.totalSteps}
            </div>
            <div className="text-[10px] text-[#64748B]">Real studio steps</div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? (
              <>
                Hide Checklist
                <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                View Checklist
                <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-2 rounded-full bg-white/[0.06] overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-[#7C5CFC] to-[#21C58E] transition-all duration-300"
          style={{ width: `${Math.min(100, Math.max(0, readiness.completionPercent))}%` }}
        />
      </div>

      {expanded && (
        <div className="space-y-4 pt-1">
          {/* 6-Step Checklist */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {steps.map((step, idx) => (
              <div
                key={step.id}
                className={`p-3.5 rounded-lg border flex flex-col justify-between gap-2.5 text-xs ${
                  step.completedReal
                    ? 'bg-[#21C58E]/[0.05] border-[#21C58E]/25'
                    : 'bg-[#0B1020] border-white/[0.07]'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-[#F8FAFC]">
                      {step.completedReal ? (
                        <CheckCircle2 className="w-4 h-4 text-[#21C58E] shrink-0" />
                      ) : step.completedViaDemoOnly ? (
                        <FlaskConical className="w-4 h-4 text-[#F5B942] shrink-0" />
                      ) : (
                        <Circle className="w-4 h-4 text-[#64748B] shrink-0" />
                      )}
                      <span>
                        {idx + 1}. {step.title}
                      </span>
                    </div>
                    {step.completedReal ? (
                      <span className="font-mono text-[10px] text-[#21C58E] shrink-0">
                        {step.realCount} saved
                      </span>
                    ) : step.completedViaDemoOnly ? (
                      <span className="font-mono text-[10px] text-[#F5B942] shrink-0">
                        Demo only
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[#94A3B8] leading-relaxed pl-6">{step.description}</p>
                </div>

                <div className="pl-6">
                  <button
                    type="button"
                    onClick={() => navigate(step.actionPath)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#35A7FF] hover:text-[#60BEFF] transition-colors"
                  >
                    {step.actionLabel}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Real Studio Activity Metrics Grid (optional, shown on Settings) */}
          {showActivityGrid && counts && (
            <div className="pt-3 border-t border-white/[0.08]">
              <div className="text-xs font-semibold text-[#CBD5E1] mb-2.5">
                Verified Workspace Activity (Real Studio Data vs. Demo Seed)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {[
                  {
                    label: 'Uploaded CSVs',
                    real: counts.uploadedCsvImports,
                    demo: counts.demoCsvImports,
                  },
                  {
                    label: 'Studio Scripts',
                    real: counts.studioScriptsCount,
                    demo: counts.demoScriptsCount,
                  },
                  {
                    label: 'Story AI Analyses',
                    real: counts.studioAnalysesCount,
                    demo: counts.demoAnalysesCount,
                  },
                  {
                    label: 'Correlations',
                    real: counts.studioCorrelationsCount,
                    demo: counts.demoCorrelationsCount,
                  },
                  {
                    label: 'Experiments',
                    real: counts.studioExperimentsCount,
                    demo: counts.demoExperimentsCount,
                  },
                  {
                    label: 'Logged Results',
                    real: counts.studioExperimentResultsCount,
                    demo: counts.demoExperimentResultsCount,
                  },
                  { label: 'Generated Reports', real: counts.reportsCount, demo: 0 },
                  { label: 'Active Members', real: counts.activeMembersCount, demo: 0 },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="p-3 rounded-lg bg-[#0B1020] border border-white/[0.06]"
                  >
                    <div className="text-[11px] text-[#94A3B8]">{m.label}</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-[#F8FAFC] mt-0.5">
                      {m.real}
                    </div>
                    {m.demo > 0 && (
                      <div className="text-[10px] text-[#F5B942] font-mono">
                        +{m.demo} demo seed
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
