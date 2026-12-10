import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { HIRING_STAGES, type HiringStage } from '@recruitflow/shared';
import { CandidateModel } from '../models/candidate.model.js';
import { JobModel } from '../models/job.model.js';
import type { AuthUser } from '../types/auth.js';
import { buildJobScopeFilter, canModifyRecord } from './authorization.service.js';
import { recordAuditLog } from './audit.service.js';
import { AppError } from '../utils/appError.js';

/**
 * Documented import assumption: 1 month = 30 days, 1 week = 7 days.
 */
export const DAYS_PER_MONTH = 30;
export const DAYS_PER_WEEK = 7;

const emailSchema = z.string().email();

const HEADER_ALIASES: Record<string, keyof CanonicalCsvRow> = {
  fullname: 'fullName',
  full_name: 'fullName',
  name: 'fullName',
  candidatename: 'fullName',
  candidate_name: 'fullName',
  email: 'email',
  emailaddress: 'email',
  email_address: 'email',
  'e-mail': 'email',
  phone: 'phone',
  phoneno: 'phone',
  'phone_no.': 'phone',
  phonenumber: 'phone',
  mobile: 'phone',
  job: 'jobRef',
  jobid: 'jobRef',
  job_id: 'jobRef',
  jobtitle: 'jobRef',
  job_title: 'jobRef',
  role: 'jobRef',
  position: 'jobRef',
  skills: 'skills',
  skillset: 'skills',
  skill_set: 'skills',
  yearsofexperience: 'yearsOfExperience',
  years_of_experience: 'yearsOfExperience',
  experience: 'yearsOfExperience',
  exp: 'yearsOfExperience',
  expyears: 'yearsOfExperience',
  'exp(years)': 'yearsOfExperience',
  noticeperiod: 'noticePeriod',
  notice_period: 'noticePeriod',
  noticeperioddays: 'noticePeriod',
  notice: 'noticePeriod',
  stage: 'stage',
  currentstage: 'stage',
  current_stage: 'stage',
  status: 'stage',
  notes: 'notes',
  comments: 'notes',
  remarks: 'notes',
};

const SKILL_CANONICAL_MAP: Record<string, string> = {
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  react: 'React',
  reactjs: 'React',
  'react.js': 'React',
  node: 'Node.js',
  nodejs: 'Node.js',
  'node.js': 'Node.js',
  express: 'Express',
  expressjs: 'Express',
  mongo: 'MongoDB',
  mongodb: 'MongoDB',
  postgresql: 'PostgreSQL',
  postgres: 'PostgreSQL',
  tailwind: 'Tailwind CSS',
  tailwindcss: 'Tailwind CSS',
  'tailwind css': 'Tailwind CSS',
  nextjs: 'Next.js',
  'next.js': 'Next.js',
  docker: 'Docker',
  kubernetes: 'Kubernetes',
  k8s: 'Kubernetes',
  graphql: 'GraphQL',
  vitest: 'Vitest',
  python: 'Python',
  django: 'Django',
  java: 'Java',
  spring: 'Spring',
  sql: 'SQL',
  redux: 'Redux',
  go: 'Go',
  golang: 'Go',
};

const STAGE_SYNONYMS: Record<string, HiringStage> = {
  applied: 'APPLIED',
  new: 'APPLIED',
  application: 'APPLIED',
  screening: 'SCREENING',
  'phone screen': 'SCREENING',
  'phone screening': 'SCREENING',
  shortlisted: 'SCREENING',
  interview: 'INTERVIEW',
  'tech interview': 'INTERVIEW',
  'technical interview': 'INTERVIEW',
  'interview stage': 'INTERVIEW',
  'technical round': 'INTERVIEW',
  offer: 'OFFER',
  'offer extended': 'OFFER',
  'offer sent': 'OFFER',
  hired: 'HIRED',
  joined: 'HIRED',
  accepted: 'HIRED',
  rejected: 'REJECTED',
  declined: 'REJECTED',
};

interface CanonicalCsvRow {
  fullName: string;
  email: string;
  phone: string;
  jobRef: string;
  skills: string;
  yearsOfExperience: string;
  noticePeriod: string;
  stage: string;
  notes: string;
}

