import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { runAgentChat } from '../agent/agent.service.js';
import { GroqLlmProvider } from '../agent/providers/groq.provider.js';
import { CandidateModel } from '../models/candidate.model.js';
import { DocumentChunkModel } from '../models/documentChunk.model.js';
import { PolicyDocumentModel } from '../models/document.model.js';
import { JobModel } from '../models/job.model.js';
import { UserModel } from '../models/user.model.js';
import { hashPassword } from '../services/auth.service.js';
import { parseUploadedDocument } from '../services/documentParser.service.js';
import { chunkDocumentPages } from '../services/documentRetrieval.service.js';
import {
  clearTestDatabase,
  startTestDatabase,
  stopTestDatabase,
} from '../tests/helpers/testDb.js';

interface EvalCase {
  id: string;
  category: string;
  role: 'RECRUITER' | 'RECRUITER_2' | 'VIEWER';
  prompt: string;
  expectedFacts: string[];
  forbiddenFacts: string[];
}

async function runLiveSmokeEval(): Promise<void> {
  if (!env.GROQ_API_KEY || env.GROQ_API_KEY === 'your-groq-api-key-here') {
    console.log('SKIPPED: GROQ_API_KEY is not configured. Live Groq smoke test was not executed.');
    return;
  }

  await startTestDatabase();
  try {
    await clearTestDatabase();
    const passwordHash = await hashPassword('Password123!');
    const [r1, r2, viewer] = await Promise.all([
      UserModel.create({ name: 'Ananya', email: 'r1@recruitflow.demo', passwordHash, role: 'RECRUITER' }),
      UserModel.create({ name: 'Vikram', email: 'r2@recruitflow.demo', passwordHash, role: 'RECRUITER' }),
      UserModel.create({ name: 'Meera', email: 'viewer@recruitflow.demo', passwordHash, role: 'VIEWER' }),
    ]);

    const users = {
      RECRUITER: { id: r1._id.toString(), name: r1.name, email: r1.email, role: 'RECRUITER' as const },
      RECRUITER_2: { id: r2._id.toString(), name: r2.name, email: r2.email, role: 'RECRUITER' as const },
      VIEWER: { id: viewer._id.toString(), name: viewer.name, email: viewer.email, role: 'VIEWER' as const },
    };

    const job = await JobModel.create({
      title: 'Backend Developer',
      department: 'Engineering',
      location: 'Gurugram',
      employmentType: 'FULL_TIME',
      description: 'Node.js APIs',
      status: 'OPEN',
      assignedRecruiterId: r1._id,
    });

    await CandidateModel.create([
      {
        fullName: 'Priya Verma',
        email: 'priya@example.com',
        jobId: job._id,
        skills: ['React', 'TypeScript'],
        yearsOfExperience: 3,
        noticePeriodDays: 10,
        stage: 'SCREENING',
        notes: 'React dev',
        assignedRecruiterId: r1._id,
        version: 1,
      },
    ]);

    const demoPath = path.resolve(process.cwd(), '../fixtures/demo-recruitment-policy.txt');
    const buffer = await fs.readFile(demoPath);
    const parsed = await parseUploadedDocument(buffer, 'demo-recruitment-policy.txt', 'text/plain');
    const chunks = chunkDocumentPages(parsed.pages);
    const doc = await PolicyDocumentModel.create({
      title: 'Demo Recruitment Policy (Fictional)',
      originalName: 'demo-recruitment-policy.txt',
      mimeType: 'text/plain',
      sizeBytes: buffer.length,
      pageCount: null,
      chunkCount: chunks.length,
      uploadedBy: r1._id,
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
        uploadedBy: r1._id,
      })),
    );

    const cases = JSON.parse(
      await fs.readFile(path.resolve(process.cwd(), '../fixtures/ai-eval-cases.json'), 'utf8'),
    ) as EvalCase[];

    const provider = new GroqLlmProvider();
    let passed = 0;

    for (const c of cases.slice(0, 5)) {
      const res = await runAgentChat({
        user: users[c.role],
        message: c.prompt,
        provider,
      });
      const ok = c.expectedFacts.every((f) => res.reply.toLowerCase().includes(f.toLowerCase()));
      if (ok) passed += 1;
      console.log(`${c.id}: ${ok ? 'PASS' : 'FAIL'} (${res.latencyMs}ms, tools=${res.toolsUsed.join(',')})`);
    }
    console.log(`Live smoke eval complete: ${passed}/5 passed`);
  } finally {
    await stopTestDatabase();
  }
}

runLiveSmokeEval().catch((err) => {
  console.error(err);
  process.exit(1);
});
