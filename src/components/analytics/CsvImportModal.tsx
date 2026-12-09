import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { Button, Input, Modal, Select, Textarea } from '../ui/primitives.tsx';
import { toast } from 'sonner';

const MAPPING_GROUPS: Array<{
  title: string;
  fields: Array<{ key: string; label: string; required?: boolean }>;
}> = [
  {
    title: 'Identifiers & Time',
    fields: [
      { key: 'episode_number', label: 'Episode Number *', required: true },
      { key: 'episode_id', label: 'Episode ID (alt)' },
      { key: 'episode_name', label: 'Episode Name' },
      { key: 'date', label: 'Date (YYYY-MM-DD) *', required: true },
      { key: 'timestamp', label: 'Timestamp (ISO alt)' },
      { key: 'series_id', label: 'Series ID' },
      { key: 'series_name', label: 'Series Name' },
      { key: 'viewer_id', label: 'Viewer ID (optional)' },
    ],
  },
  {
    title: 'Audience & Watch Metrics',
    fields: [
      { key: 'total_views', label: 'Total Views *', required: true },
      { key: 'unique_viewers', label: 'Unique Viewers' },
      { key: 'completed_views', label: 'Completed Views' },
      { key: 'completion_rate', label: 'Completion Rate (%)' },
      { key: 'video_duration_seconds', label: 'Video Duration (s)' },
      { key: 'watch_duration_seconds', label: 'Watch Duration (s)' },
      { key: 'rewatches', label: 'Rewatches' },
      { key: 'rewatch_rate', label: 'Rewatch Rate (%)' },
    ],
  },
  {
    title: 'Retention Checkpoints (%)',
    fields: [
      { key: 'retention_0_seconds', label: 'Retention 0s' },
      { key: 'retention_10_seconds', label: 'Retention 10s' },
      { key: 'retention_25_percent', label: 'Retention 25%' },
      { key: 'retention_50_percent', label: 'Retention 50%' },
      { key: 'retention_75_percent', label: 'Retention 75%' },
      { key: 'retention_100_percent', label: 'Retention 100%' },
    ],
  },
  {
    title: 'Continuation & Monetization',
    fields: [
      { key: 'next_episode_views', label: 'Next-Ep Views' },
      { key: 'next_episode_continuation_rate', label: 'Next-Ep Continuation (%)' },
      { key: 'paywall_views', label: 'Paywall Views' },
      { key: 'paid_conversions', label: 'Paid Conversions' },
      { key: 'revenue', label: 'Revenue' },
    ],
  },
];

const MAX_CSV_BYTES = 5 * 1024 * 1024;

