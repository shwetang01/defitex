import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { ZodError } from 'zod';
import { AppError } from '../utils/appError.js';
import { sendError } from '../utils/apiResponse.js';
import { logger } from '../utils/logger.js';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): Response {
  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.code, err.message, err.details);
  }

  if (err instanceof ZodError) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid request payload', err.flatten());
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return sendError(res, 413, 'FILE_TOO_LARGE', 'Uploaded file exceeds the maximum allowed size.');
    }
    return sendError(res, 400, 'UPLOAD_ERROR', err.message);
  }

  if (err instanceof mongoose.Error.ValidationError) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Database validation failed', err.errors);
  }

  if (err instanceof mongoose.Error.CastError) {
    return sendError(res, 400, 'INVALID_ID', `Invalid identifier for ${err.path}`);
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: number }).code === 11000
  ) {
    return sendError(res, 409, 'DUPLICATE_RECORD', 'A matching record already exists.');
  }

  const message = err instanceof Error ? err.message : 'Unexpected server error';
  logger.error('Unhandled error', {
    method: req.method,
    path: req.originalUrl,
    message,
  });

  return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred.');
}
