import type { HiringStage, JobStatus } from '@recruitflow/shared';
import { Badge } from './badge';

const STAGE_VARIANT_MAP: Record<
  HiringStage,
  'outline' | 'info' | 'warning' | 'success' | 'danger'
> = {
  APPLIED: 'outline',
  SCREENING: 'info',
  INTERVIEW: 'warning',
  OFFER: 'info',
  HIRED: 'success',
  REJECTED: 'danger',
};

export function StageBadge({ stage }: { stage: HiringStage }) {
  return <Badge variant={STAGE_VARIANT_MAP[stage]}>{stage}</Badge>;
}

export function JobStatusBadge({ status }: { status: JobStatus }) {
  return <Badge variant={status === 'OPEN' ? 'success' : 'secondary'}>{status}</Badge>;
}
