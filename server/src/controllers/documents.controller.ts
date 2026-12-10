import fs from 'node:fs/promises';
import path from 'node:path';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { DocumentChunkModel } from '../models/documentChunk.model.js';
import { PolicyDocumentModel } from '../models/document.model.js';
import type { AuthUser } from '../types/auth.js';
import { recordAuditLog } from '../services/audit.service.js';
import { assertCanCreateRecruitmentRecord } from '../services/authorization.service.js';
import { parseUploadedDocument } from '../services/documentParser.service.js';
import { chunkDocumentPages, searchPolicyChunks } from '../services/documentRetrieval.service.js';
import { AppError } from '../utils/appError.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { objectIdSchema } from '../validators/recruitment.validator.js';

const uploadBodySchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  isDemo: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

async function persistParsedDocument({
  user,
  buffer,
  originalName,
  mimeType,
  title,
  isDemo,
}: {
  user: AuthUser;
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  title?: string;
  isDemo: boolean;
}) {
  const parsed = await parseUploadedDocument(buffer, originalName, mimeType);
  const chunks = chunkDocumentPages(parsed.pages);

  if (chunks.length === 0) {
    throw new AppError(400, 'EMPTY_DOCUMENT', 'No text chunks could be created from this document.');
  }

  const docTitle = title?.trim() || originalName.replace(/\.(pdf|docx|txt)$/i, '');

  const createdDoc = await PolicyDocumentModel.create({
    title: docTitle,
    originalName,
    mimeType,
    sizeBytes: buffer.length,
    pageCount: parsed.pageCount,
    chunkCount: chunks.length,
    uploadedBy: user.id,
    allowedRoles: ['ADMIN', 'RECRUITER', 'VIEWER'],
    isDemo,
  });

  await DocumentChunkModel.insertMany(
    chunks.map((c) => ({
      documentId: createdDoc._id,
      documentName: createdDoc.title,
      chunkIndex: c.chunkIndex,
      heading: c.heading,
      pageNumber: c.pageNumber,
      content: c.content,
      keywords: c.keywords,
      uploadedBy: user.id,
    })),
  );

  await recordAuditLog({
    actor: user,
    action: 'DOCUMENT_UPLOAD',
    targetEntity: 'Document',
    targetId: createdDoc._id.toString(),
    newValue: {
      title: createdDoc.title,
      originalName: createdDoc.originalName,
      chunkCount: createdDoc.chunkCount,
      pageCount: createdDoc.pageCount,
      isDemo: createdDoc.isDemo,
    },
    outcome: 'SUCCESS',
  });

  return createdDoc;
}

export async function listDocuments(req: Request, res: Response): Promise<void> {
  const docs = await PolicyDocumentModel.find({
    allowedRoles: req.user!.role,
  })
    .populate('uploadedBy', 'name email')
    .sort({ createdAt: -1 })
    .lean();

  sendSuccess(
    res,
    docs.map((doc) => {
      const uploader = doc.uploadedBy as unknown as { _id?: string; name?: string } | null;
      return {
        id: doc._id.toString(),
        title: doc.title,
        originalName: doc.originalName,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        pageCount: doc.pageCount,
        chunkCount: doc.chunkCount,
        isDemo: doc.isDemo,
        uploadedBy: uploader?.name ?? 'System',
        createdAt: doc.createdAt,
      };
    }),
  );
}

export async function getDocumentById(req: Request, res: Response): Promise<void> {
  const id = objectIdSchema.parse(req.params.id);
  const doc = await PolicyDocumentModel.findById(id).lean();

  if (!doc || !doc.allowedRoles.includes(req.user!.role)) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  const chunks = await DocumentChunkModel.find({ documentId: doc._id })
    .sort({ chunkIndex: 1 })
    .lean();

  sendSuccess(res, {
    id: doc._id.toString(),
    title: doc.title,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    pageCount: doc.pageCount,
    chunkCount: doc.chunkCount,
    isDemo: doc.isDemo,
    createdAt: doc.createdAt,
    chunks: chunks.map((c) => ({
      id: c._id.toString(),
      chunkIndex: c.chunkIndex,
      heading: c.heading,
      pageNumber: c.pageNumber,
      content: c.content,
    })),
  });
}

export async function uploadDocument(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  assertCanCreateRecruitmentRecord(user);

  if (!req.file) {
    throw new AppError(400, 'FILE_REQUIRED', 'Please choose a PDF, DOCX, or TXT document.');
  }

  const body = uploadBodySchema.parse(req.body ?? {});

  const created = await persistParsedDocument({
    user,
    buffer: req.file.buffer,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    title: body.title,
    isDemo: body.isDemo,
  });

  sendSuccess(
    res,
    {
      id: created._id.toString(),
      title: created.title,
      originalName: created.originalName,
      sizeBytes: created.sizeBytes,
      pageCount: created.pageCount,
      chunkCount: created.chunkCount,
      isDemo: created.isDemo,
      createdAt: created.createdAt,
    },
    201,
  );
}

export async function loadDemoPolicyDocument(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  assertCanCreateRecruitmentRecord(user);

  const existing = await PolicyDocumentModel.findOne({
    originalName: 'demo-recruitment-policy.txt',
  }).lean();
  if (existing) {
    sendSuccess(res, {
      id: existing._id.toString(),
      title: existing.title,
      originalName: existing.originalName,
      chunkCount: existing.chunkCount,
      alreadyLoaded: true,
    });
    return;
  }

  const demoPath = path.resolve(process.cwd(), '../fixtures/demo-recruitment-policy.txt');
  const buffer = await fs.readFile(demoPath);

  const created = await persistParsedDocument({
    user,
    buffer,
    originalName: 'demo-recruitment-policy.txt',
    mimeType: 'text/plain',
    title: 'Demo Recruitment Policy (Fictional)',
    isDemo: true,
  });

  sendSuccess(
    res,
    {
      id: created._id.toString(),
      title: created.title,
      originalName: created.originalName,
      chunkCount: created.chunkCount,
      alreadyLoaded: false,
    },
    201,
  );
}

export async function searchDocuments(req: Request, res: Response): Promise<void> {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!query) {
    sendSuccess(res, []);
    return;
  }

  const hits = await searchPolicyChunks({
    user: req.user!,
    query,
    limit: 6,
  });

  sendSuccess(res, hits);
}

export async function deleteDocument(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  assertCanCreateRecruitmentRecord(user);

  const id = objectIdSchema.parse(req.params.id);
  const doc = await PolicyDocumentModel.findById(id);

  if (!doc) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  if (user.role !== 'ADMIN' && doc.uploadedBy.toString() !== user.id) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only an administrator or the original uploader can delete this policy document.',
    );
  }

  await DocumentChunkModel.deleteMany({ documentId: doc._id });
  await doc.deleteOne();

  await recordAuditLog({
    actor: user,
    action: 'DOCUMENT_DELETE',
    targetEntity: 'Document',
    targetId: id,
    previousValue: { title: doc.title, originalName: doc.originalName },
    outcome: 'SUCCESS',
  });

  sendSuccess(res, { deletedId: id });
}
