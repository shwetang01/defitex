import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ALLOWED_STAGE_TRANSITIONS,
  HIRING_STAGES,
  type HiringStage,
} from '@recruitflow/shared';
import { apiRequest, apiRequestWithMeta, ApiClientError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import type { CandidateRecord, PaginationMeta } from '@/types/api';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StageBadge } from '@/components/ui/stage-badge';
import { useToast } from '@/components/ui/toast';

export function PipelinePage() {
  const { canWrite } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [draggingId, setDraggingId] = React.useState<string | null>(null);

  const candidatesQuery = useQuery({
    queryKey: ['candidates', 'pipeline'],
    queryFn: () =>
      apiRequestWithMeta<CandidateRecord[], PaginationMeta>('/api/candidates?limit=100'),
  });

  const stageMutation = useMutation({
    mutationFn: ({
      id,
      stage,
      version,
    }: {
      id: string;
      stage: HiringStage;
      version: number;
    }) =>
      apiRequest<CandidateRecord>(`/api/candidates/${id}/stage`, {
        method: 'PATCH',
        body: JSON.stringify({ stage, expectedVersion: version }),
      }),
    onSuccess: (updated) => {
      toast({ variant: 'success', title: `Moved ${updated.fullName} to ${updated.stage}` });
      void queryClient.invalidateQueries({ queryKey: ['candidates'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Transition not allowed',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
    },
  });

  const candidates = candidatesQuery.data?.data ?? [];

  const grouped = React.useMemo(() => {
    const map = new Map<HiringStage, CandidateRecord[]>();
    for (const stage of HIRING_STAGES) {
      map.set(stage, []);
    }
    for (const cand of candidates) {
      map.get(cand.stage)?.push(cand);
    }
    return map;
  }, [candidates]);

  const handleDrop = (targetStage: HiringStage) => {
    if (!canWrite || !draggingId) return;
    const candidate = candidates.find((c) => c.id === draggingId);
    setDraggingId(null);
    if (!candidate || candidate.stage === targetStage) return;

    stageMutation.mutate({
      id: candidate.id,
      stage: targetStage,
      version: candidate.version,
    });
  };

  if (candidatesQuery.isLoading) {
    return <div className="h-72 animate-pulse rounded-lg border bg-card" />;
  }

  if (candidatesQuery.isError) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-destructive">
          Failed to load pipeline:{' '}
          {candidatesQuery.error instanceof Error
            ? candidatesQuery.error.message
            : 'Unknown error'}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Hiring Pipeline</h1>
        <p className="text-sm text-muted-foreground">
          {canWrite
            ? 'Move candidates across permitted stages using quick actions or drag-and-drop.'
            : 'Read-only pipeline view across hiring stages.'}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {HIRING_STAGES.map((stage) => {
          const items = grouped.get(stage) ?? [];
          return (
            <div
              key={stage}
              onDragOver={(e) => {
                if (canWrite) e.preventDefault();
              }}
              onDrop={() => handleDrop(stage)}
              className="flex flex-col rounded-lg border bg-muted/30 p-3"
            >
              <div className="mb-3 flex items-center justify-between px-1">
                <StageBadge stage={stage} />
                <span className="text-xs font-medium text-muted-foreground">{items.length}</span>
              </div>

              <div className="space-y-2.5">
                {items.length === 0 ? (
                  <div className="rounded-md border border-dashed bg-card/50 p-4 text-center text-xs text-muted-foreground">
                    No candidates in {stage}
                  </div>
                ) : (
                  items.map((cand) => (
                    <Card
                      key={cand.id}
                      draggable={canWrite}
                      onDragStart={() => setDraggingId(cand.id)}
                      onDragEnd={() => setDraggingId(null)}
                      className={canWrite ? 'cursor-grab active:cursor-grabbing' : ''}
                    >
                      <CardContent className="p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{cand.fullName}</p>
                            <p className="truncate text-xs text-muted-foreground">
                              {cand.job?.title || 'Unassigned job'}
                            </p>
                          </div>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {cand.noticePeriodDays !== null
                              ? `${cand.noticePeriodDays}d notice`
                              : 'Notice ?'}
                          </span>
                        </div>

                        {cand.skills.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {cand.skills.slice(0, 3).map((s) => (
                              <Badge key={s} variant="outline" className="text-[10px]">
                                {s}
                              </Badge>
                            ))}
                          </div>
                        )}

                        {canWrite && ALLOWED_STAGE_TRANSITIONS[cand.stage].length > 0 && (
                          <div className="flex flex-wrap gap-1 border-t pt-2">
                            {ALLOWED_STAGE_TRANSITIONS[cand.stage].map((nextStage) => (
                              <Button
                                key={nextStage}
                                type="button"
                                size="sm"
                                variant={nextStage === 'REJECTED' ? 'ghost' : 'outline'}
                                className="h-7 px-2 text-[11px]"
                                disabled={stageMutation.isPending}
                                onClick={() =>
                                  stageMutation.mutate({
                                    id: cand.id,
                                    stage: nextStage,
                                    version: cand.version,
                                  })
                                }
                              >
                                → {nextStage}
                              </Button>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
