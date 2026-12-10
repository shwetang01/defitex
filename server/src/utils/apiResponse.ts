import type { Response } from 'express';
import type { ApiErrorResponse, ApiSuccessResponse } from '@recruitflow/shared';

export function sendSuccess<T>(
  res: Response,
  data: T,
  statusCode = 200,
  meta?: Record<string, unknown>,
): Response<ApiSuccessResponse<T>> {
  const payload: ApiSuccessResponse<T> = meta ? { success: true, data, meta } : { success: true, data };
  return res.status(statusCode).json(payload);
}

export function sendError(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown,
): Response<ApiErrorResponse> {
  const payload: ApiErrorResponse = {
    success: false,
    error: details !== undefined ? { code, message, details } : { code, message },
  };
  return res.status(statusCode).json(payload);
}
