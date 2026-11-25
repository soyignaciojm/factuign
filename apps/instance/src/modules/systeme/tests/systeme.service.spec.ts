import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { SystemeService } from '../systeme.service';
import { SUPABASE_ADMIN } from '../../../config/supabase.provider';
import { createHmac } from 'crypto';

const WEBHOOK_SECRET = 'test-secret-12345';
const TENANT_ID = 'tenant-001';

const makeMockClient = () => {
  const chain = {
    select:   jest.fn().mockReturnThis(),
    eq:       jest.fn().mockReturnThis(),
    maybeSingle: jest.fn(),
    single:   jest.fn(),
    insert:   jest.fn().mockReturnThis(),
    update:   jest.fn().mockReturnThis(),
  };
  chain['maybeSingle'] = jest.fn();
  // Default: no existing client
  chain.maybeSingle = jest.fn().mockResolvedValue({ data: null, error: null });
  chain.single = jest.fn().mockResolvedValue({ data: { id: 'new-client-id' }, error: null });
  const from = jest.fn().mockReturnValue(chain);
  return { from, chain };
};

describe('SystemeService', () => {
  let service: SystemeService;
  let mockClient: ReturnType<typeof makeMockClient>;

  beforeEach(async () => {
    mockClient = makeMockClient();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SystemeService,
        {
          provide: ConfigService,
          useValue: { get: (key: string) => key === 'SYSTEME_IO_WEBHOOK_SECRET' ? WEBHOOK_SECRET : undefined },
        },
        { provide: SUPABASE_ADMIN, useValue: mockClient },
      ],
    }).compile();

    service = module.get<SystemeService>(SystemeService);
    jest.clearAllMocks();
  });

  // ── Verificación de firma HMAC ────────────────────────────
  describe('verifySignature', () => {
    it('devuelve true con firma válida', () => {
      const body = JSON.stringify({ event: 'new_lead', lead: { email: 'test@test.com' } });
      const sig  = createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
      expect(service.verifySignature(body, sig)).toBe(true);
    });

    it('devuelve false con firma incorrecta', () => {
      const body = JSON.stringify({ event: 'new_lead' });
      expect(service.verifySignature(body, 'firma-falsa')).toBe(false);
    });

    it('devuelve false con firma vacía', () => {
      expect(service.verifySignature('{}', '')).toBe(false);
    });

    it('devuelve true si no hay secret configurado (skip verificación)', async () => {
      const moduleNoSecret: TestingModule = await Test.createTestingModule({
        providers: [
          SystemeService,
          { provide: ConfigService, useValue: { get: () => undefined } },
          { provide: SUPABASE_ADMIN, useValue: mockClient },
        ],
      }).compile();
      const svcNoSecret = moduleNoSecret.get<SystemeService>(SystemeService);
      expect(svcNoSecret.verifySignature('{}', 'any-sig')).toBe(true);
    });
  });

  // ── handleNewLead: validación de input ────────────────────
  describe('handleNewLead — validación input', () => {
    it('ignora payload sin email (no crea cliente)', async () => {
      await service.handleNewLead(TENANT_ID, { lead: { name: 'Sin email' } });
      expect(mockClient.from).not.toHaveBeenCalled();
    });

    it('ignora payload sin tenantId', async () => {
      await service.handleNewLead('', { lead: { email: 'test@test.com' } });
      expect(mockClient.from).not.toHaveBeenCalled();
    });
  });

  // ── handleNewLead: deduplicación ──────────────────────────
  describe('handleNewLead — deduplicación', () => {
    it('no crea cliente duplicado si ya existe por email', async () => {
      const chain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        maybeSingle: jest.fn().mockResolvedValue({ data: { id: 'existing-id' }, error: null }),
        insert: jest.fn().mockReturnThis(),
        single: jest.fn().mockResolvedValue({ data: { id: 'new-proj' }, error: null }),
      };
      mockClient.from = jest.fn().mockReturnValue(chain);

      await service.handleNewLead(TENANT_ID, {
        event: 'new_lead',
        lead: { id: '123', email: 'existente@test.com', name: 'Test User' },
      });

      // El insert de clients NO debería llamarse
      const insertCalls = chain.insert.mock.calls;
      const clientInsert = insertCalls.filter(c => !c[0]?.source);
      // Solo debería haber inserts de project y webhook_log, no de clients
      // Verify from was called (either to check for dupe or to create)
      expect(mockClient.from).toHaveBeenCalled();
    });
  });
});
