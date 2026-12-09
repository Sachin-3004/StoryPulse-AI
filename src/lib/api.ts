import { jsPDF } from 'jspdf';

// Hold active auth token strictly in JS memory (never localStorage/sessionStorage)
let inMemoryToken: string | null = null;
let inMemoryWorkspaceId: number | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setActiveWorkspaceId(id: number | null) {
  inMemoryWorkspaceId = id;
}

export function getActiveWorkspaceId(): number | null {
  return inMemoryWorkspaceId;
}

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(message: string, status: number, data?: any) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    formData?: FormData;
    tokenOverride?: string | null;
    workspaceIdOverride?: number | null;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  const token = options.tokenOverride !== undefined ? options.tokenOverride : inMemoryToken;
  const wsId =
    options.workspaceIdOverride !== undefined ? options.workspaceIdOverride : inMemoryWorkspaceId;

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (wsId) {
    headers['X-Workspace-Id'] = String(wsId);
  }

  let fetchBody: BodyInit | undefined;
  if (options.formData) {
    fetchBody = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchBody = JSON.stringify(options.body);
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: fetchBody,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message =
      (typeof data === 'object' && data?.error) ||
      (typeof data === 'string' && data) ||
      `Request failed (${res.status})`;
    throw new ApiError(message, res.status, data);
  }

  return data as T;
}

export async function downloadAuthenticatedCsv(url: string, filename: string) {
  const headers: Record<string, string> = {};
  if (inMemoryToken) headers['Authorization'] = `Bearer ${inMemoryToken}`;
  if (inMemoryWorkspaceId) headers['X-Workspace-Id'] = String(inMemoryWorkspaceId);

  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error('Unable to download CSV export.');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}

