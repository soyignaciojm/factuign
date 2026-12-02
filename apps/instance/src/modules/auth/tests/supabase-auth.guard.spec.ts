import { ForbiddenException } from '@nestjs/common';
import { SupabaseAuthGuard } from '../guards/supabase-auth.guard';
import { UserRole } from '../types';

function adminWith(row: any, error: any = null) {
  const maybeSingle = jest.fn().mockResolvedValue({ data: row, error });
  const chain: any = { select: () => chain, eq: () => chain, maybeSingle };
  return { client: { from: jest.fn(() => chain) } as any, maybeSingle };
}

function guardWith(row: any, error: any = null) {
  const { client, maybeSingle } = adminWith(row, error);
  const guard = new SupabaseAuthGuard({} as any, { get: jest.fn() } as any, client);
  return { guard, maybeSingle };
}

describe('SupabaseAuthGuard.identityOf', () => {
  it('toma rol y negocio de la tabla users', async () => {
    const { guard } = guardWith({ tenant_id: 't1', role: 'viewer', is_active: true });
    const id = await guard.identityOf('u1');
    expect(id.role).toBe(UserRole.VIEWER);
    expect(id.tenantId).toBe('t1');
  });

  it('rechaza a un usuario sin fila en users', async () => {
    const { guard } = guardWith(null);
    await expect(guard.identityOf('u1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rechaza a un usuario desactivado o sin negocio', async () => {
    await expect(guardWith({ tenant_id: 't1', role: 'admin', is_active: false }).guard.identityOf('u1'))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(guardWith({ tenant_id: null, role: 'admin', is_active: true }).guard.identityOf('u1'))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('un rol desconocido se trata como solo lectura', async () => {
    const { guard } = guardWith({ tenant_id: 't1', role: 'superadmin', is_active: true });
    expect((await guard.identityOf('u1')).role).toBe(UserRole.VIEWER);
  });

  it('guarda el resultado un minuto para no consultar en cada petición', async () => {
    const { guard, maybeSingle } = guardWith({ tenant_id: 't1', role: 'admin', is_active: true });
    await guard.identityOf('u1');
    await guard.identityOf('u1');
    expect(maybeSingle).toHaveBeenCalledTimes(1);
  });
});
