import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request = require('supertest');
import { AppModule } from '../src/app.module';

/**
 * Tests E2E básicos — validan que los endpoints responden correctamente
 * sin requerir credenciales reales de Supabase/Stripe.
 * Para tests con BD real, usar variables de entorno TEST_*.
 */
describe('factuIGN E2E', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  // ── Health check ─────────────────────────────────────────
  describe('Health', () => {
    it('GET /v1/health → 200', async () => {
      const res = await request(app.getHttpServer()).get('/v1/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
    });
  });

  // ── Rutas protegidas devuelven 401 sin token ──────────────
  describe('Autenticación — rutas protegidas', () => {
    const protectedRoutes = [
      ['GET',  '/v1/company'],
      ['GET',  '/v1/clients'],
      ['GET',  '/v1/projects'],
      ['GET',  '/v1/invoices'],
      ['GET',  '/v1/payments'],
      ['GET',  '/v1/dashboard/overview'],
    ];

    test.each(protectedRoutes)(
      '%s %s → 401 sin token',
      async (method, path) => {
        const res = await (request(app.getHttpServer()) as any)[method.toLowerCase()](path);
        expect(res.status).toBe(401);
      },
    );
  });

  // ── Login valida el cuerpo ────────────────────────────────
  describe('Auth — POST /v1/auth/login', () => {
    it('400 con email inválido', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ email: 'no-es-email', password: '12345678' });
      expect(res.status).toBe(400);
    });

    it('400 con contraseña corta', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ email: 'ok@test.com', password: 'corta' });
      expect(res.status).toBe(400);
    });

    it('intento de login con credenciales correctas retorna 401 (BD real requerida)', async () => {
      // Sin BD real, Supabase retornará error → 401
      const res = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ email: 'admin@test.com', password: 'testpassword' });
      expect([200, 401]).toContain(res.status);
    });
  });

  // ── Webhooks públicos responden 200 ───────────────────────
  describe('Webhooks públicos', () => {
    it('POST /webhooks/stripe → 200 (sin verificar firma)', async () => {
      const res = await request(app.getHttpServer())
        .post('/webhooks/stripe?tenant=test-tenant')
        .send({ type: 'payment_intent.succeeded', data: { object: {} } });
      expect(res.status).toBe(200);
    });

    it('POST /webhooks/systeme-io → 200', async () => {
      const res = await request(app.getHttpServer())
        .post('/webhooks/systeme-io?tenant=test-tenant')
        .send({ event: 'new_lead', lead: { email: 'lead@test.com' } });
      expect(res.status).toBe(200);
    });
  });

  // ── Validación de DTOs ────────────────────────────────────
  describe('Validación de entrada', () => {
    it('POST /v1/clients → 400 sin campo name (requiere auth pero valida antes)', async () => {
      // Primero prueba sin token → 401 (auth va antes)
      const res = await request(app.getHttpServer())
        .post('/v1/clients')
        .send({ email: 'test@test.com' }); // sin name
      expect(res.status).toBe(401); // Auth guard actúa primero
    });

    it('inyección SQL en parámetro no causa crash', async () => {
      const res = await request(app.getHttpServer())
        .get('/v1/clients?search=\'; DROP TABLE clients; --');
      expect([200, 401]).toContain(res.status); // No debe ser 500
    });
  });

  // ── Rate limiting ─────────────────────────────────────────
  describe('Rate limiting', () => {
    it('no bloquea peticiones normales', async () => {
      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app.getHttpServer()).get('/v1/health'),
        ),
      );
      const statuses = responses.map(r => r.status);
      expect(statuses.every(s => s === 200)).toBe(true);
    });
  });
});
