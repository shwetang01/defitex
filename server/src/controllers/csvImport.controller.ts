import fs from 'node:fs/promises';
import path from 'node:path';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { assertCanCreateRecruitmentRecord } from '../services/authorization.service.js';
import {
  buildRejectedRowsCsv,
  confirmCsvImport,
  previewCsvImport,
  type CsvPreviewRow,
} from '../services/csvImport.service.js';
import { AppError } from '../utils/appError.js';
import { sendSuccess } from '../utils/apiResponse.js';

const confirmSchema = z.object({
  previewId: z.string().min(1, 'previewId is required'),
});

const exportRejectedSchema = z.object({
  rows: z.array(z.any()).max(2000),
});

export async function previewCsv(req: Request, res: Response): Promise<void> {
  assertCanCreateRecruitmentRecord(req.user!);

  if (!req.file) {
    throw new AppError(400, 'FILE_REQUIRED', 'Please upload a CSV file.');
  }

  const result = await previewCsvImport(req.file.buffer, req.user!);
  sendSuccess(res, result);
}

export async function confirmCsv(req: Request, res: Response): Promise<void> {
  assertCanCreateRecruitmentRecord(req.user!);
  const { previewId } = confirmSchema.parse(req.body);
  const report = await confirmCsvImport(previewId, req.user!);
  sendSuccess(res, report);
}

export async function exportRejectedCsv(req: Request, res: Response): Promise<void> {
  assertCanCreateRecruitmentRecord(req.user!);
  const { rows } = exportRejectedSchema.parse(req.body);
  const csv = buildRejectedRowsCsv(rows as CsvPreviewRow[]);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="rejected-candidates.csv"');
  res.status(200).send(csv);
}

export async function getSampleMessyCsv(req: Request, res: Response): Promise<void> {
  assertCanCreateRecruitmentRecord(req.user!);
  const samplePath = path.resolve(process.cwd(), '../fixtures/messy-candidates.csv');
  const content = await fs.readFile(samplePath, 'utf8');
  sendSuccess(res, {
    filename: 'messy-candidates.csv',
    content,
  });
}
