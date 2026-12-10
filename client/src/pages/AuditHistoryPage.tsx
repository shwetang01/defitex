import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { apiRequestWithMeta } from '@/lib/api';
import type { AuditLogRecord, PaginationMeta } from '@/types/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/select';

export function AuditHistoryPage() {
  const [page, setPage] = React.useState(1);
  const [entityFilter, setEntityFilter] = React.useState('');

  const auditQuery = useQuery({
    queryKey: ['audit', page, entityFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '20');
      if (entityFilter) params.set('targetEntity', entityFilter);
      return apiRequestWithMeta<AuditLogRecord[], PaginationMeta>(
        `/api/audit?${params.toString()}`,
      );
    },
  });

  const logs = auditQuery.data?.data ?? [];
  const meta = auditQuery.data?.meta;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Audit History</h1>
          <p className="text-sm text-muted-foreground">
            Immutable trail of authentication, CRUD changes, imports, and AI-approved actions.
          </p>
        </div>

        <Select
          value={entityFilter}
          onChange={(e) => {
            setEntityFilter(e.target.value);
            setPage(1);
          }}
          className="sm:w-48"
          aria-label="Filter by entity"
        >
          <option value="">All entities</option>
          <option value="Candidate">Candidate</option>
          <option value="Job">Job</option>
          <option value="PendingAction">PendingAction</option>
          <option value="Document">Document</option>
          <option value="User">User</option>
        </Select>
      </div>

      {auditQuery.isLoading ? (
        <div className="h-64 animate-pulse rounded-lg border bg-card" />
      ) : auditQuery.isError ? (
        <Card>
          <CardContent className="p-6 text-sm text-destructive">
            Failed to load audit logs:{' '}
            {auditQuery.error instanceof Error ? auditQuery.error.message : 'Unknown error'}
          </CardContent>
        </Card>
      ) : logs.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center text-sm text-muted-foreground">
            No audit events recorded yet.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Target</th>
                  <th className="px-4 py-3 font-medium">Outcome</th>
                  <th className="px-4 py-3 font-medium">Change Details</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-muted/20">
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium">{log.actorName || 'Anonymous'}</span>
                      {log.actorRole && (
                        <Badge variant="outline" className="ml-1.5 text-[10px]">
                          {log.actorRole}
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono">{log.action}</td>
                    <td className="px-4 py-3">
                      {log.targetEntity}
                      {log.targetId ? ` (${log.targetId.slice(-6)})` : ''}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          log.outcome === 'SUCCESS'
                            ? 'success'
                            : log.outcome === 'DENIED'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {log.outcome}
                      </Badge>
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-muted-foreground">
                      {log.newValue
                        ? JSON.stringify(log.newValue)
                        : log.metadata
                          ? JSON.stringify(log.metadata)
                          : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground">
              <span>
                Page {meta.page} of {meta.totalPages} ({meta.total} entries)
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
