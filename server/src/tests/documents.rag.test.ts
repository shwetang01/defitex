import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { UserModel } from '../models/user.model.js';
import { PolicyDocumentModel } from '../models/document.model.js';
import { DocumentChunkModel } from '../models/documentChunk.model.js';
import { hashPassword } from '../services/auth.service.js';
import { chunkDocumentPages } from '../services/documentRetrieval.service.js';
import { parseUploadedDocument } from '../services/documentParser.service.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDb.js';

/**
 * Generates a minimal valid single-page PDF containing optional text content.
 */
function buildMinimalPdfBuffer(textContent?: string): Buffer {
  const streamBody = textContent
    ? `BT /F1 12 Tf 72 720 Td (${textContent.replace(/[()\\]/g, '')}) Tj ET`
    : '';
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(streamBody)} >> stream\n${streamBody}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

describe('Document Parsing, Chunking, Retrieval & Permissions', () => {
  const app = createApp();
  let recruiterCookie: string[];
  let viewerCookie: string[];

  beforeAll(async () => {
    await startTestDatabase();
  });

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    const passwordHash = await hashPassword('Password123!');
    await UserModel.create([
      { name: 'Recruiter', email: 'recruiter@recruitflow.demo', passwordHash, role: 'RECRUITER' },
      { name: 'Viewer', email: 'viewer@recruitflow.demo', passwordHash, role: 'VIEWER' },
    ]);

    const rLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'recruiter@recruitflow.demo', password: 'Password123!' });
    recruiterCookie = rLogin.headers['set-cookie'] as string[];

    const vLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'viewer@recruitflow.demo', password: 'Password123!' });
    viewerCookie = vLogin.headers['set-cookie'] as string[];
  });

  it('chunks headings and retains null page numbers for TXT documents', () => {
    const chunks = chunkDocumentPages([
      {
        pageNumber: null,
        text: '1. Notice-Period Policy\n\nCandidates should join within 15 days.\n\n2. Offer Approval\n\nHR Lead sign-off is required.',
      },
    ]);

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]?.heading).toBe('1. Notice-Period Policy');
    expect(chunks[0]?.pageNumber).toBeNull();
    expect(chunks[1]?.heading).toBe('2. Offer Approval');
    expect(chunks[1]?.pageNumber).toBeNull();
  });

  it('extracts text and real page numbers from valid PDFs and rejects scanned PDFs', async () => {
    const validPdf = buildMinimalPdfBuffer(
      'RecruitFlow Demo Policy: Standard notice period eligibility is 15 days maximum.',
    );
    const parsed = await parseUploadedDocument(validPdf, 'policy.pdf', 'application/pdf');
    expect(parsed.pageCount).toBe(1);
    expect(parsed.pages[0]?.pageNumber).toBe(1);
    expect(parsed.pages[0]?.text).toContain('15 days');

    const emptyScannedPdf = buildMinimalPdfBuffer();
    await expect(
      parseUploadedDocument(emptyScannedPdf, 'scanned.pdf', 'application/pdf'),
    ).rejects.toMatchObject({
      code: 'SCANNED_PDF_UNSUPPORTED',
    });

    // Spoofed extension rejected
    await expect(
      parseUploadedDocument(Buffer.from('plain text masquerading as pdf'), 'fake.pdf', 'application/pdf'),
    ).rejects.toMatchObject({
      code: 'INVALID_FILE_CONTENT',
    });
  });

  it('loads demo policy, retrieves relevant chunks, and enforces upload/delete permissions', async () => {
    // Viewer cannot upload or load demo policy
    const viewerUpload = await request(app)
      .post('/api/documents/load-demo')
      .set('Cookie', viewerCookie);
    expect(viewerUpload.status).toBe(403);

    // Recruiter loads demo policy
    const loadRes = await request(app)
      .post('/api/documents/load-demo')
      .set('Cookie', recruiterCookie);
    expect(loadRes.status).toBe(201);
    const docId = loadRes.body.data.id as string;

    // Viewer can list and search permitted documents
    const listRes = await request(app).get('/api/documents').set('Cookie', viewerCookie);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);

    const searchRes = await request(app)
      .get('/api/documents/search?q=required+documents+before+issuing+an+offer')
      .set('Cookie', viewerCookie);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.length).toBeGreaterThan(0);
    expect(searchRes.body.data[0].content.toLowerCase()).toContain('government-issued photo identification');
    expect(searchRes.body.data[0].pageNumber).toBeNull(); // TXT has no page numbers

    // Unrelated query returns no irrelevant chunks
    const unrelatedRes = await request(app)
      .get('/api/documents/search?q=cafeteria+lunch+menu+pizza')
      .set('Cookie', viewerCookie);
    expect(unrelatedRes.status).toBe(200);
    expect(unrelatedRes.body.data).toHaveLength(0);

    // Upload real TXT policy directly via multipart
    const demoTxt = await fs.readFile(
      path.resolve(process.cwd(), '../fixtures/demo-recruitment-policy.txt'),
    );
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Cookie', recruiterCookie)
      .field('title', 'Custom Policy Copy')
      .attach('file', demoTxt, 'custom-policy.txt');
    expect(uploadRes.status).toBe(201);

    // Delete original demo doc removes both doc and chunks
    const delRes = await request(app)
      .delete(`/api/documents/${docId}`)
      .set('Cookie', recruiterCookie);
    expect(delRes.status).toBe(200);
    expect(await PolicyDocumentModel.findById(docId)).toBeNull();
    expect(await DocumentChunkModel.countDocuments({ documentId: docId })).toBe(0);
  });
});
