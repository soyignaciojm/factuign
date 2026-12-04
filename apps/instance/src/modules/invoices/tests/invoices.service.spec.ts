import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvoicesService } from '../invoices.service';
import { SupabaseService } from '../../../common/supabase.service';
import { SUPABASE_ADMIN } from '../../../config/supabase.provider';
import { NotificationsService } from '../../notifications/notifications.service';

// ── Mocks ────────────────────────────────────────────────────
const mockSupabaseService = {
  findOne: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
  paginate: jest.fn(),
};

const mockClient = {
  rpc: jest.fn(),
  from: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(),
  single: jest.fn(),
  update: jest.fn().mockReturnThis(),
};

// Los correos no se envían en las pruebas.
const mockNotifications = {
  sendInvoiceEmail: jest.fn().mockResolvedValue(true),
  sendQuoteEmail: jest.fn().mockResolvedValue(true),
};

const TENANT_ID = 'tenant-uuid-001';
const CLIENT_ID = 'client-uuid-001';

describe('InvoicesService', () => {
  let service: InvoicesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InvoicesService,
        { provide: SupabaseService,  useValue: mockSupabaseService },
        { provide: SUPABASE_ADMIN,   useValue: mockClient },
        { provide: ConfigService,    useValue: { get: jest.fn() } },
        { provide: NotificationsService, useValue: mockNotifications },
      ],
    }).compile();

    service = module.get<InvoicesService>(InvoicesService);
    jest.clearAllMocks();
  });

  // ── calcTotals (private — testamos via create) ────────────
  describe('calcTotals (internal)', () => {
    it('calcula correctamente subtotal, IVA y total', async () => {
      // Preparar mocks para create
      mockClient.rpc.mockResolvedValue({ data: 1, error: null });
      mockClient.single.mockResolvedValue({ data: { invoice_prefix: 'FAC', quote_prefix: 'PRE' }, error: null });
      mockSupabaseService.create.mockResolvedValue({
        id: 'inv-1', invoice_number: 'FAC-2026-0001',
        subtotal: 1000, tax_amount: 210, total: 1210,
      });

      const dto = {
        client_id: CLIENT_ID,
        type: 'invoice' as const,
        items: [{ description: 'Servicio A', quantity: 2, unit_price: 500 }],
        tax_rate: 21,
        discount_amount: 0,
      };

      const result = await service.create(TENANT_ID, dto);
      const createCall = mockSupabaseService.create.mock.calls[0][1];

      expect(createCall.subtotal).toBe(1000);
      expect(createCall.tax_amount).toBe(210);
      expect(createCall.total).toBe(1210);
    });

    it('aplica descuento correctamente', async () => {
      mockClient.rpc.mockResolvedValue({ data: 1, error: null });
      mockClient.single.mockResolvedValue({ data: { invoice_prefix: 'FAC', quote_prefix: 'PRE' }, error: null });
      mockSupabaseService.create.mockResolvedValue({ id: 'inv-2' });

      await service.create(TENANT_ID, {
        client_id: CLIENT_ID,
        type: 'invoice',
        items: [{ description: 'Item', quantity: 1, unit_price: 1000 }],
        tax_rate: 21,
        discount_amount: 100,
      });

      const createCall = mockSupabaseService.create.mock.calls[0][1];
      expect(createCall.total).toBe(+(1000 + 210 - 100).toFixed(2)); // 1110
    });

    it('nunca genera total negativo', async () => {
      mockClient.rpc.mockResolvedValue({ data: 1, error: null });
      mockClient.single.mockResolvedValue({ data: { invoice_prefix: 'FAC', quote_prefix: 'PRE' }, error: null });
      mockSupabaseService.create.mockResolvedValue({ id: 'inv-3' });

      await service.create(TENANT_ID, {
        client_id: CLIENT_ID,
        type: 'invoice',
        items: [{ description: 'Item', quantity: 1, unit_price: 100 }],
        tax_rate: 21,
        discount_amount: 999, // mayor que el total
      });

      const createCall = mockSupabaseService.create.mock.calls[0][1];
      expect(createCall.total).toBe(0);
    });

    it('una rectificativa (líneas en negativo) conserva su total negativo', async () => {
      mockClient.rpc.mockResolvedValue({ data: 1, error: null });
      mockClient.single.mockResolvedValue({ data: { invoice_prefix: 'FAC', quote_prefix: 'PRE' }, error: null });
      mockSupabaseService.create.mockResolvedValue({ id: 'inv-r' });

      await service.create(TENANT_ID, {
        client_id: CLIENT_ID,
        type: 'invoice',
        items: [{ description: 'Rectificación', quantity: 1, unit_price: -100 }],
        tax_rate: 21,
        discount_amount: 0,
      });

      const createCall = mockSupabaseService.create.mock.calls[0][1];
      expect(createCall.subtotal).toBe(-100);
      expect(createCall.total).toBe(-121);
    });
  });

  // ── nextNumber ────────────────────────────────────────────
  describe('nextNumber (numeración atómica)', () => {
    it('genera número de factura con formato correcto FAC-YYYY-####', async () => {
      const year = new Date().getFullYear();
      mockClient.rpc.mockResolvedValue({ data: 5, error: null });
      mockClient.single.mockResolvedValue({ data: { invoice_prefix: 'FAC', quote_prefix: 'PRE' }, error: null });
      mockSupabaseService.create.mockResolvedValue({ id: 'inv-4' });

      await service.create(TENANT_ID, {
        client_id: CLIENT_ID, type: 'invoice',
        items: [{ description: 'X', quantity: 1, unit_price: 100 }],
      });

      const createCall = mockSupabaseService.create.mock.calls[0][1];
      expect(createCall.invoice_number).toBe(`FAC-${year}-0005`);
    });

    it('genera número de presupuesto con prefijo PRE', async () => {
      const year = new Date().getFullYear();
      mockClient.rpc.mockResolvedValue({ data: 1, error: null });
      mockClient.single.mockResolvedValue({ data: { invoice_prefix: 'FAC', quote_prefix: 'PRE' }, error: null });
      mockSupabaseService.create.mockResolvedValue({ id: 'inv-5' });

      await service.create(TENANT_ID, {
        client_id: CLIENT_ID, type: 'quote',
        items: [{ description: 'X', quantity: 1, unit_price: 100 }],
      });

      const createCall = mockSupabaseService.create.mock.calls[0][1];
      expect(createCall.invoice_number).toBe(`PRE-${year}-0001`);
    });

    it('lanza error si la secuencia falla', async () => {
      mockClient.rpc.mockResolvedValue({ data: null, error: { message: 'DB error' } });
      mockClient.single.mockResolvedValue({ data: { invoice_prefix: 'FAC', quote_prefix: 'PRE' }, error: null });

      await expect(service.create(TENANT_ID, {
        client_id: CLIENT_ID, type: 'invoice',
        items: [{ description: 'X', quantity: 1, unit_price: 100 }],
      })).rejects.toThrow(BadRequestException);
    });
  });

  // ── convertToInvoice ──────────────────────────────────────
  describe('convertToInvoice', () => {
    it('convierte presupuesto en factura correctamente', async () => {
      const quote = {
        id: 'quote-1', type: 'quote', status: 'sent',
        client_id: CLIENT_ID, tenant_id: TENANT_ID,
        items: [], subtotal: 500, tax_rate: 21, tax_amount: 105, total: 605,
        invoice_number: 'PRE-2026-0001',
      };
      mockSupabaseService.findOne.mockResolvedValue(quote);
      mockClient.rpc.mockResolvedValue({ data: 1, error: null });
      mockClient.single.mockResolvedValue({ data: { invoice_prefix: 'FAC', quote_prefix: 'PRE' }, error: null });
      mockSupabaseService.create.mockResolvedValue({ id: 'inv-new', type: 'invoice' });

      await service.convertToInvoice(TENANT_ID, 'quote-1');

      const createCall = mockSupabaseService.create.mock.calls[0][1];
      expect(createCall.type).toBe('invoice');
      expect(createCall.converted_from_id).toBe('quote-1');
      expect(createCall.status).toBe('draft');
    });

    it('rechaza convertir una factura (no es presupuesto)', async () => {
      mockSupabaseService.findOne.mockResolvedValue({ type: 'invoice' });

      await expect(service.convertToInvoice(TENANT_ID, 'inv-1'))
        .rejects.toThrow(BadRequestException);
    });
  });

  // ── updateStatus ──────────────────────────────────────────
  describe('updateStatus', () => {
    it('añade paid_at cuando se marca como pagado', async () => {
      mockSupabaseService.update.mockResolvedValue({ id: 'inv-1', status: 'paid' });

      await service.updateStatus(TENANT_ID, 'inv-1', { status: 'paid' });

      const updateCall = mockSupabaseService.update.mock.calls[0][3];
      expect(updateCall.status).toBe('paid');
      expect(updateCall.paid_at).toBeDefined();
      expect(new Date(updateCall.paid_at).getTime()).toBeGreaterThan(0);
    });

    it('añade sent_at cuando se marca como enviado', async () => {
      mockSupabaseService.update.mockResolvedValue({ id: 'inv-1', status: 'sent' });

      await service.updateStatus(TENANT_ID, 'inv-1', { status: 'sent' });

      const updateCall = mockSupabaseService.update.mock.calls[0][3];
      expect(updateCall.sent_at).toBeDefined();
    });
  });
});