export function downloadReportCsv(report: { title: string; payload: any }) {
  const p = report.payload || {};
  const lines: string[] = [];
  lines.push(`"StoryPulse AI Report","${String(report.title).replace(/"/g, '""')}"`);
  lines.push(`"Studio","${String(p.studioName || '').replace(/"/g, '""')}"`);
  lines.push(`"Series","${String(p.seriesTitle || '').replace(/"/g, '""')}"`);
  lines.push(`"Period","${String(p.dateRangeLabel || '').replace(/"/g, '""')}"`);
  lines.push(`"Data Source","${String(p.dataSource || '').replace(/"/g, '""')}"`);
  lines.push(`"Generated At","${String(p.generatedAt || new Date().toISOString())}"`);
  lines.push('');

  if (Array.isArray(p.episodes) && p.episodes.length > 0) {
    lines.push('Episode,Title,Views,Completion Rate (%),Continuation Rate (%),Paywall Conversion (%),Largest Drop-Off,Classification');
    for (const ep of p.episodes) {
      lines.push(
        [
          ep.episodeNumber,
          `"${String(ep.episodeTitle || '').replace(/"/g, '""')}"`,
          ep.views ?? '',
          ep.completionRate ?? 'Not available',
          ep.continuationRate ?? 'Not available',
          ep.paywallConversionRate ?? 'Not available',
          `"${String(ep.largestDrop || 'Not available').replace(/"/g, '""')}"`,
          `"${String(ep.classification || 'Not available').replace(/"/g, '""')}"`,
        ].join(',')
      );
    }
  }

  if (Array.isArray(p.keyObservations) && p.keyObservations.length > 0) {
    lines.push('');
    lines.push('"Measured Observations"');
    for (const obs of p.keyObservations) {
      lines.push(`"${String(obs).replace(/"/g, '""')}"`);
    }
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${report.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadReportPdf(report: { title: string; reportType: string; dateRangeLabel: string; payload: any }) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const p = report.payload || {};
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 44;
  let y = 52;

  const ensurePage = (needed = 40) => {
    if (y + needed > doc.internal.pageSize.getHeight() - 48) {
      doc.addPage();
      y = 52;
    }
  };

  // Header band
  doc.setFillColor(11, 16, 32);
  doc.rect(0, 0, pageWidth, 92, 'F');
  doc.setTextColor(124, 92, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('STORYPULSE AI  |  AUDIENCE RETENTION & STORYTELLING INTELLIGENCE', margin, 32);

  doc.setTextColor(248, 250, 252);
  doc.setFontSize(17);
  doc.text(report.title, margin, 56);

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `Studio: ${p.studioName || 'Workspace'}   |   Period: ${report.dateRangeLabel}   |   Source: ${p.dataSource || 'Workspace Data'}`,
    margin,
    76
  );

  y = 118;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Executive KPI Summary', margin, y);
  y += 18;

  const kpis = p.kpis || {
    totalViews: p.totalViews,
    avgCompletionRate: p.avgCompletionRate,
    avgContinuationRate: p.avgContinuationRate,
    paywallConversionRate: p.paywallConversionRate,
    totalRevenue: p.totalRevenue,
  };

  const kpiEntries = [
    ['Total Views', kpis.totalViews != null ? Number(kpis.totalViews).toLocaleString() : 'Not available'],
    ['Avg Completion Rate', kpis.avgCompletionRate != null ? `${kpis.avgCompletionRate}%` : 'Not available'],
    ['Avg Continuation Rate', kpis.avgContinuationRate != null ? `${kpis.avgContinuationRate}%` : 'Not available'],
    ['Paywall Conversion', kpis.paywallConversionRate != null ? `${kpis.paywallConversionRate}%` : 'Not available'],
    ['Estimated Revenue', kpis.totalRevenue != null ? `$${Number(kpis.totalRevenue).toLocaleString()}` : 'Not available'],
  ];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  for (const [label, val] of kpiEntries) {
    doc.setTextColor(71, 85, 105);
    doc.text(`${label}:`, margin, y);
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.text(val, margin + 150, y);
    doc.setFont('helvetica', 'normal');
    y += 16;
  }

  if (Array.isArray(p.episodes) && p.episodes.length > 0) {
    y += 12;
    ensurePage(80);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Episode Performance Breakdown', margin, y);
    y += 18;

    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Ep', margin, y);
    doc.text('Title', margin + 28, y);
    doc.text('Views', margin + 185, y);
    doc.text('Completion', margin + 245, y);
    doc.text('Continuation', margin + 310, y);
    doc.text('Largest Drop', margin + 382, y);
    y += 6;
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y, pageWidth - margin, y);
    y += 13;

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    for (const ep of p.episodes.slice(0, 20)) {
      ensurePage(20);
      doc.text(String(ep.episodeNumber).padStart(2, '0'), margin, y);
      doc.text(String(ep.episodeTitle || '').slice(0, 28), margin + 28, y);
      doc.text(ep.views != null ? Number(ep.views).toLocaleString() : 'N/A', margin + 185, y);
      doc.text(ep.completionRate != null ? `${ep.completionRate}%` : 'N/A', margin + 245, y);
      doc.text(ep.continuationRate != null ? `${ep.continuationRate}%` : 'N/A', margin + 310, y);
      doc.text(String(ep.largestDrop || 'N/A').slice(0, 24), margin + 382, y);
      y += 15;
    }
  }

  if (Array.isArray(p.keyObservations) && p.keyObservations.length > 0) {
    y += 14;
    ensurePage(60);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Measured Audience Observations', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    for (const obs of p.keyObservations.slice(0, 8)) {
      const wrapped = doc.splitTextToSize(`• ${obs}`, pageWidth - margin * 2);
      ensurePage(wrapped.length * 13 + 6);
      doc.text(wrapped, margin, y);
      y += wrapped.length * 13 + 5;
    }
  }

  if (Array.isArray(p.aiRecommendations) && p.aiRecommendations.length > 0) {
    y += 14;
    ensurePage(60);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('AI Editorial Hypotheses & Recommended Experiments', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    for (const rec of p.aiRecommendations.slice(0, 5)) {
      const text = `${rec.title} (${rec.confidence} confidence): ${rec.interpretation} Suggested test: ${rec.suggestedExperiment}`;
      const wrapped = doc.splitTextToSize(`• ${text}`, pageWidth - margin * 2);
      ensurePage(wrapped.length * 13 + 6);
      doc.text(wrapped, margin, y);
      y += wrapped.length * 13 + 6;
    }
  }

  // Footer
  ensurePage(30);
  y += 12;
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Generated by StoryPulse AI on ${new Date(p.generatedAt || Date.now()).toLocaleString()}. AI hypotheses reflect observational correlations, not proven causation.`,
    margin,
    y
  );

  doc.save(`${report.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pdf`);
}
