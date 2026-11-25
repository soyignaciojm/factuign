import { Test } from '@nestjs/testing';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';

const TENANT = 'tenant-001';
const ID     = 'record-001';

const buildChain = (overrides: Record<string, any> = {}) => {
  const base = {
    select:  jest.fn().mockReturnThis(),
    eq:      jest.fn().mockReturnThis(),
    order:   jest.fn().mockReturnThis(),
    range:   jest.fn().mockReturnThis(),
    or:      jest.fn().mockReturnThis(),
    single:  jest.fn().mockResolvedValue({ data: { id: ID }, error: null }),
    insert:  jest.fn().mockReturnThis(),
    update:  jest.fn().mockReturnThis(),
    delete:  jest.fn().mockReturnThis(),
    or:      jest.fn().mockReturnThis(),
    ...overrides,
  };
  return base;
};

describe('SupabaseService', () => {
  let service: SupabaseService;
  let mockClient: { from: jest.Mock };

  beforeEach(async () => {
    mockClient = { from: jest.fn() };
    const module = await Test.createTestingModule({
      providers: [
        SupabaseService,
        { provide: SUPABASE_ADMIN, useValue: mockClient },
      ],
    }).compile();
    service = module.get<SupabaseService>(SupabaseService);
    jest.clearAllMocks();
  });

  // ── findOne ──────────────────────────────────────────────
  describe('findOne', () => {
    it('devuelve el registro cuando existe', async () => {
      const chain = buildChain();
      mockClient.from.mockReturnValue(chain);

      const result = await service.findOne('invoices', ID, TENANT);
      expect(result).toEqual({ id: ID });
      expect(chain.eq).toHaveBeenCalledWith('id', ID);
      expect(chain.eq).toHaveBeenCalledWith('tenant_id', TENANT);
    });

    it('lanza NotFoundException cuando no existe', async () => {
      const chain = buildChain({ single: jest.fn().mockResolvedValue({ data: null, error: { message: 'not found' } }) });
      mockClient.from.mockReturnValue(chain);

      await expect(service.findOne('invoices', ID, TENANT)).rejects.toThrow(NotFoundException);
    });
  });

  // ── create ───────────────────────────────────────────────
  describe('create', () => {
    it('inserta y devuelve el registro creado', async () => {
      const chain = buildChain({ single: jest.fn().mockResolvedValue({ data: { id: 'new-id', name: 'Test' }, error: null }) });
      chain.insert = jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ single: chain.single }) });
      mockClient.from.mockReturnValue(chain);

      const result = await service.create('clients', { name: 'Test', tenant_id: TENANT });
      expect(result).toEqual({ id: 'new-id', name: 'Test' });
    });

    it('lanza BadRequestException en error de BD', async () => {
      const chain = buildChain({ single: jest.fn().mockResolvedValue({ data: null, error: { message: 'unique violation' } }) });
      chain.insert = jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ single: chain.single }) });
      mockClient.from.mockReturnValue(chain);

      await expect(service.create('clients', { email: 'dup@test.com' })).rejects.toThrow(BadRequestException);
    });
  });

  // ── paginate ─────────────────────────────────────────────
  describe('paginate', () => {
    it('aplica paginación con offset correcto', async () => {
      const chain = buildChain({
        range: jest.fn().mockResolvedValue({ data: [{ id: '1' }], error: null, count: 50 }),
      });
      mockClient.from.mockReturnValue(chain);

      const result = await service.paginate('invoices', TENANT, { page: 3, limit: 10 });

      expect(chain.range).toHaveBeenCalledWith(20, 29); // page 3, offset=20, to=29
      expect(result.page).toBe(3);
      expect(result.total).toBe(50);
    });

    it('limita a 100 items por página', async () => {
      const chain = buildChain({
        range: jest.fn().mockResolvedValue({ data: [], error: null, count: 0 }),
      });
      mockClient.from.mockReturnValue(chain);

      const result = await service.paginate('invoices', TENANT, { page: 1, limit: 500 });
      expect(result.limit).toBe(100);
    });

    it('aplica búsqueda OR cuando hay searchFields', async () => {
      // Crear chain donde TODOS los métodos devuelven el MISMO objeto
      const orMock = jest.fn().mockReturnThis();
      const chain: any = { or: orMock };
      const selfReturn = jest.fn().mockReturnValue(chain);
      chain.select = selfReturn; chain.eq = selfReturn; chain.order = selfReturn;
      chain.range = jest.fn().mockResolvedValue({ data: [], error: null, count: 0 });
      mockClient.from.mockReturnValue(chain);

      await service.paginate('clients', TENANT,
        { search: 'acme', searchFields: ['name', 'email'] });

      expect(orMock).toHaveBeenCalledWith('name.ilike.%acme%,email.ilike.%acme%');
    });
  });

  // ── remove ───────────────────────────────────────────────
  describe('remove', () => {
    it('llama a delete con los filtros correctos', async () => {
      const chain = buildChain({ delete: jest.fn().mockReturnThis() });
      (chain as any).result = jest.fn().mockResolvedValue({ error: null });
      // Simular cadena: .delete().eq().eq()
      const eqFn = jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ error: null }) });
      chain.delete = jest.fn().mockReturnValue({ eq: eqFn });
      mockClient.from.mockReturnValue(chain);

      await service.remove('invoices', ID, TENANT);
      expect(chain.delete).toHaveBeenCalled();
    });
  });
});