export interface NormalizedCandidateData {
  fullName: string;
  email: string;
  phone: string | null;
  jobId: string;
  jobTitle: string;
  skills: string[];
  yearsOfExperience: number;
  noticePeriodDays: number | null;
  stage: HiringStage;
  notes: string;
  assignedRecruiterId: string;
}

export interface CsvPreviewRow {
  rowNumber: number;
  status: 'VALID' | 'DUPLICATE' | 'INVALID' | 'BLANK';
  wasCleaned: boolean;
  original: Record<string, string>;
  normalized: NormalizedCandidateData | null;
  reasons: string[];
}

export interface CsvPreviewResult {
  previewId: string;
  summary: {
    totalRows: number;
    validRows: number;
    cleanedRows: number;
    duplicateRows: number;
    invalidRows: number;
    blankRowsSkipped: number;
  };
  rows: CsvPreviewRow[];
}

interface StoredPreview {
  userId: string;
  createdAt: number;
  result: CsvPreviewResult;
}

const previewStore = new Map<string, StoredPreview>();
const PREVIEW_TTL_MS = 30 * 60 * 1000;

function cleanupExpiredPreviews(): void {
  const now = Date.now();
  for (const [key, item] of previewStore.entries()) {
    if (now - item.createdAt > PREVIEW_TTL_MS) {
      previewStore.delete(key);
    }
  }
}

export function normalizeHeaderKey(rawHeader: string): keyof CanonicalCsvRow | null {
  const compact = rawHeader.trim().toLowerCase().replace(/\s+/g, '');
  const underscored = rawHeader.trim().toLowerCase().replace(/\s+/g, '_');
  return HEADER_ALIASES[compact] ?? HEADER_ALIASES[underscored] ?? null;
}

export function normalizeName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function normalizeEmail(raw: string): { valid: boolean; email: string } {
  const cleaned = raw.trim().toLowerCase();
  const result = emailSchema.safeParse(cleaned);
  return { valid: result.success, email: cleaned };
}

export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /^(n\/a|na|none|null|-+)$/i.test(trimmed)) {
    return null;
  }
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    return trimmed.replace(/\s+/g, ' ');
  }
  return hasPlus ? `+${digits}` : digits;
}

export function normalizeSkills(raw: string): string[] {
  if (!raw.trim()) return [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const part of raw.split(/[,;|]/)) {
    const cleaned = part.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;
    const canonical = SKILL_CANONICAL_MAP[cleaned.toLowerCase()] ?? cleaned;
    const key = canonical.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(canonical);
    }
  }

  return out;
}

export function parseNoticePeriodDays(raw: string): {
  valid: boolean;
  days: number | null;
  error?: string;
} {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || /^(unknown|n\/a|na|none|null|-+|tbd)$/i.test(trimmed)) {
    return { valid: true, days: null };
  }

  if (/^(immediate|immediately|now|0\s*days?)$/i.test(trimmed)) {
    return { valid: true, days: 0 };
  }

  const plainNum = trimmed.match(/^(\d+)$/);
  if (plainNum?.[1]) {
    const val = Number.parseInt(plainNum[1], 10);
    if (val >= 0 && val <= 365) return { valid: true, days: val };
    return { valid: false, days: null, error: 'Notice period days must be between 0 and 365.' };
  }

  const daysMatch = trimmed.match(/^(\d+)\s*(day|days|d)$/);
  if (daysMatch?.[1]) {
    const val = Number.parseInt(daysMatch[1], 10);
    if (val >= 0 && val <= 365) return { valid: true, days: val };
    return { valid: false, days: null, error: 'Notice period days must be between 0 and 365.' };
  }

  const weeksMatch = trimmed.match(/^(\d+)\s*(week|weeks|wk|wks|w)$/);
  if (weeksMatch?.[1]) {
    const val = Number.parseInt(weeksMatch[1], 10) * DAYS_PER_WEEK;
    if (val <= 365) return { valid: true, days: val };
    return { valid: false, days: null, error: 'Notice period exceeds 365 days.' };
  }

  const monthsMatch = trimmed.match(/^(\d+)\s*(month|months|mo|mos|m)$/);
  if (monthsMatch?.[1]) {
    const val = Number.parseInt(monthsMatch[1], 10) * DAYS_PER_MONTH;
    if (val <= 365) return { valid: true, days: val };
    return { valid: false, days: null, error: 'Notice period exceeds 365 days.' };
  }

  return {
    valid: false,
    days: null,
    error: `Unrecognized notice period format: "${raw.trim()}"`,
  };
}

