import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { Button, Modal, Select, Textarea } from '../ui/primitives.tsx';
import { toast } from 'sonner';

const CANONICAL_FIELDS = [
  { key: 'episode_number', label: 'Episode Number *' },
  { key: 'episode_title', label: 'Episode Title' },
  { key: 'date', label: 'Date (YYYY-MM-DD) *' },
  { key: 'views', label: 'Views *' },
  { key: 'unique_viewers', label: 'Unique Viewers' },
  { key: 'average_watch_duration_seconds', label: 'Avg Watch Duration (s)' },
  { key: 'episode_duration_seconds', label: 'Episode Duration (s)' },
  { key: 'completion_rate', label: 'Completion Rate (%)' },
  { key: 'retention_10_seconds', label: 'Retention at 10s (%)' },
  { key: 'retention_25_percent', label: 'Retention at 25% (%)' },
  { key: 'retention_50_percent', label: 'Retention at 50% (%)' },
  { key: 'retention_75_percent', label: 'Retention at 75% (%)' },
  { key: 'retention_100_percent', label: 'Retention at 100% (%)' },
  { key: 'next_episode_continuation_rate', label: 'Next-Ep Continuation (%)' },
  { key: 'paywall_views', label: 'Paywall Views' },
  { key: 'paid_conversions', label: 'Paid Conversions' },
  { key: 'revenue', label: 'Revenue' },
];

