import type { UserRole } from '@recruitflow/shared';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}
