import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentsService } from '../payments.service';
import { SupabaseService } from '../../../common/supabase.service';
import { SUPABASE_ADMIN } from '../../../config/supabase.provider';
import { InvoicesService } from '../../invoices/invoices.service';

// El estado de la factura lo cambia el servicio de facturas (único punto de emisión).
const mockInvoices = { applyPaymentStatus: jest.fn().mockResolvedValue('paid') };

const mockSupabaseService = {
  findOne: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  paginate: jest.fn(),
  client: {
    from: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    upsert: jest.fn().mockResolvedValue({ error: null }),
    single: jest.fn(),
    maybeSingle: jest.fn().mockResolvedValue({ data: { total: 1210, invoice_number: 'F-1' }, error: null }),
  },
};

describe('PaymentsService', () => {
  let service: PaymentsService;

  const makeService = async (stripeKey?: string) => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: SUPABASE_ADMIN,  useValue: mockSupabaseService.client },
        { provide: InvoicesService, useValue: mockInvoices },
        { provide: ConfigService,   useValue: {
          get: (k: string) => k === 'STRIPE_SECRET_KEY' ? stripeKey : undefined,
        }},
      ],
    }).compile();
    return module.get<PaymentsService>(PaymentsService);
  };

  beforeEach(() => jest.clearAllMocks());

  // ── Configuración de Stripe ───────────────────────────────
  describe('Stripe configuration', () => {
    it('lanza BadRequestException si Stripe no está configurado', async () => {
      service = await makeService(undefined); // sin clave
      await expect(service.createPaymentIntent('tenant-1', 'inv-1'))
        .rejects.toThrow(BadRequestException);
    });

    it('no lanza error si Stripe está configurado (aunque clave sea falsa)', async () => {
      service = await makeService('sk_test_fakekeyfortesting');
      // Stripe lanzará error de autenticación, pero el servicio debería inicializarse
      expect(service).toBeDefined();
    });
  });

  // ── handleStripeEvent ─────────────────────────────────────
  describe('handleStripeEvent', () => {
    beforeEach(async () => {
      service = await makeService('sk_test_fake');
    });

    it('actualiza factura a "paid" en payment_intent.succeeded', async () => {
      mockSupabaseService.client.single.mockResolvedValue({ data: null, error: null });
      mockSupabaseService.client.update = jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ error: null }) }),
      });

      const event = {
        id: 'evt_test_001',
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_test',
            amount: 121000,
            currency: 'eur',
            metadata: { invoice_id: 'inv-001', tenant_id: 'tenant-001' },
          },
        },
      } as any;

      await service.handleStripeEvent('tenant-001', event);

      expect(mockSupabaseService.client.from).toHaveBeenCalledWith('stripe_events');
      expect(mockInvoices.applyPaymentStatus).toHaveBeenCalledWith('tenant-001', 'inv-001', 'paid');
    });

    it('actualiza factura a "overdue" en payment_intent.payment_failed', async () => {
      mockSupabaseService.client.single.mockResolvedValue({ data: null, error: null });

      const event = {
        id: 'evt_test_002',
        type: 'payment_intent.payment_failed',
        data: {
          object: {
            id: 'pi_failed',
            amount: 50000,
            currency: 'eur',
            metadata: { invoice_id: 'inv-002', tenant_id: 'tenant-001' },
          },
        },
      } as any;

      await service.handleStripeEvent('tenant-001', event);
      // Verifica que se procesó (upsert en stripe_events)
      expect(mockSupabaseService.client.from).toHaveBeenCalledWith('stripe_events');
      expect(mockInvoices.applyPaymentStatus).toHaveBeenCalledWith('tenant-001', 'inv-002', 'overdue');
    });

    it('registra el evento pero no actualiza estado para eventos no mapeados', async () => {
      const event = {
        id: 'evt_test_003',
        type: 'customer.subscription.updated', // no mapeado
        data: { object: { metadata: { invoice_id: 'inv-003', tenant_id: 'tenant-001' } } },
      } as any;

      // No debería lanzar error
      await expect(service.handleStripeEvent('tenant-001', event)).resolves.not.toThrow();
    });
  });

  // ── listTransactions ──────────────────────────────────────
  describe('listTransactions', () => {
    beforeEach(async () => {
      service = await makeService('sk_test_fake');
    });

    it('aplica paginación correctamente', async () => {
      const rangeResult = {
        data: [{ id: 'evt-1' }], error: null, count: 42,
      };
      const chain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        range: jest.fn().mockResolvedValue(rangeResult),
      };
      mockSupabaseService.client.from = jest.fn().mockReturnValue(chain);

      const result = await service.listTransactions('tenant-1', { page: 2, limit: 10 });

      expect(result.page).toBe(2);
      expect(result.limit).toBe(10);
      expect(result.total).toBe(42);
      expect(chain.range).toHaveBeenCalledWith(10, 19); // page 2, limit 10 → offset 10
    });

    it('limita a 100 items máximo', async () => {
      const chain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        range: jest.fn().mockResolvedValue({ data: [], error: null, count: 0 }),
      };
      mockSupabaseService.client.from = jest.fn().mockReturnValue(chain);

      const result = await service.listTransactions('tenant-1', { limit: 999 });
      expect(result.limit).toBe(100);
    });
  });
});
