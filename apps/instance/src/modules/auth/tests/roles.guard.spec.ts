import { ForbiddenException } from '@nestjs/common';
import { RolesGuard } from '../guards/roles.guard';
import { UserRole } from '../types';

const ctx = (role: UserRole | undefined, method: string) => ({
  getHandler: () => ({}), getClass: () => ({}),
  switchToHttp: () => ({ getRequest: () => ({ method, user: role ? { role } : undefined }) }),
}) as any;
const guard = (required?: UserRole[]) => new RolesGuard({ getAllAndOverride: () => required } as any);

describe('RolesGuard', () => {
  it('sin roles declarados: el de consulta solo lee', () => {
    expect(guard().canActivate(ctx(UserRole.VIEWER, 'GET'))).toBe(true);
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(() => guard().canActivate(ctx(UserRole.VIEWER, m))).toThrow(ForbiddenException);
  });
  it('sin roles declarados: administrador y usuario pueden escribir', () => {
    expect(guard().canActivate(ctx(UserRole.ADMIN, 'POST'))).toBe(true);
    expect(guard().canActivate(ctx(UserRole.USER, 'DELETE'))).toBe(true);
  });
  it('con roles declarados solo entra quien lo tenga', () => {
    expect(guard([UserRole.ADMIN]).canActivate(ctx(UserRole.ADMIN, 'POST'))).toBe(true);
    expect(guard([UserRole.ADMIN]).canActivate(ctx(UserRole.USER, 'POST'))).toBe(false);
  });
});
