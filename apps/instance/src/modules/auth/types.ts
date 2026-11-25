export enum UserRole {
  ADMIN = 'admin',
  USER = 'user',
  VIEWER = 'viewer',
  AGENT = 'agent',
}

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  tenantId: string;
}
