import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ALLOWED_STAGE_TRANSITIONS, HIRING_STAGES, type HiringStage } from '@recruitflow/shared';
import { Plus, Search, Pencil, Trash2, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { apiRequest, apiRequestWithMeta, ApiClientError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import type { CandidateRecord, JobRecord, PaginationMeta } from '@/types/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { StageBadge } from '@/components/ui/stage-badge';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';

const candidateFormSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required'),
  email: z.string().trim().email('Valid email is required'),
  phone: z.string().trim().optional(),
  jobId: z.string().min(1, 'Select a job opening'),
  skillsText: z.string().trim(),
  yearsOfExperience: z.coerce.number().min(0).max(60),
  noticePeriodDays: z.string().trim(),
  notes: z.string().trim(),
});

type CandidateFormValues = z.infer<typeof candidateFormSchema>;

export function CandidatesPage() {
  const { canWrite } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = React.useState('');
  const [jobFilter, setJobFilter] = React.useState('');
  const [stageFilter, setStageFilter] = React.useState('');
  const [noticeMax, setNoticeMax] = React.useState('');
  const [page, setPage] = React.useState(1);

  const [selectedCandidate, setSelectedCandidate] = React.useState<CandidateRecord | null>(null);
  const [editingCandidate, setEditingCandidate] = React.useState<CandidateRecord | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [deletingCandidate, setDeletingCandidate] = React.useState<CandidateRecord | null>(null);

  const jobsQuery = useQuery({
    queryKey: ['jobs', 'all'],
    queryFn: () => apiRequest<JobRecord[]>('/api/jobs'),
  });

  const candidatesQuery = useQuery({
    queryKey: ['candidates', search, jobFilter, stageFilter, noticeMax, page],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '12');
      if (search.trim()) params.set('search', search.trim());
      if (jobFilter) params.set('jobId', jobFilter);
      if (stageFilter) params.set('stage', stageFilter);
      if (noticeMax.trim()) params.set('noticePeriodMax', noticeMax.trim());
      return apiRequestWithMeta<CandidateRecord[], PaginationMeta>(
        `/api/candidates?${params.toString()}`,
      );
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CandidateFormValues>({
    resolver: zodResolver(candidateFormSchema),
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      jobId: '',
      skillsText: '',
      yearsOfExperience: 0,
      noticePeriodDays: '',
      notes: '',
    },
  });

  const openCreateModal = () => {
    setEditingCandidate(null);
    reset({
      fullName: '',
      email: '',
      phone: '',
      jobId: jobsQuery.data?.[0]?.id ?? '',
      skillsText: '',
      yearsOfExperience: 1,
      noticePeriodDays: '15',
      notes: '',
    });
    setCreating(true);
  };

  const openEditModal = (cand: CandidateRecord) => {
    setCreating(false);
    setEditingCandidate(cand);
    reset({
      fullName: cand.fullName,
      email: cand.email,
      phone: cand.phone ?? '',
      jobId: cand.jobId,
      skillsText: cand.skills.join(', '),
      yearsOfExperience: cand.yearsOfExperience,
      noticePeriodDays: cand.noticePeriodDays !== null ? String(cand.noticePeriodDays) : '',
      notes: cand.notes,
    });
  };

  const saveMutation = useMutation({
    mutationFn: (values: CandidateFormValues) => {
      const skills = values.skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const noticeNum =
        values.noticePeriodDays === '' ? null : Number.parseInt(values.noticePeriodDays, 10);

      const payload = {
        fullName: values.fullName,
        email: values.email,
        phone: values.phone || null,
        jobId: values.jobId,
        skills,
        yearsOfExperience: values.yearsOfExperience,
        noticePeriodDays: Number.isNaN(noticeNum as number) ? null : noticeNum,
        notes: values.notes,
        ...(editingCandidate ? { expectedVersion: editingCandidate.version } : {}),
      };

      if (editingCandidate) {
        return apiRequest<CandidateRecord>(`/api/candidates/${editingCandidate.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }

      return apiRequest<CandidateRecord>('/api/candidates', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (updated) => {
      toast({
        variant: 'success',
        title: editingCandidate ? 'Candidate updated' : 'Candidate created',
      });
      setCreating(false);
      setEditingCandidate(null);
      if (selectedCandidate?.id === updated.id) {
        setSelectedCandidate(updated);
      }
      void queryClient.invalidateQueries({ queryKey: ['candidates'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Unable to save candidate',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
    },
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
      setSelectedCandidate(updated);
      void queryClient.invalidateQueries({ queryKey: ['candidates'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Stage update rejected',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ deletedId: string }>(`/api/candidates/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, deletedId) => {
      toast({ variant: 'success', title: 'Candidate deleted' });
      setDeletingCandidate(null);
      if (selectedCandidate?.id === deletedId) setSelectedCandidate(null);
      void queryClient.invalidateQueries({ queryKey: ['candidates'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Delete failed',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
    },
  });

  const candidates = candidatesQuery.data?.data ?? [];
  const meta = candidatesQuery.data?.meta;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Candidates</h1>
          <p className="text-sm text-muted-foreground">
            Search, filter, and manage candidate records and hiring stages.
          </p>
        </div>
        {canWrite && (
          <Button onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Add Candidate
          </Button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, email, or skill..."
            className="pl-9"
          />
        </div>
        <Select
          value={jobFilter}
          onChange={(e) => {
            setJobFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by job"
        >
          <option value="">All jobs</option>
          {(jobsQuery.data ?? []).map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </Select>
        <Select
          value={stageFilter}
          onChange={(e) => {
            setStageFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by stage"
        >
          <option value="">All stages</option>
          {HIRING_STAGES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </Select>
        <Input
          type="number"
          min={0}
          max={365}
          value={noticeMax}
          onChange={(e) => {
            setNoticeMax(e.target.value);
            setPage(1);
          }}
          placeholder="Max notice period (days)"
          aria-label="Max notice period in days"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className={selectedCandidate ? 'lg:col-span-2' : 'lg:col-span-3'}>
          {candidatesQuery.isLoading ? (
            <div className="h-64 animate-pulse rounded-lg border bg-card" />
          ) : candidatesQuery.isError ? (
            <Card>
              <CardContent className="p-6 text-sm text-destructive">
                Failed to load candidates:{' '}
                {candidatesQuery.error instanceof Error
                  ? candidatesQuery.error.message
                  : 'Unknown error'}
              </CardContent>
            </Card>
          ) : candidates.length === 0 ? (
            <Card>
              <CardContent className="p-10 text-center">
                <p className="text-sm font-medium">No matching candidates</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Adjust your filters or add candidates manually or via CSV import.
                </p>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-medium">Candidate</th>
                      <th className="px-4 py-3 font-medium">Job</th>
                      <th className="px-4 py-3 font-medium">Skills</th>
                      <th className="px-4 py-3 font-medium">Notice</th>
                      <th className="px-4 py-3 font-medium">Stage</th>
                      <th className="px-4 py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {candidates.map((cand) => (
                      <tr
                        key={cand.id}
                        className={`cursor-pointer transition-colors hover:bg-muted/30 ${
                          selectedCandidate?.id === cand.id ? 'bg-accent/50' : ''
                        }`}
                        onClick={() => setSelectedCandidate(cand)}
                      >
                        <td className="px-4 py-3">
                          <p className="font-medium">{cand.fullName}</p>
                          <p className="text-xs text-muted-foreground">{cand.email}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {cand.job?.title || 'Unassigned'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {cand.skills.slice(0, 3).map((sk) => (
                              <Badge key={sk} variant="outline" className="text-[11px]">
                                {sk}
                              </Badge>
                            ))}
                            {cand.skills.length > 3 && (
                              <span className="text-[11px] text-muted-foreground">
                                +{cand.skills.length - 3}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {cand.noticePeriodDays !== null
                            ? `${cand.noticePeriodDays} days`
                            : 'Unknown'}
                        </td>
                        <td className="px-4 py-3">
                          <StageBadge stage={cand.stage} />
                        </td>
                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canWrite && (
                            <div className="inline-flex items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => openEditModal(cand)}
                                aria-label={`Edit ${cand.fullName}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => setDeletingCandidate(cand)}
                                aria-label={`Delete ${cand.fullName}`}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-destructive" />
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {meta && meta.totalPages > 1 && (
                <div className="flex items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground">
                  <span>
                    Page {meta.page} of {meta.totalPages} ({meta.total} candidates)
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

        {selectedCandidate && (
          <Card className="h-fit">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-base font-semibold">{selectedCandidate.fullName}</h2>
                  <p className="text-xs text-muted-foreground">{selectedCandidate.email}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setSelectedCandidate(null)}
                  aria-label="Close detail panel"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <StageBadge stage={selectedCandidate.stage} />
                <span className="text-xs text-muted-foreground">
                  v{selectedCandidate.version}
                </span>
              </div>

              <dl className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Job</dt>
                  <dd className="font-medium">{selectedCandidate.job?.title || '—'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Phone</dt>
                  <dd>{selectedCandidate.phone || 'Not provided'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Experience</dt>
                  <dd>{selectedCandidate.yearsOfExperience} yr(s)</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Notice Period</dt>
                  <dd>
                    {selectedCandidate.noticePeriodDays !== null
                      ? `${selectedCandidate.noticePeriodDays} days`
                      : 'Unknown'}
                  </dd>
                </div>
              </dl>

              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">Skills</p>
                <div className="flex flex-wrap gap-1">
                  {selectedCandidate.skills.length > 0 ? (
                    selectedCandidate.skills.map((s) => (
                      <Badge key={s} variant="secondary" className="text-[11px]">
                        {s}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">None listed</span>
                  )}
                </div>
              </div>

              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Notes</p>
                <p className="rounded-md bg-muted/50 p-2.5 text-xs text-foreground">
                  {selectedCandidate.notes || 'No recruiter notes.'}
                </p>
              </div>

              {canWrite && (
                <div className="border-t pt-3 space-y-2">
                  <p className="text-xs font-medium">Move to stage</p>
                  {ALLOWED_STAGE_TRANSITIONS[selectedCandidate.stage].length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No further transitions from {selectedCandidate.stage}.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {ALLOWED_STAGE_TRANSITIONS[selectedCandidate.stage].map((nextStage) => (
                        <Button
                          key={nextStage}
                          type="button"
                          size="sm"
                          variant={nextStage === 'REJECTED' ? 'outline' : 'default'}
                          disabled={stageMutation.isPending}
                          onClick={() =>
                            stageMutation.mutate({
                              id: selectedCandidate.id,
                              stage: nextStage,
                              version: selectedCandidate.version,
                            })
                          }
                        >
                          {nextStage}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      <Dialog
        open={creating || editingCandidate !== null}
        onClose={() => {
          setCreating(false);
          setEditingCandidate(null);
        }}
        title={editingCandidate ? 'Edit Candidate' : 'Add Candidate'}
      >
        <form onSubmit={handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Full Name</label>
              <Input {...register('fullName')} placeholder="Priya Verma" />
              {errors.fullName && (
                <p className="mt-1 text-xs text-destructive">{errors.fullName.message}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Email</label>
              <Input {...register('email')} type="email" placeholder="priya@example.com" />
              {errors.email && (
                <p className="mt-1 text-xs text-destructive">{errors.email.message}</p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Phone (optional)</label>
              <Input {...register('phone')} placeholder="+91-9810011223" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Job Opening</label>
              <Select {...register('jobId')}>
                <option value="">Select job...</option>
                {(jobsQuery.data ?? []).map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title}
                  </option>
                ))}
              </Select>
              {errors.jobId && (
                <p className="mt-1 text-xs text-destructive">{errors.jobId.message}</p>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Skills (comma-separated)</label>
            <Input {...register('skillsText')} placeholder="React, TypeScript, Node.js" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Years of Experience</label>
              <Input type="number" step="0.5" min={0} {...register('yearsOfExperience')} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">
                Notice Period in Days (blank = unknown)
              </label>
              <Input type="number" min={0} max={365} {...register('noticePeriodDays')} />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Notes</label>
            <Textarea rows={3} {...register('notes')} placeholder="Interview feedback or notes..." />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCreating(false);
                setEditingCandidate(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? 'Saving...'
                : editingCandidate
                  ? 'Save Changes'
                  : 'Create Candidate'}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={deletingCandidate !== null}
        onClose={() => setDeletingCandidate(null)}
        onConfirm={() => deletingCandidate && deleteMutation.mutate(deletingCandidate.id)}
        title="Delete Candidate"
        message={
          deletingCandidate
            ? `Permanently delete ${deletingCandidate.fullName}? This action is logged in the audit trail.`
            : ''
        }
        confirmLabel="Delete Candidate"
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
