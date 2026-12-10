import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { requestLogger } from './middleware/requestLogger.js';
import { errorHandler } from './middleware/errorHandler.js';
import { rejectUnsafeMongoKeys, verifyCsrfOrigin } from './middleware/security.middleware.js';
import { AppError } from './utils/appError.js';
import { healthRouter } from './routes/health.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { usersRouter } from './routes/users.routes.js';
import { auditRouter } from './routes/audit.routes.js';
import { dashboardRouter } from './routes/dashboard.routes.js';
import { jobsRouter } from './routes/jobs.routes.js';
import { candidatesRouter } from './routes/candidates.routes.js';
import { csvImportRouter } from './routes/csvImport.routes.js';
import { documentsRouter } from './routes/documents.routes.js';
import { chatRouter } from './routes/chat.routes.js';
import { actionsRouter } from './routes/actions.routes.js';
import { sendError } from './utils/apiResponse.js';

export function createApp(): express.Express {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  const allowedOrigins = env.CLIENT_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new AppError(403, 'CSRF_ORIGIN_REJECTED', `Origin ${origin} is not allowed by CORS`));
      },
      credentials: true,
    }),
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(rejectUnsafeMongoKeys);
  app.use(verifyCsrfOrigin);
  app.use(requestLogger);

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/audit', auditRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/jobs', jobsRouter);
  app.use('/api/candidates', candidatesRouter);
  app.use('/api/import/csv', csvImportRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/chat', chatRouter);
  app.use('/api/actions', actionsRouter);

  app.use((_req, res) => {
    return sendError(res, 404, 'NOT_FOUND', 'The requested endpoint does not exist.');
  });

  app.use(errorHandler);

  return app;
}