export function parseYearsOfExperience(raw: string): {
  valid: boolean;
  years: number;
  error?: string;
} {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || /^(n\/a|na|none|-+)$/i.test(trimmed)) {
    return { valid: true, years: 0 };
  }

  const cleaned = trimmed.replace(/\s*(years?|yrs?|\+)\s*$/i, '').trim();
  const num = Number(cleaned);
  if (Number.isNaN(num) || !Number.isFinite(num)) {
    return { valid: false, years: 0, error: `Invalid experience value: "${raw.trim()}"` };
  }
  if (num < 0 || num > 60) {
    return { valid: false, years: 0, error: 'Years of experience must be between 0 and 60.' };
  }
  return { valid: true, years: Math.round(num * 10) / 10 };
}

export function normalizeStage(raw: string): {
  valid: boolean;
  stage: HiringStage;
  error?: string;
} {
  const trimmed = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!trimmed) {
    return { valid: true, stage: 'APPLIED' };
  }

  const upper = trimmed.toUpperCase() as HiringStage;
  if (HIRING_STAGES.includes(upper)) {
    return { valid: true, stage: upper };
  }

  const mapped = STAGE_SYNONYMS[trimmed];
  if (mapped) {
    return { valid: true, stage: mapped };
  }

  return { valid: false, stage: 'APPLIED', error: `Unrecognized hiring stage: "${raw.trim()}"` };
}

