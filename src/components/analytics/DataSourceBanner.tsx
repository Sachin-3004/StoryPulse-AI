import React, { useState } from 'react';
import { BookOpen, Database, FlaskConical, Info } from 'lucide-react';
import { Button, Modal, Select } from '../ui/primitives.tsx';

export type DataSourceOption = 'uploaded' | 'demo' | 'all';

export interface DataSourceMeta {
  hasDemoData: boolean;
  hasUploadedData: boolean;
  activeSource: DataSourceOption;
  sourceLabel: string;
  datasets?: Array<{
    id: number;
    fileName: string;
    datasetLabel: string;
    seriesId: number | null;
    validRows: number;
    isDemoData: boolean;
    createdAt: string;
  }>;
}

export interface MetricDef {
  key: string;
  label: string;
  formula: string;
  denominator: string;
  missingPolicy: string;
}

export function DataSourceBanner({
  meta,
  selectedSource,
  onSourceChange,
  selectedImportId,
  onImportIdChange,
  metricDefinitions,
}: {
  meta?: DataSourceMeta;
  selectedSource: DataSourceOption | '';
  onSourceChange: (src: DataSourceOption) => void;
  selectedImportId?: string;
  onImportIdChange?: (id: string) => void;
  metricDefinitions?: MetricDef[];
}) {
  const [formulasOpen, setFormulasOpen] = useState(false);

  if (!meta) return null;

  const active = selectedSource || meta.activeSource;
  const isDemo = active === 'demo' || (!meta.hasUploadedData && meta.hasDemoData);
  const uploadedDatasets = (meta.datasets ?? []).filter((d) => !d.isDemoData);

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#10172A] border border-white/[0.08] text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="inline-flex items-center gap-2 font-medium">
            {isDemo ? (
              <>
                <FlaskConical className="w-3.5 h-3.5 text-[#F5B942] shrink-0" />
                <span className="text-[#F5B942]">Data Source: Simulated Demo Data</span>
              </>
            ) : meta.hasUploadedData ? (
              <>
                <Database className="w-3.5 h-3.5 text-[#21C58E] shrink-0" />
                <span className="text-[#21C58E]">Data Source: Uploaded Dataset</span>
              </>
            ) : (
              <>
                <Info className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                <span className="text-[#94A3B8]">Data Source: No Dataset Uploaded</span>
              </>
            )}
          </div>
          <span className="text-[#64748B] hidden md:inline">·</span>
          <span className="text-[#94A3B8]">
            {isDemo
              ? 'Demo figures are simulated for evaluation and never mixed silently with uploaded studio CSVs.'
              : meta.hasUploadedData
                ? 'All KPIs, curves, and drop-offs are calculated strictly from your uploaded CSV records.'
                : 'Upload an analytics CSV to calculate real studio metrics.'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {meta.hasDemoData && meta.hasUploadedData && (
            <div className="flex items-center p-0.5 rounded-lg bg-[#0B1020] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => {
                  onImportIdChange?.('');
                  onSourceChange('uploaded');
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active === 'uploaded'
                    ? 'bg-[#21C58E]/20 text-[#21C58E]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                Uploaded Dataset
              </button>
              <button
                type="button"
                onClick={() => {
                  onImportIdChange?.('');
                  onSourceChange('demo');
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active === 'demo'
                    ? 'bg-[#F5B942]/20 text-[#F5B942]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                Simulated Demo
              </button>
            </div>
          )}

          {onImportIdChange && active === 'uploaded' && uploadedDatasets.length > 1 && (
            <div className="w-44">
              <Select
                className="h-7 text-[11px] px-2"
                value={selectedImportId || ''}
                onChange={(e) => onImportIdChange(e.target.value)}
              >
                <option value="">All Uploaded CSVs</option>
                {uploadedDatasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.datasetLabel} ({d.validRows} rows)
                  </option>
                ))}
              </Select>
            </div>
          )}

          {metricDefinitions && metricDefinitions.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px] text-[#94A3B8] hover:text-[#F8FAFC]"
              onClick={() => setFormulasOpen(true)}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Formulas
            </Button>
          )}
        </div>
      </div>

      <Modal
        open={formulasOpen}
        onClose={() => setFormulasOpen(false)}
        title="Deterministic Analytics Definitions & Denominators"
        description="Every audience metric is calculated strictly from supplied dataset columns without fabricating missing values."
        maxWidth="max-w-2xl"
      >
        <div className="divide-y divide-white/[0.06] text-xs">
          {(metricDefinitions ?? []).map((m) => (
            <div key={m.key} className="py-3 first:pt-0 last:pb-0 space-y-1">
              <div className="font-semibold text-[#F8FAFC]">{m.label}</div>
              <div className="font-mono text-[#35A7FF]">{m.formula}</div>
              <div className="text-[#94A3B8]">
                <span className="text-[#64748B]">Denominator:</span> {m.denominator}
              </div>
              <div className="text-[#64748B]">{m.missingPolicy}</div>
            </div>
          ))}
        </div>
      </Modal>
    </>
  );
}
