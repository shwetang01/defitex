import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import { UserModel } from '../models/user.model.js';
import { JobModel } from '../models/job.model.js';
import { CandidateModel } from '../models/candidate.model.js';
import { PolicyDocumentModel } from '../models/document.model.js';
import { DocumentChunkModel } from '../models/documentChunk.model.js';
import { hashPassword } from '../services/auth.service.js';
import { parseUploadedDocument } from '../services/documentParser.service.js';
import { chunkDocumentPages } from '../services/documentRetrieval.service.js';
import { logger } from '../utils/logger.js';

export async function runSeed(): Promise<void> {
  if (env.isProduction && process.env.ALLOW_DEV_SEED !== 'true') {
    throw new Error('Refusing to run development seed script in production.');
  }

  const usersInput = [
    {
      name: 'Arjun Mehta',
      email: 'admin@recruitflow.demo',
      password: 'Password123!',
      role: 'ADMIN' as const,
    },
    {
      name: 'Ananya Sharma',
      email: 'recruiter@recruitflow.demo',
      password: 'Password123!',
      role: 'RECRUITER' as const,
    },
    {
      name: 'Vikram Patel',
      email: 'recruiter2@recruitflow.demo',
      password: 'Password123!',
      role: 'RECRUITER' as const,
    },
    {
      name: 'Meera Nair',
      email: 'viewer@recruitflow.demo',
      password: 'Password123!',
      role: 'VIEWER' as const,
    },
  ];

  const userMap = new Map<string, string>();

  for (const item of usersInput) {
    const existing = await UserModel.findOne({ email: item.email });
    if (existing) {
      userMap.set(item.email, existing._id.toString());
    } else {
      const passwordHash = await hashPassword(item.password);
      const created = await UserModel.create({
        name: item.name,
        email: item.email,
        passwordHash,
        role: item.role,
      });
      userMap.set(item.email, created._id.toString());
    }
  }

  const recruiter1Id = userMap.get('recruiter@recruitflow.demo')!;
  const recruiter2Id = userMap.get('recruiter2@recruitflow.demo')!;

  const existingJobs = await JobModel.countDocuments();
  if (existingJobs === 0) {
    const jobs = await JobModel.create([
      {
        title: 'Backend Developer',
        department: 'Engineering',
        location: 'Gurugram (Hybrid)',
        employmentType: 'FULL_TIME',
        description:
          'Build scalable Node.js, TypeScript, and MongoDB APIs with strong attention to security and data integrity.',
        status: 'OPEN',
        assignedRecruiterId: recruiter1Id,
      },
      {
        title: 'Frontend Engineer (React + TypeScript)',
        department: 'Product Engineering',
        location: 'Remote (India)',
        employmentType: 'FULL_TIME',
        description:
          'Craft clean, accessible SaaS interfaces using React, TypeScript, Tailwind CSS, and TanStack Query.',
        status: 'OPEN',
        assignedRecruiterId: recruiter1Id,
      },
      {
        title: 'Product Operations Analyst',
        department: 'Operations',
        location: 'Gurugram (On-site)',
        employmentType: 'FULL_TIME',
        description:
          'Coordinate workforce operations, hiring analytics, and vendor onboarding workflows.',
        status: 'OPEN',
        assignedRecruiterId: recruiter2Id,
      },
      {
        title: 'QA Automation Intern',
        department: 'Quality Engineering',
        location: 'Bengaluru',
        employmentType: 'INTERNSHIP',
        description: 'Build end-to-end test suites for web apps and REST APIs.',
        status: 'CLOSED',
        assignedRecruiterId: recruiter2Id,
      },
    ]);

    const backendJobId = jobs[0]!._id;
    const frontendJobId = jobs[1]!._id;
    const opsJobId = jobs[2]!._id;

    await CandidateModel.create([
      {
        fullName: 'Priya Verma',
        email: 'priya.verma@example.com',
        phone: '+91-9810011223',
        jobId: frontendJobId,
        skills: ['React', 'TypeScript', 'Tailwind CSS', 'Node.js'],
        yearsOfExperience: 3,
        noticePeriodDays: 10,
        stage: 'SCREENING',
        notes: 'Strong portfolio with React and TypeScript projects. Available within 10 days.',
        assignedRecruiterId: recruiter1Id,
        version: 1,
      },
      {
        fullName: 'Rohan Kulkarni',
        email: 'rohan.kulkarni@example.com',
        phone: '+91-9820022334',
        jobId: backendJobId,
        skills: ['Node.js', 'TypeScript', 'MongoDB', 'Express', 'Docker'],
        yearsOfExperience: 4,
        noticePeriodDays: 15,
        stage: 'INTERVIEW',
        notes: 'Completed technical screening cleanly. Solid MongoDB indexing knowledge.',
        assignedRecruiterId: recruiter1Id,
        version: 1,
      },
      {
        fullName: 'Sneha Iyer',
        email: 'sneha.iyer@example.com',
        phone: '+91-9830033445',
        jobId: frontendJobId,
        skills: ['React', 'TypeScript', 'Next.js', 'Vitest'],
        yearsOfExperience: 2,
        noticePeriodDays: 0,
        stage: 'OFFER',
        notes: 'Immediate joiner; final offer review scheduled.',
        assignedRecruiterId: recruiter1Id,
        version: 1,
      },
      {
        fullName: 'Kabir Malhotra',
        email: 'kabir.malhotra@example.com',
        phone: '+91-9840044556',
        jobId: backendJobId,
        skills: ['Node.js', 'PostgreSQL', 'Redis', 'Express'],
        yearsOfExperience: 5,
        noticePeriodDays: 45,
        stage: 'APPLIED',
        notes: '45-day notice period; good backend architecture background.',
        assignedRecruiterId: recruiter1Id,
        version: 1,
      },
      {
        fullName: 'Aisha Khan',
        email: 'aisha.khan@example.com',
        phone: null,
        jobId: opsJobId,
        skills: ['SQL', 'Excel', 'Operations', 'Analytics'],
        yearsOfExperience: 3,
        noticePeriodDays: null,
        stage: 'INTERVIEW',
        notes: 'Assigned to Vikram Patel. Notice period not confirmed yet.',
        assignedRecruiterId: recruiter2Id,
        version: 1,
      },
      {
        fullName: 'Devansh Joshi',
        email: 'devansh.joshi@example.com',
        phone: '+91-9850055667',
        jobId: backendJobId,
        skills: ['TypeScript', 'MongoDB', 'GraphQL'],
        yearsOfExperience: 3,
        noticePeriodDays: 30,
        stage: 'SCREENING',
        notes: 'Good API design sense; 30-day notice period.',
        assignedRecruiterId: recruiter1Id,
        version: 1,
      },
    ]);
  }

  const existingDocs = await PolicyDocumentModel.countDocuments();
  if (existingDocs === 0) {
    const demoPath = path.resolve(process.cwd(), '../fixtures/demo-recruitment-policy.txt');
    const buffer = await fs.readFile(demoPath);
    const parsed = await parseUploadedDocument(buffer, 'demo-recruitment-policy.txt', 'text/plain');
    const chunks = chunkDocumentPages(parsed.pages);
    const adminId = userMap.get('admin@recruitflow.demo')!;

    const doc = await PolicyDocumentModel.create({
      title: 'Demo Recruitment Policy (Fictional)',
      originalName: 'demo-recruitment-policy.txt',
      mimeType: 'text/plain',
      sizeBytes: buffer.length,
      pageCount: parsed.pageCount,
      chunkCount: chunks.length,
      uploadedBy: adminId,
      allowedRoles: ['ADMIN', 'RECRUITER', 'VIEWER'],
      isDemo: true,
    });

    await DocumentChunkModel.insertMany(
      chunks.map((c) => ({
        documentId: doc._id,
        documentName: doc.title,
        chunkIndex: c.chunkIndex,
        heading: c.heading,
        pageNumber: c.pageNumber,
        content: c.content,
        keywords: c.keywords,
        uploadedBy: adminId,
      })),
    );
  }

  logger.info('Development seed completed successfully');
}

async function main() {
  await connectDatabase();
  try {
    await runSeed();
  } finally {
    await disconnectDatabase();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    logger.error('Seed failed', { error: error instanceof Error ? error.message : String(error) });
    process.exit(1);
  });
}
