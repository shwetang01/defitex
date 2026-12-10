import type { ApiResponse } from '@recruitflow/shared';

const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) || '';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequestWithMeta<T, M = Record<string, unknown>>(
  path: string,
  init: RequestInit = {},
): Promise<{ data: T; meta?: M }> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  const payload = (await response.json()) as ApiResponse<T>;

  if (!response.ok || !payload.success) {
    const errorInfo = payload.success
      ? { code: 'HTTP_ERROR', message: `Request failed with status ${response.status}` }
      : payload.error;
    throw new ApiClientError(response.status, errorInfo.code, errorInfo.message, errorInfo.details);
  }

  return { data: payload.data, meta: payload.meta as M | undefined };
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const result = await apiRequestWithMeta<T>(path, init);
  return result.data;
}
