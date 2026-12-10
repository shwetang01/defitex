import { Router } from 'express';
import multer from 'multer';
import {
  confirmCsv,
  exportRejectedCsv,
  getSampleMessyCsv,
  previewCsv,
} from '../controllers/csvImport.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { AppError } from '../utils/appError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const allowedExt = file.originalname.toLowerCase().endsWith('.csv');
    const allowedMime = [
      'text/csv',
      'application/csv',
      'application/vnd.ms-excel',
      'text/plain',
    ].includes(file.mimetype);

    if (!allowedExt && !allowedMime) {
      cb(new AppError(400, 'INVALID_FILE_TYPE', 'Only .csv files are accepted.'));
      return;
    }
    cb(null, true);
  },
});

export const csvImportRouter = Router();

csvImportRouter.use(requireAuth);
csvImportRouter.get('/sample', asyncHandler(getSampleMessyCsv));
csvImportRouter.post('/preview', upload.single('file'), asyncHandler(previewCsv));
csvImportRouter.post('/confirm', asyncHandler(confirmCsv));
csvImportRouter.post('/export-rejected', asyncHandler(exportRejectedCsv));