export function CsvImportModal({
  open,
  onClose,
  seriesList,
  defaultSeriesId,
}: {
  open: boolean;
  onClose: () => void;
  seriesList: Array<{ id: number; title: string }>;
  defaultSeriesId?: number;
}) {
  const queryClient = useQueryClient();
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(
    defaultSeriesId ? String(defaultSeriesId) : seriesList[0]?.id ? String(seriesList[0].id) : ''
  );
  const [fileName, setFileName] = useState<string>('analytics_upload.csv');
  const [csvText, setCsvText] = useState<string>('');
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [validation, setValidation] = useState<any | null>(null);
  const [allowPartial, setAllowPartial] = useState(false);

  const validateMutation = useMutation({
    mutationFn: (payload: { text: string; map?: Record<string, string | null> }) =>
      apiRequest<any>('/api/analytics/validate-csv', {
        method: 'POST',
        body: {
          csvText: payload.text,
          fileName,
          mapping: payload.map,
        },
      }),
    onSuccess: (res) => {
      setValidation(res);
      setMapping(res.suggestedMapping || {});
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to validate CSV'),
  });

  const importMutation = useMutation({
    mutationFn: () =>
      apiRequest<any>('/api/analytics/import', {
        method: 'POST',
        body: {
          seriesId: Number(selectedSeriesId || defaultSeriesId || seriesList[0]?.id),
          csvText,
          fileName,
          mapping,
          allowPartial,
        },
      }),
    onSuccess: (res) => {
      toast.success(`Imported ${res.importedRows} analytics rows successfully`);
      queryClient.invalidateQueries();
      setCsvText('');
      setValidation(null);
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || 'Import failed'),
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      toast.error('Please select a valid .csv file');
      return;
    }
    setFileName(file.name);
    const text = await file.text();
    setCsvText(text);
    setAllowPartial(false);
    validateMutation.mutate({ text });
  };

  const handleMappingChange = (fieldKey: string, headerName: string) => {
    const next = { ...mapping, [fieldKey]: headerName || null };
    setMapping(next);
    if (csvText.trim()) {
      validateMutation.mutate({ text: csvText, map: next });
    }
  };

  const targetSeriesValue = selectedSeriesId || (defaultSeriesId ? String(defaultSeriesId) : String(seriesList[0]?.id || ''));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import Audience Analytics CSV"
      description="Upload episode performance exports, map custom column headers, inspect row-level validation, and confirm import."
      maxWidth="max-w-4xl"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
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
          <div className="flex items-center justify-end gap-2">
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
          <label className="flex flex-col items-center justify-center p-6 rounded-xl border border-dashed border-white/[0.15] bg-[#0B1020] hover:border-[#7C5CFC]/60 transition-colors cursor-pointer text-center">
            <FileSpreadsheet className="w-7 h-7 text-[#7C5CFC] mb-2" />
            <span className="text-sm font-medium text-[#F8FAFC]">
              {csvText ? fileName : 'Choose CSV File (max 5 MB)'}
            </span>
            <span className="text-xs text-[#64748B] mt-1">
              Supports custom headers with interactive column mapping
            </span>
            <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
          </label>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Or paste raw CSV rows
            </label>
            <Textarea
              rows={4}
              placeholder="episode_number,episode_title,date,views,completion_rate..."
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
            {/* Summary Line */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <span className="text-[#F8FAFC]">Total rows: {validation.totalRows}</span>
                <span className="text-[#21C58E]">Valid: {validation.validRows.length}</span>
                <span className={validation.errors.length > 0 ? 'text-[#F06464]' : 'text-[#94A3B8]'}>
                  Errors: {validation.errors.length}
                </span>
                {validation.duplicateRows?.length > 0 && (
                  <span className="text-[#F5B942]">
                    Duplicates: {validation.duplicateRows.length}
                  </span>
                )}
              </div>
              <span className="text-[#94A3B8]">
                Missing optional fields are preserved as “Not available” (never fabricated)
              </span>
            </div>

            {/* Interactive Column Mapping */}
            <div>
              <h3 className="text-xs font-semibold text-[#F8FAFC] mb-2">Column Header Mapping</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 max-h-44 overflow-y-auto pr-1">
                {CANONICAL_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] text-[#94A3B8] mb-1 truncate">
                      {field.label}
                    </label>
                    <Select
                      className="h-8 text-xs px-2"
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
                ))}
              </div>
            </div>

            {/* Row-Level Validation Errors (Never Silently Discarded) */}
            {validation.errors.length > 0 && (
              <div className="p-3.5 rounded-lg bg-[#F06464]/10 border border-[#F06464]/30 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F06464]">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  Row-Level Validation Issues ({validation.errors.length})
                </div>
                <div className="max-h-32 overflow-y-auto space-y-1 text-xs text-[#FCA5A5] font-mono">
                  {validation.errors.slice(0, 20).map((err: any, i: number) => (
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
                    Acknowledge invalid rows above and import only the {validation.validRows.length}{' '}
                    valid rows
                  </label>
                )}
              </div>
            )}

            {/* Preview Table */}
            {validation.previewRows?.length > 0 && (
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-[#21C58E] mb-2">
                  <CheckCircle2 className="w-4 h-4" />
                  Import Preview ({validation.previewRows.length} shown)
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
                        <th className="px-3 py-2 text-right">10s</th>
                        <th className="px-3 py-2 text-right">50%</th>
                        <th className="px-3 py-2 text-right">Cont.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                      {validation.previewRows.slice(0, 8).map((row: any) => (
                        <tr key={row.rowNumber}>
                          <td className="px-3 py-2">{String(row.episodeNumber).padStart(2, '0')}</td>
                          <td className="px-3 py-2 font-sans">{row.episodeTitle}</td>
                          <td className="px-3 py-2">{row.date}</td>
                          <td className="px-3 py-2 text-right">{row.views.toLocaleString()}</td>
                          <td className="px-3 py-2 text-right">
                            {row.completionRate !== null ? `${row.completionRate}%` : 'N/A'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {row.retention10s !== null ? `${row.retention10s}%` : 'N/A'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {row.retention50 !== null ? `${row.retention50}%` : 'N/A'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {row.nextEpisodeContinuationRate !== null
                              ? `${row.nextEpisodeContinuationRate}%`
                              : 'N/A'}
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
            disabled={
              !validation ||
              !targetSeriesValue ||
              validation.validRows.length === 0 ||
              (validation.errors.length > 0 && !allowPartial) ||
              importMutation.isPending
            }
            onClick={() => importMutation.mutate()}
          >
            <Upload className="w-4 h-4" />
            {importMutation.isPending
              ? 'Importing & Calculating...'
              : `Confirm Import (${validation?.validRows?.length ?? 0} rows)`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