export function CsvImportModal({
  open,
  onClose,
  seriesList,
  defaultSeriesId,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  seriesList: Array<{ id: number; title: string }>;
  defaultSeriesId?: number;
  onImported?: () => void;
}) {
  const queryClient = useQueryClient();
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(
    defaultSeriesId ? String(defaultSeriesId) : seriesList[0]?.id ? String(seriesList[0].id) : ''
  );
  const [fileName, setFileName] = useState<string>('analytics_upload.csv');
  const [datasetLabel, setDatasetLabel] = useState<string>('');
  const [csvText, setCsvText] = useState<string>('');
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [validation, setValidation] = useState<any | null>(null);
  const [allowPartial, setAllowPartial] = useState(false);
  const [confirmMapping, setConfirmMapping] = useState(false);
  const [allowDuplicateImport, setAllowDuplicateImport] = useState(false);
  const [activeGroup, setActiveGroup] = useState<number>(0);

  const targetSeriesValue =
    selectedSeriesId ||
    (defaultSeriesId ? String(defaultSeriesId) : String(seriesList[0]?.id || ''));

  const validateMutation = useMutation({
    mutationFn: (payload: { text: string; map?: Record<string, string | null>; fName?: string }) =>
      apiRequest<any>('/api/analytics/validate-csv', {
        method: 'POST',
        body: {
          csvText: payload.text,
          fileName: payload.fName ?? fileName,
          seriesId: targetSeriesValue ? Number(targetSeriesValue) : undefined,
          mapping: payload.map,
        },
      }),
    onSuccess: (res) => {
      setValidation(res);
      setMapping(res.suggestedMapping || {});
      setConfirmMapping((res.ambiguousMappings?.length ?? 0) === 0);
      setAllowDuplicateImport(false);
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to validate CSV'),
  });

  const importMutation = useMutation({
    mutationFn: () =>
      apiRequest<any>('/api/analytics/import', {
        method: 'POST',
        body: {
          seriesId: Number(targetSeriesValue),
          csvText,
          fileName,
          datasetLabel: datasetLabel.trim() || fileName.replace(/\.csv$/i, ''),
          mapping,
          allowPartial,
          confirmMapping,
          allowDuplicateImport,
        },
      }),
    onSuccess: (res) => {
      toast.success(
        `Imported ${res.importedRows} valid rows into Uploaded Dataset${
          res.warningRows > 0 ? ` (${res.warningRows} with warnings)` : ''
        }`
      );
      queryClient.invalidateQueries();
      onImported?.();
      setCsvText('');
      setDatasetLabel('');
      setValidation(null);
      setAllowPartial(false);
      setConfirmMapping(false);
      setAllowDuplicateImport(false);
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || 'Import failed'),
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      toast.error('Invalid format: please select a .csv file');
      return;
    }
    if (file.size > MAX_CSV_BYTES) {
      toast.error('File exceeds the 5 MB upload size limit');
      return;
    }
    setFileName(file.name);
    if (!datasetLabel) {
      setDatasetLabel(file.name.replace(/\.csv$/i, ''));
    }
    const text = await file.text();
    setCsvText(text);
    setAllowPartial(false);
    setConfirmMapping(false);
    setAllowDuplicateImport(false);
    validateMutation.mutate({ text, fName: file.name });
  };

  const handleMappingChange = (fieldKey: string, headerName: string) => {
    const next = { ...mapping, [fieldKey]: headerName || null };
    setMapping(next);
    if (csvText.trim()) {
      validateMutation.mutate({ text: csvText, map: next });
    }
  };

  const handleDownloadErrorReport = () => {
    if (!validation?.errorReportCsv) return;
    const blob = new Blob([validation.errorReportCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName.replace(/\.csv$/i, '')}_validation_report.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Validation error & warning report downloaded');
  };

  const hasAmbiguous = (validation?.ambiguousMappings?.length ?? 0) > 0;
  const hasErrors = (validation?.errors?.length ?? 0) > 0;
  const hasWarnings = (validation?.warnings?.length ?? 0) > 0;
  const hasDuplicateSubmission = Boolean(validation?.duplicateImportDetected);
  const missingOptionalCount = (validation?.missingValueSummary ?? []).filter(
    (m: any) => m.missingCount === validation?.totalRows
  ).length;

  const isImportDisabled =
    !validation ||
    !targetSeriesValue ||
    validation.validRows.length === 0 ||
    validation.missingMandatoryColumns.length > 0 ||
    (hasAmbiguous && !confirmMapping) ||
    (hasErrors && !allowPartial) ||
    (hasDuplicateSubmission && !allowDuplicateImport) ||
    importMutation.isPending ||
    validateMutation.isPending;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import Audience Analytics CSV"
      description="Upload real studio exports, confirm column mappings, review rejected rows vs. warnings, and calculate deterministic episode metrics."
      maxWidth="max-w-5xl"
    >
      <div className="space-y-5">
        {/* Progress Bar */}
        {(validateMutation.isPending || importMutation.isPending) && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#35A7FF]">
              <span>
                {importMutation.isPending
                  ? 'Persisting validated rows and calculating deterministic metrics...'
                  : 'Parsing CSV headers and running row-level validation...'}
              </span>
              <span className="font-mono">Working</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div className="h-full w-2/3 bg-gradient-to-r from-[#7C5CFC] to-[#35A7FF] animate-pulse" />
            </div>
          </div>
        )}

        {/* Target Series & Dataset Label */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">Target Series</label>
            <Select
              value={targetSeriesValue}
              onChange={(e) => setSelectedSeriesId(e.target.value)}
            >
              {seriesList.length === 0 && <option value="">Create a series first</option>}
              {seriesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Dataset Label (optional)
            </label>
            <Input
              placeholder="e.g., Week 1 OTT Export"
              value={datasetLabel}
              onChange={(e) => setDatasetLabel(e.target.value)}
            />
          </div>
          <div className="flex items-center sm:justify-end">
            <a
              href="/api/analytics/sample-csv"
              download="storypulse_sample_analytics.csv"
              className="inline-flex items-center gap-1.5 text-xs text-[#35A7FF] hover:underline"
            >
              <Download className="w-3.5 h-3.5" />
              Download Sample CSV Template
            </a>
          </div>
        </div>

        {/* File Picker or Direct Paste */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="flex flex-col items-center justify-center p-5 rounded-xl border border-dashed border-white/[0.15] bg-[#0B1020] hover:border-[#7C5CFC]/60 transition-colors cursor-pointer text-center">
            <FileSpreadsheet className="w-7 h-7 text-[#7C5CFC] mb-2" />
            <span className="text-sm font-medium text-[#F8FAFC]">
              {csvText ? fileName : 'Choose CSV File (max 5 MB)'}
            </span>
            <span className="text-xs text-[#64748B] mt-1">
              Supports partial datasets, custom platform headers & viewer-level rows
            </span>
            <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
          </label>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Or paste raw CSV rows
            </label>
            <Textarea
              rows={4}
              placeholder="episode_number,episode_name,date,total_views,completed_views,retention_10_seconds,retention_50_percent,retention_100_percent..."
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="font-mono text-xs"
            />
            <div className="mt-2 flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!csvText.trim() || validateMutation.isPending}
                onClick={() => validateMutation.mutate({ text: csvText })}
              >
                {validateMutation.isPending ? 'Validating...' : 'Validate & Preview'}
              </Button>
            </div>
          </div>
        </div>

        {/* Column Mapping & Validation Report */}
        {validation && (
          <div className="space-y-4 pt-4 border-t border-white/[0.08]">
            {/* Row Status Summary Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs bg-[#0B1020] px-4 py-3 rounded-lg border border-white/[0.06]">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono tabular-nums">
                <span className="text-[#F8FAFC]">Total rows: {validation.totalRows}</span>
                <span className="text-[#21C58E]">Accepted: {validation.validRows.length}</span>
                <span
                  className={
                    validation.rejectedRowNumbers?.length > 0 ? 'text-[#F06464]' : 'text-[#94A3B8]'
                  }
                >
                  Rejected: {validation.rejectedRowNumbers?.length ?? 0}
                </span>
                <span
                  className={
                    validation.warningRowNumbers?.length > 0 ? 'text-[#F5B942]' : 'text-[#94A3B8]'
                  }
                >
                  Warnings: {validation.warningRowNumbers?.length ?? 0}
                </span>
                {validation.duplicateRows?.length > 0 && (
                  <span className="text-[#F06464]">
                    Duplicates: {validation.duplicateRows.length}
                  </span>
                )}
              </div>

              {(hasErrors || hasWarnings) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-[11px]"
                  onClick={handleDownloadErrorReport}
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Error Report (CSV)
                </Button>
              )}
            </div>

            {/* Duplicate Submission Guard */}
            {hasDuplicateSubmission && (
              <div className="p-3.5 rounded-lg bg-[#F5B942]/10 border border-[#F5B942]/30 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[#F5B942]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Duplicate Dataset Submission Detected
                </div>
                <p className="text-[#FDE68A]">
                  An identical CSV file was previously imported as{' '}
                  <span className="font-mono">{validation.previousImport?.fileName}</span>.
                </p>
                <label className="flex items-center gap-2 text-[#F8FAFC]">
                  <input
                    type="checkbox"
                    checked={allowDuplicateImport}
                    onChange={(e) => setAllowDuplicateImport(e.target.checked)}
                  />
                  Confirm intentional re-import (updates matching episode dates)
                </label>
              </div>
            )}

            {/* Ambiguous Column Warning (Requires Explicit User Confirmation) */}
            {hasAmbiguous && (
              <div className="p-3.5 rounded-lg bg-[#F5B942]/10 border border-[#F5B942]/30 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[#F5B942]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Ambiguous Column Headers Require Confirmation ({validation.ambiguousMappings.length})
                </div>
                <ul className="space-y-1 text-[#FDE68A]">
                  {validation.ambiguousMappings.map((amb: any, idx: number) => (
                    <li key={idx}>• {amb.reason}</li>
                  ))}
                </ul>
                <label className="flex items-center gap-2 text-[#F8FAFC] pt-1">
                  <input
                    type="checkbox"
                    checked={confirmMapping}
                    onChange={(e) => setConfirmMapping(e.target.checked)}
                  />
                  I have reviewed the column mappings below and confirm they are accurate
                </label>
              </div>
            )}

            {/* Grouped Interactive Column Mapping */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#F8FAFC]">
                  Interactive Column Mapping ({validation.headers?.length ?? 0} columns detected)
                </h3>
                <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[#0B1020] border border-white/[0.08]">
                  {MAPPING_GROUPS.map((g, idx) => (
                    <button
                      key={g.title}
                      type="button"
                      onClick={() => setActiveGroup(idx)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                        activeGroup === idx
                          ? 'bg-[#7C5CFC] text-white'
                          : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {g.title}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                {MAPPING_GROUPS[activeGroup].fields.map((field) => {
                  const isMissingRequired = validation.missingMandatoryColumns?.includes(field.key);
                  const isAmbiguousField = validation.ambiguousMappings?.some(
                    (a: any) => a.field === field.key
                  );
                  return (
                    <div key={field.key}>
                      <label
                        className={`block text-[11px] mb-1 truncate ${
                          isMissingRequired
                            ? 'text-[#F06464] font-semibold'
                            : isAmbiguousField
                              ? 'text-[#F5B942] font-semibold'
                              : 'text-[#94A3B8]'
                        }`}
                      >
                        {field.label}
                      </label>
                      <Select
                        className={`h-8 text-xs px-2 ${
                          isMissingRequired
                            ? 'border-[#F06464]/60'
                            : isAmbiguousField
                              ? 'border-[#F5B942]/60'
                              : ''
                        }`}
                        value={mapping[field.key] || ''}
                        onChange={(e) => handleMappingChange(field.key, e.target.value)}
                      >
                        <option value="">— Unmapped —</option>
                        {(validation.headers || []).map((h: string) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </Select>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Missing-Value Detection Notice */}
            {missingOptionalCount > 0 && (
              <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#10172A] border border-white/[0.06] text-xs text-[#94A3B8]">
                <Info className="w-4 h-4 text-[#35A7FF] shrink-0 mt-0.5" />
                <div>
                  <span className="text-[#F8FAFC] font-medium">
                    Partial dataset detected ({missingOptionalCount} optional fields absent):
                  </span>{' '}
                  Missing metrics such as revenue, paywall views, or rewatches will display{' '}
                  <span className="font-mono text-[#F8FAFC]">“Not available”</span> and will never
                  be fabricated.
                </div>
              </div>
            )}

            {/* Rejected Rows (Hard Validation Errors) */}
            {hasErrors && (
              <div className="p-3.5 rounded-lg bg-[#F06464]/10 border border-[#F06464]/30 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#F06464]">
                  <span className="inline-flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    Rejected Rows — Hard Validation Errors ({validation.errors.length})
                  </span>
                </div>
                <div className="max-h-32 overflow-y-auto space-y-1 text-xs text-[#FCA5A5] font-mono">
                  {validation.errors.slice(0, 25).map((err: any, i: number) => (
                    <div key={i}>
                      Row {err.rowNumber || 'Header'} · {err.field}: {err.message}{' '}
                      {err.value ? `(got "${err.value}")` : ''}
                    </div>
                  ))}
                </div>
                {validation.validRows.length > 0 && validation.missingMandatoryColumns.length === 0 && (
                  <label className="flex items-center gap-2 text-xs text-[#F8FAFC] pt-1">
                    <input
                      type="checkbox"
                      checked={allowPartial}
                      onChange={(e) => setAllowPartial(e.target.checked)}
                    />
                    Skip the {validation.rejectedRowNumbers?.length ?? 0} rejected row(s) above and
                    import only the {validation.validRows.length} accepted row(s)
                  </label>
                )}
              </div>
            )}

            {/* Questionable Records (Warnings — Preserved Without Silent Modification) */}
            {hasWarnings && (
              <div className="p-3.5 rounded-lg bg-[#F5B942]/10 border border-[#F5B942]/25 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F5B942]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Data Quality Warnings ({validation.warnings.length}) — Values Preserved As Supplied
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1 text-xs text-[#FDE68A] font-mono">
                  {validation.warnings.slice(0, 15).map((warn: any, i: number) => (
                    <div key={i}>
                      Row {warn.rowNumber} · {warn.field}: {warn.message}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Preview Table */}
            {validation.previewRows?.length > 0 && (
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-[#21C58E] mb-2">
                  <CheckCircle2 className="w-4 h-4" />
                  Accepted Rows Preview ({validation.previewRows.length} shown of{' '}
                  {validation.validRows.length})
                </div>
                <div className="overflow-x-auto border border-white/[0.08] rounded-lg">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#0B1020] text-[#94A3B8]">
                      <tr>
                        <th className="px-3 py-2">Ep</th>
                        <th className="px-3 py-2">Title</th>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2 text-right">Views</th>
                        <th className="px-3 py-2 text-right">Completion</th>
                        <th className="px-3 py-2 text-right">Avg Ret.</th>
                        <th className="px-3 py-2 text-right">Cont.</th>
                        <th className="px-3 py-2 text-right">Rewatch</th>
                        <th className="px-3 py-2 text-right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                      {validation.previewRows.slice(0, 8).map((row: any) => (
                        <tr
                          key={row.rowNumber}
                          className={row.hasWarnings ? 'bg-[#F5B942]/[0.05]' : ''}
                        >
                          <td className="px-3 py-2">
                            {String(row.episodeNumber).padStart(2, '0')}
                            {row.hasWarnings && (
                              <span className="text-[#F5B942] ml-1" title="Row has quality warning">
                                !
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-sans">{row.episodeTitle}</td>
                          <td className="px-3 py-2">{row.date}</td>
                          <td className="px-3 py-2 text-right">{row.views.toLocaleString()}</td>
                          <td className="px-3 py-2 text-right">
                            {row.completionRate !== null ? `${row.completionRate}%` : 'Not available'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {row.averageRetentionPercent !== null
                              ? `${row.averageRetentionPercent}%`
                              : 'Not available'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {row.nextEpisodeContinuationRate !== null
                              ? `${row.nextEpisodeContinuationRate}%`
                              : 'Not available'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {row.rewatchRate !== null ? `${row.rewatchRate}%` : 'Not available'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {row.revenue !== null ? `$${row.revenue.toLocaleString()}` : 'Not available'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-white/[0.08]">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={isImportDisabled}
            onClick={() => importMutation.mutate()}
          >
            <Upload className="w-4 h-4" />
            {importMutation.isPending
              ? 'Importing & Calculating...'
              : `Confirm Import (${validation?.validRows?.length ?? 0} accepted rows)`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
