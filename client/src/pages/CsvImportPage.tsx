import * as React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload, FileSpreadsheet, CheckCircle2, Download, Sparkles } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/toast';

interface PreviewRow {
  rowNumber: number;
  status: 'VALID' | 'DUPLICATE' | 'INVALID' | 'BLANK';
  wasCleaned: boolean;
  original: Record<string, string>;
  normalized: {
    fullName: string;
    email: string;
    phone: string | null;
    jobTitle: string;
    skills: string[];
    yearsOfExperience: number;
    noticePeriodDays: number | null;
    stage: string;
  } | null;
  reasons: string[];
}

interface PreviewResult {
  previewId: string;
  summary: {
    totalRows: number;
    validRows: number;
    cleanedRows: number;
    duplicateRows: number;
    invalidRows: number;
    blankRowsSkipped: number;
  };
  rows: PreviewRow[];
}

interface ConfirmReport {
  importedCount: number;
  duplicateCount: number;
  invalidCount: number;
  blankRowsSkipped: number;
  rejectedRows: PreviewRow[];
}

export function CsvImportPage() {
  const { canWrite } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<PreviewResult | null>(null);
  const [report, setReport] = React.useState<ConfirmReport | null>(null);
  const [statusFilter, setStatusFilter] = React.useState<string>('ALL');

  const previewMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      return apiRequest<PreviewResult>('/api/import/csv/preview', {
        method: 'POST',
        body: formData,
      });
    },
    onSuccess: (data) => {
      setPreview(data);
      setReport(null);
      toast({
        variant: 'success',
        title: 'CSV parsed and analyzed',
        description: `${data.summary.validRows} valid row(s) ready for confirmation.`,
      });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'CSV preview failed',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
    },
  });

  const loadSampleMutation = useMutation({
    mutationFn: async () => {
      const sample = await apiRequest<{ filename: string; content: string }>(
        '/api/import/csv/sample',
      );
      const file = new File([sample.content], sample.filename, { type: 'text/csv' });
      setSelectedFile(file);
      return previewMutation.mutateAsync(file);
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Could not load sample CSV',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
    },
  });

  const confirmMutation = useMutation({
    mutationFn: (previewId: string) =>
      apiRequest<ConfirmReport>('/api/import/csv/confirm', {
        method: 'POST',
        body: JSON.stringify({ previewId }),
      }),
    onSuccess: (data) => {
      setReport(data);
      setPreview(null);
      toast({
        variant: 'success',
        title: `Imported ${data.importedCount} candidate(s)`,
      });
      void queryClient.invalidateQueries({ queryKey: ['candidates'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Import confirmation failed',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
    },
  });

  const downloadRejected = async (rows: PreviewRow[]) => {
    const baseUrl = (import.meta.env.VITE_API_URL as string | undefined) || '';
    const res = await fetch(`${baseUrl}/api/import/csv/export-rejected`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ rows }),
    });
    if (!res.ok) {
      toast({ variant: 'error', title: 'Failed to export rejected rows' });
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rejected-candidates.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!canWrite) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">
          Your account has VIEWER (read-only) permissions. CSV import is restricted to Admins and
          Recruiters.
        </CardContent>
      </Card>
    );
  }

  const filteredRows = (preview?.rows ?? []).filter((row) => {
    if (statusFilter === 'ALL') return true;
    if (statusFilter === 'CLEANED') return row.status === 'VALID' && row.wasCleaned;
    return row.status === statusFilter;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Messy CSV Import & Cleaning</h1>
        <p className="text-sm text-muted-foreground">
          Upload candidate spreadsheets to normalize, validate, detect duplicates, and preview
          changes before saving anything to MongoDB.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>1. Upload or Load Sample Spreadsheet</CardTitle>
          <CardDescription>
            Documented rules: 1 month = 30 days, 1 week = 7 days. Unknown optional fields are stored
            as null. Duplicate policy: normalized email + job ID (existing records are never
            overwritten).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <label className="flex flex-1 cursor-pointer items-center gap-3 rounded-lg border border-dashed bg-muted/30 px-4 py-4 hover:bg-muted/50">
            <Upload className="h-5 w-5 text-muted-foreground" />
            <div className="text-sm">
              <p className="font-medium">
                {selectedFile ? selectedFile.name : 'Choose a .csv file (max 2MB)'}
              </p>
              <p className="text-xs text-muted-foreground">
                Supports messy headers, quoted commas, and varied notice formats
              </p>
            </div>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setSelectedFile(f);
                  previewMutation.mutate(f);
                }
              }}
            />
          </label>

          <Button
            type="button"
            variant="outline"
            disabled={loadSampleMutation.isPending || previewMutation.isPending}
            onClick={() => loadSampleMutation.mutate()}
          >
            <Sparkles className="h-4 w-4" />
            {loadSampleMutation.isPending ? 'Loading...' : 'Load Sample Messy CSV'}
          </Button>
        </CardContent>
      </Card>

      {report && (
        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardHeader>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <CardTitle>Import Complete</CardTitle>
            </div>
            <CardDescription>
              Database updated safely with validated, deduplicated candidate records.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-md border bg-card p-3">
                <p className="text-xs text-muted-foreground">Imported</p>
                <p className="text-xl font-semibold text-emerald-700">{report.importedCount}</p>
              </div>
              <div className="rounded-md border bg-card p-3">
                <p className="text-xs text-muted-foreground">Duplicates Skipped</p>
                <p className="text-xl font-semibold text-amber-700">{report.duplicateCount}</p>
              </div>
              <div className="rounded-md border bg-card p-3">
                <p className="text-xs text-muted-foreground">Invalid Rejected</p>
                <p className="text-xl font-semibold text-destructive">{report.invalidCount}</p>
              </div>
              <div className="rounded-md border bg-card p-3">
                <p className="text-xs text-muted-foreground">Blank Rows Skipped</p>
                <p className="text-xl font-semibold">{report.blankRowsSkipped}</p>
              </div>
            </div>

            {report.rejectedRows.length > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void downloadRejected(report.rejectedRows)}
              >
                <Download className="h-4 w-4" />
                Download Rejected Rows CSV ({report.rejectedRows.length})
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {preview && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-5">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Total Rows</p>
                <p className="mt-1 text-xl font-semibold">{preview.summary.totalRows}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Valid</p>
                <p className="mt-1 text-xl font-semibold text-emerald-700">
                  {preview.summary.validRows}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Auto-Cleaned</p>
                <p className="mt-1 text-xl font-semibold text-blue-700">
                  {preview.summary.cleanedRows}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Duplicates</p>
                <p className="mt-1 text-xl font-semibold text-amber-700">
                  {preview.summary.duplicateRows}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Invalid</p>
                <p className="mt-1 text-xl font-semibold text-destructive">
                  {preview.summary.invalidRows}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'VALID', 'CLEANED', 'DUPLICATE', 'INVALID', 'BLANK'].map((tab) => (
                <Button
                  key={tab}
                  type="button"
                  size="sm"
                  variant={statusFilter === tab ? 'default' : 'outline'}
                  onClick={() => setStatusFilter(tab)}
                >
                  {tab}
                </Button>
              ))}
            </div>

            <Button
              type="button"
              disabled={preview.summary.validRows === 0 || confirmMutation.isPending}
              onClick={() => confirmMutation.mutate(preview.previewId)}
            >
              <FileSpreadsheet className="h-4 w-4" />
              {confirmMutation.isPending
                ? 'Importing...'
                : `Confirm & Import ${preview.summary.validRows} Valid Row(s)`}
            </Button>
          </div>

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/40 uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Row</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Original Values</th>
                    <th className="px-3 py-2.5 font-medium">Normalized Values</th>
                    <th className="px-3 py-2.5 font-medium">Explanation / Reasons</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredRows.map((row) => (
                    <tr key={row.rowNumber} className="align-top">
                      <td className="px-3 py-2.5 font-mono">{row.rowNumber}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col gap-1">
                          <Badge
                            variant={
                              row.status === 'VALID'
                                ? 'success'
                                : row.status === 'DUPLICATE'
                                  ? 'warning'
                                  : row.status === 'INVALID'
                                    ? 'danger'
                                    : 'secondary'
                            }
                          >
                            {row.status}
                          </Badge>
                          {row.wasCleaned && <Badge variant="info">CLEANED</Badge>}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 space-y-0.5 text-muted-foreground">
                        <p>
                          <span className="font-medium text-foreground">Name:</span>{' '}
                          {row.original.fullName || '—'}
                        </p>
                        <p>
                          <span className="font-medium text-foreground">Email:</span>{' '}
                          {row.original.email || '—'}
                        </p>
                        <p>
                          <span className="font-medium text-foreground">Job:</span>{' '}
                          {row.original.jobRef || '—'}
                        </p>
                        <p>
                          <span className="font-medium text-foreground">Notice:</span>{' '}
                          {row.original.noticePeriod || '—'} |{' '}
                          <span className="font-medium text-foreground">Stage:</span>{' '}
                          {row.original.stage || '—'}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 space-y-0.5">
                        {row.normalized ? (
                          <>
                            <p className="font-medium">{row.normalized.fullName}</p>
                            <p className="text-muted-foreground">{row.normalized.email}</p>
                            <p>
                              {row.normalized.jobTitle} • {row.normalized.stage}
                            </p>
                            <p className="text-muted-foreground">
                              Notice:{' '}
                              {row.normalized.noticePeriodDays !== null
                                ? `${row.normalized.noticePeriodDays} days`
                                : 'null'}{' '}
                              • Skills: {row.normalized.skills.join(', ') || 'none'}
                            </p>
                          </>
                        ) : (
                          <span className="text-muted-foreground">Not imported</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.reasons.length > 0 ? (
                          <ul className="list-disc pl-4 space-y-0.5 text-destructive">
                            {row.reasons.map((reason, idx) => (
                              <li key={idx}>{reason}</li>
                            ))}
                          </ul>
                        ) : row.wasCleaned ? (
                          <span className="text-blue-700">Whitespace, casing, or units cleaned</span>
                        ) : (
                          <span className="text-emerald-700">Valid record</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
