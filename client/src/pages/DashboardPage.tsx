import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Briefcase, Users, CalendarCheck, Award, ArrowRight } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type { DashboardStats } from '@/types/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StageBadge } from '@/components/ui/stage-badge';
import { Button } from '@/components/ui/button';

export function DashboardPage() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiRequest<DashboardStats>('/api/dashboard'),
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-48 animate-pulse rounded bg-muted" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-lg border bg-card" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-destructive">
          Failed to load dashboard metrics:{' '}
          {error instanceof Error ? error.message : 'Unknown error'}
        </CardContent>
      </Card>
    );
  }

  const maxStageCount = Math.max(1, ...data.stageDistribution.map((s) => s.count));

  const metricCards = [
    {
      label: 'Total Candidates',
      value: data.totalCandidates,
      icon: Users,
      sub: 'Across permitted openings',
    },
    {
      label: 'Open Jobs',
      value: data.openJobs,
      icon: Briefcase,
      sub: `${data.totalJobs} total job(s)`,
    },
    {
      label: 'Interviews',
      value: data.interviewsCount,
      icon: CalendarCheck,
      sub: 'Currently in interview stage',
    },
    {
      label: 'Offers',
      value: data.offersCount,
      icon: Award,
      sub: 'Active offer stage candidates',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
          <p className="text-sm text-muted-foreground">
            Live recruitment metrics computed directly from your MongoDB records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/candidates">
            <Button variant="outline" size="sm">
              View Candidates
            </Button>
          </Link>
          <Link to="/assistant">
            <Button size="sm">
              Open AI Assistant
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metricCards.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.label}>
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {item.label}
                  </p>
                  <Icon className="h-4 w-4 text-muted-foreground" />
                </div>
                <p className="mt-2 text-2xl font-semibold tracking-tight">{item.value}</p>
                <p className="mt-1 text-xs text-muted-foreground">{item.sub}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Hiring-Stage Distribution</CardTitle>
            <CardDescription>Candidate breakdown across all pipeline stages</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.stageDistribution.map((row) => (
              <div key={row.stage} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <StageBadge stage={row.stage} />
                  <span className="font-medium">{row.count}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${Math.round((row.count / maxStageCount) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recently Updated Candidates</CardTitle>
            <CardDescription>Latest activity across your candidate pool</CardDescription>
          </CardHeader>
          <CardContent>
            {data.recentCandidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No candidates yet. Add one manually or import a CSV file.
              </p>
            ) : (
              <div className="divide-y">
                {data.recentCandidates.map((cand) => (
                  <div key={cand.id} className="flex items-center justify-between py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{cand.fullName}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {cand.skills.slice(0, 3).join(', ') || 'No skills listed'} • Notice:{' '}
                        {cand.noticePeriodDays !== null ? `${cand.noticePeriodDays}d` : 'Unknown'}
                      </p>
                    </div>
                    <StageBadge stage={cand.stage} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
