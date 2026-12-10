import { Router } from 'express';
import multer from 'multer';
import {
  deleteDocument,
  getDocumentById,
  listDocuments,
  loadDemoPolicyDocument,
  searchDocuments,
  uploadDocument,
} from '../controllers/documents.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { MAX_DOCUMENT_SIZE_BYTES } from '../services/documentParser.service.js';
import { AppError } from '../utils/appError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_DOCUMENT_SIZE_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.docx') && !lower.endsWith('.txt')) {
      cb(
        new AppError(
          400,
          'UNSUPPORTED_FILE_TYPE',
          'Only .pdf, .docx, and .txt files are allowed.',
        ),
      );
      return;
    }
    cb(null, true);
  },
});

export const documentsRouter = Router();

documentsRouter.use(requireAuth);
documentsRouter.get('/', asyncHandler(listDocuments));
documentsRouter.get('/search', asyncHandler(searchDocuments));
documentsRouter.get('/:id', asyncHandler(getDocumentById));
documentsRouter.post('/upload', upload.single('file'), asyncHandler(uploadDocument));
documentsRouter.post('/load-demo', asyncHandler(loadDemoPolicyDocument));
documentsRouter.delete('/:id', asyncHandler(deleteDocument));
