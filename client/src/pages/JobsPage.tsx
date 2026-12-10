import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { EMPLOYMENT_TYPES, JOB_STATUSES } from '@recruitflow/shared';
import { Plus, Search, Pencil, Trash2, Eye } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import type { JobRecord } from '@/types/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { JobStatusBadge } from '@/components/ui/stage-badge';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';

const jobFormSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters'),
  department: z.string().trim().min(2, 'Department is required'),
  location: z.string().trim().min(2, 'Location is required'),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  status: z.enum(JOB_STATUSES),
  description: z.string().trim().min(10, 'Description must be at least 10 characters'),
});

type JobFormValues = z.infer<typeof jobFormSchema>;

export function JobsPage() {
  const { canWrite } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [editingJob, setEditingJob] = React.useState<JobRecord | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [viewingJob, setViewingJob] = React.useState<JobRecord | null>(null);
  const [deletingJob, setDeletingJob] = React.useState<JobRecord | null>(null);

  const jobsQuery = useQuery({
    queryKey: ['jobs', search, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      const qs = params.toString();
      return apiRequest<JobRecord[]>(`/api/jobs${qs ? `?${qs}` : ''}`);
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<JobFormValues>({
    resolver: zodResolver(jobFormSchema),
    defaultValues: {
      title: '',
      department: '',
      location: '',
      employmentType: 'FULL_TIME',
      status: 'OPEN',
      description: '',
    },
  });

  const openCreateModal = () => {
    setEditingJob(null);
    reset({
      title: '',
      department: '',
      location: '',
      employmentType: 'FULL_TIME',
      status: 'OPEN',
      description: '',
    });
    setCreating(true);
  };

  const openEditModal = (job: JobRecord) => {
    setCreating(false);
    setEditingJob(job);
    reset({
      title: job.title,
      department: job.department,
      location: job.location,
      employmentType: job.employmentType,
      status: job.status,
      description: job.description,
    });
  };

  const saveMutation = useMutation({
    mutationFn: (values: JobFormValues) => {
      if (editingJob) {
        return apiRequest<JobRecord>(`/api/jobs/${editingJob.id}`, {
          method: 'PATCH',
          body: JSON.stringify(values),
        });
      }
      return apiRequest<JobRecord>('/api/jobs', {
        method: 'POST',
        body: JSON.stringify(values),
      });
    },
    onSuccess: () => {
      toast({
        variant: 'success',
        title: editingJob ? 'Job updated' : 'Job created',
      });
      setCreating(false);
      setEditingJob(null);
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Failed to save job',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ deletedId: string }>(`/api/jobs/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ variant: 'success', title: 'Job deleted' });
      setDeletingJob(null);
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Cannot delete job',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
      setDeletingJob(null);
    },
  });

  const jobs = jobsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Jobs</h1>
          <p className="text-sm text-muted-foreground">
            Manage open and closed roles and track candidate volume per opening.
          </p>
        </div>
        {canWrite && (
          <Button onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            New Job
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by job title, department, or location..."
            className="pl-9"
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="sm:w-44"
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          {JOB_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </Select>
      </div>

      {jobsQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-36 animate-pulse rounded-lg border bg-card" />
          ))}
        </div>
      ) : jobsQuery.isError ? (
        <Card>
          <CardContent className="p-6 text-sm text-destructive">
            Failed to load jobs:{' '}
            {jobsQuery.error instanceof Error ? jobsQuery.error.message : 'Unknown error'}
          </CardContent>
        </Card>
      ) : jobs.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center">
            <p className="text-sm font-medium">No job openings found</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Try clearing your filters or create a new job opening.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {jobs.map((job) => (
            <Card key={job.id}>
              <CardContent className="flex h-full flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold">{job.title}</h2>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {job.department} • {job.location} • {job.employmentType.replace('_', ' ')}
                      </p>
                    </div>
                    <JobStatusBadge status={job.status} />
                  </div>
                  <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">
                    {job.description}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t pt-3">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{job.candidateCount} candidate(s)</Badge>
                    {job.assignedRecruiter?.name && (
                      <span className="text-xs text-muted-foreground">
                        Owner: {job.assignedRecruiter.name}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setViewingJob(job)}
                      aria-label={`View ${job.title}`}
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                    {canWrite && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => openEditModal(job)}
                          aria-label={`Edit ${job.title}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeletingJob(job)}
                          aria-label={`Delete ${job.title}`}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={creating || editingJob !== null}
        onClose={() => {
          setCreating(false);
          setEditingJob(null);
        }}
        title={editingJob ? 'Edit Job Opening' : 'Create Job Opening'}
      >
        <form onSubmit={handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Job Title</label>
            <Input {...register('title')} placeholder="e.g., Backend Developer" />
            {errors.title && (
              <p className="mt-1 text-xs text-destructive">{errors.title.message}</p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Department</label>
              <Input {...register('department')} placeholder="Engineering" />
              {errors.department && (
                <p className="mt-1 text-xs text-destructive">{errors.department.message}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Location</label>
              <Input {...register('location')} placeholder="Gurugram (Hybrid)" />
              {errors.location && (
                <p className="mt-1 text-xs text-destructive">{errors.location.message}</p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Employment Type</label>
              <Select {...register('employmentType')}>
                {EMPLOYMENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type.replace('_', ' ')}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Status</label>
              <Select {...register('status')}>
                {JOB_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Description</label>
            <Textarea
              rows={4}
              {...register('description')}
              placeholder="Role responsibilities and required stack..."
            />
            {errors.description && (
              <p className="mt-1 text-xs text-destructive">{errors.description.message}</p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCreating(false);
                setEditingJob(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving...' : editingJob ? 'Save Changes' : 'Create Job'}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={viewingJob !== null}
        onClose={() => setViewingJob(null)}
        title={viewingJob?.title ?? 'Job Details'}
        description={
          viewingJob
            ? `${viewingJob.department} • ${viewingJob.location} • ${viewingJob.employmentType.replace('_', ' ')}`
            : undefined
        }
      >
        {viewingJob && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2">
              <JobStatusBadge status={viewingJob.status} />
              <Badge variant="outline">{viewingJob.candidateCount} linked candidate(s)</Badge>
            </div>
            <p className="whitespace-pre-wrap text-muted-foreground">{viewingJob.description}</p>
          </div>
        )}
      </Dialog>

      <ConfirmDialog
        open={deletingJob !== null}
        onClose={() => setDeletingJob(null)}
        onConfirm={() => deletingJob && deleteMutation.mutate(deletingJob.id)}
        title="Delete Job Opening"
        message={
          deletingJob
            ? `Are you sure you want to delete "${deletingJob.title}"? Jobs with linked candidates cannot be deleted.`
            : ''
        }
        confirmLabel="Delete Job"
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