/**
 * Neutralize CSV spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function escapeCsvCellForExport(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const needsFormulaPrefix = /^[=+\-@\t\r]/.test(str);
  const safe = needsFormulaPrefix ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildRejectedRowsCsv(rows: CsvPreviewRow[]): string {
  const headers = [
    'Row Number',
    'Status',
    'Reasons',
    'Original Name',
    'Original Email',
    'Original Phone',
    'Original Job',
    'Original Skills',
    'Original Experience',
    'Original Notice Period',
    'Original Stage',
  ];

  const lines = [headers.map(escapeCsvCellForExport).join(',')];

  for (const row of rows) {
    if (row.status === 'VALID' || row.status === 'BLANK') continue;
    const orig = row.original;
    const cells = [
      row.rowNumber,
      row.status,
      row.reasons.join('; '),
      orig.fullName ?? '',
      orig.email ?? '',
      orig.phone ?? '',
      orig.jobRef ?? '',
      orig.skills ?? '',
      orig.yearsOfExperience ?? '',
      orig.noticePeriod ?? '',
      orig.stage ?? '',
    ];
    lines.push(cells.map(escapeCsvCellForExport).join(','));
  }

  return lines.join('\r\n');
}

export async function previewCsvImport(
  buffer: Buffer,
  user: AuthUser,
): Promise<CsvPreviewResult> {
  cleanupExpiredPreviews();

  let records: Array<Record<string, string>>;
  try {
    records = parse(buffer.toString('utf8'), {
      columns: true,
      skip_empty_lines: false,
      relax_column_count: true,
      bom: true,
    }) as Array<Record<string, string>>;
  } catch (err) {
    throw new AppError(
      400,
      'INVALID_CSV',
      `Failed to parse CSV file: ${err instanceof Error ? err.message : 'Malformed CSV'}`,
    );
  }

  if (records.length === 0) {
    throw new AppError(400, 'EMPTY_CSV', 'The uploaded CSV file contains no data rows.');
  }

  if (records.length > 2000) {
    throw new AppError(400, 'CSV_TOO_LARGE', 'CSV import is limited to 2,000 rows per batch.');
  }

  const jobScope = buildJobScopeFilter(user);
  const availableJobs = await JobModel.find(jobScope).lean();
  const jobById = new Map<string, (typeof availableJobs)[number]>();
  const jobByTitle = new Map<string, (typeof availableJobs)[number]>();

  for (const job of availableJobs) {
    jobById.set(job._id.toString(), job);
    jobByTitle.set(job.title.trim().toLowerCase(), job);
  }

  const candidateEmailsInDb = await CandidateModel.find()
    .select('email jobId')
    .lean();
  const existingKeys = new Set<string>(
    candidateEmailsInDb.map((c) => `${c.email.toLowerCase()}::${c.jobId.toString()}`),
  );
  const seenInCsv = new Set<string>();

  const rows: CsvPreviewRow[] = [];
  let validRows = 0;
  let cleanedRows = 0;
  let duplicateRows = 0;
  let invalidRows = 0;
  let blankRowsSkipped = 0;

  records.forEach((rawRecord, index) => {
    const rowNumber = index + 2; // 1-indexed + header row
    const canonical: CanonicalCsvRow = {
      fullName: '',
      email: '',
      phone: '',
      jobRef: '',
      skills: '',
      yearsOfExperience: '',
      noticePeriod: '',
      stage: '',
      notes: '',
    };

    for (const [rawKey, rawVal] of Object.entries(rawRecord)) {
      const mapped = normalizeHeaderKey(rawKey);
      if (mapped) {
        canonical[mapped] = rawVal ?? '';
      }
    }

    const isBlankRow = Object.values(canonical).every((val) => val.trim() === '');
    if (isBlankRow) {
      blankRowsSkipped += 1;
      rows.push({
        rowNumber,
        status: 'BLANK',
        wasCleaned: false,
        original: { ...canonical },
        normalized: null,
        reasons: ['Blank row skipped'],
      });
      return;
    }

    const reasons: string[] = [];

    const normalizedName = normalizeName(canonical.fullName);
    if (normalizedName.length < 2) {
      reasons.push('Missing or invalid candidate full name');
    }

    const emailCheck = normalizeEmail(canonical.email);
    if (!emailCheck.valid) {
      reasons.push(`Invalid or missing email address: "${canonical.email.trim()}"`);
    }

    const jobLookupKey = canonical.jobRef.trim().toLowerCase();
    const matchedJob = jobById.get(canonical.jobRef.trim()) ?? jobByTitle.get(jobLookupKey);
    if (!matchedJob) {
      reasons.push(
        canonical.jobRef.trim()
          ? `Unknown or unauthorized job reference: "${canonical.jobRef.trim()}"`
          : 'Missing job reference',
      );
    } else if (!canModifyRecord(user, matchedJob.assignedRecruiterId)) {
      reasons.push(`You do not have permission to import candidates into "${matchedJob.title}"`);
    }

    const expCheck = parseYearsOfExperience(canonical.yearsOfExperience);
    if (!expCheck.valid && expCheck.error) {
      reasons.push(expCheck.error);
    }

    const noticeCheck = parseNoticePeriodDays(canonical.noticePeriod);
    if (!noticeCheck.valid && noticeCheck.error) {
      reasons.push(noticeCheck.error);
    }

    const stageCheck = normalizeStage(canonical.stage);
    if (!stageCheck.valid && stageCheck.error) {
      reasons.push(stageCheck.error);
    }

    if (reasons.length > 0 || !matchedJob) {
      invalidRows += 1;
      rows.push({
        rowNumber,
        status: 'INVALID',
        wasCleaned: false,
        original: { ...canonical },
        normalized: null,
        reasons,
      });
      return;
    }

    const dupKey = `${emailCheck.email}::${matchedJob._id.toString()}`;
    if (existingKeys.has(dupKey) || seenInCsv.has(dupKey)) {
      duplicateRows += 1;
      const dupReason = existingKeys.has(dupKey)
        ? `Duplicate of existing candidate (${emailCheck.email}) for "${matchedJob.title}"`
        : `Duplicate row within CSV (${emailCheck.email}) for "${matchedJob.title}"`;
      rows.push({
        rowNumber,
        status: 'DUPLICATE',
        wasCleaned: false,
        original: { ...canonical },
        normalized: null,
        reasons: [dupReason],
      });
      return;
    }

    seenInCsv.add(dupKey);

    const normalizedPhone = normalizePhone(canonical.phone);
    const normalizedSkills = normalizeSkills(canonical.skills);
    const normalizedNotes = canonical.notes.trim();

    const wasCleaned =
      normalizedName !== canonical.fullName ||
      emailCheck.email !== canonical.email ||
      (normalizedPhone ?? '') !== canonical.phone.trim() ||
      stageCheck.stage !== canonical.stage.trim() ||
      (noticeCheck.days !== null && String(noticeCheck.days) !== canonical.noticePeriod.trim());

    if (wasCleaned) cleanedRows += 1;
    validRows += 1;

    rows.push({
      rowNumber,
      status: 'VALID',
      wasCleaned,
      original: { ...canonical },
      normalized: {
        fullName: normalizedName,
        email: emailCheck.email,
        phone: normalizedPhone,
        jobId: matchedJob._id.toString(),
        jobTitle: matchedJob.title,
        skills: normalizedSkills,
        yearsOfExperience: expCheck.years,
        noticePeriodDays: noticeCheck.days,
        stage: stageCheck.stage,
        notes: normalizedNotes,
        assignedRecruiterId: matchedJob.assignedRecruiterId.toString(),
      },
      reasons: [],
    });
  });

  const previewId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const result: CsvPreviewResult = {
    previewId,
    summary: {
      totalRows: records.length,
      validRows,
      cleanedRows,
      duplicateRows,
      invalidRows,
      blankRowsSkipped,
    },
    rows,
  };

  previewStore.set(previewId, {
    userId: user.id,
    createdAt: Date.now(),
    result,
  });

  return result;
}

export async function confirmCsvImport(previewId: string, user: AuthUser) {
  cleanupExpiredPreviews();
  const stored = previewStore.get(previewId);
  if (!stored || stored.userId !== user.id) {
    throw new AppError(
      404,
      'PREVIEW_NOT_FOUND',
      'CSV import preview has expired or does not belong to your session. Please re-upload the CSV.',
    );
  }

  const validRows = stored.result.rows.filter(
    (r): r is CsvPreviewRow & { normalized: NormalizedCandidateData } =>
      r.status === 'VALID' && r.normalized !== null,
  );

  let importedCount = 0;
  let skippedDuplicates = 0;
  const newlyRejected: CsvPreviewRow[] = [];

  for (const row of validRows) {
    const n = row.normalized;
    const exists = await CandidateModel.exists({
      email: n.email,
      jobId: n.jobId,
    });
    if (exists) {
      skippedDuplicates += 1;
      newlyRejected.push({
        ...row,
        status: 'DUPLICATE',
        reasons: [`Candidate ${n.email} already exists for "${n.jobTitle}" (race check)`],
      });
      continue;
    }

    await CandidateModel.create({
      fullName: n.fullName,
      email: n.email,
      phone: n.phone,
      jobId: n.jobId,
      skills: n.skills,
      yearsOfExperience: n.yearsOfExperience,
      noticePeriodDays: n.noticePeriodDays,
      stage: n.stage,
      notes: n.notes,
      assignedRecruiterId: n.assignedRecruiterId,
      version: 1,
    });
    importedCount += 1;
  }

  previewStore.delete(previewId);

  const rejectedRows = [
    ...stored.result.rows.filter((r) => r.status === 'DUPLICATE' || r.status === 'INVALID'),
    ...newlyRejected,
  ];

  await recordAuditLog({
    actor: user,
    action: 'CSV_IMPORT',
    targetEntity: 'Candidate',
    newValue: {
      importedCount,
      duplicateCount: stored.result.summary.duplicateRows + skippedDuplicates,
      invalidCount: stored.result.summary.invalidRows,
      blankRowsSkipped: stored.result.summary.blankRowsSkipped,
    },
    outcome: 'SUCCESS',
  });

  return {
    importedCount,
    duplicateCount: stored.result.summary.duplicateRows + skippedDuplicates,
    invalidCount: stored.result.summary.invalidRows,
    blankRowsSkipped: stored.result.summary.blankRowsSkipped,
    rejectedRows,
  };
}
