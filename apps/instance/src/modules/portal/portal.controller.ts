import { Controller, Get, Post, Param, Req, HttpCode, HttpStatus } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { safeIp } from '../../common/html.util';
import { PortalService } from './portal.service';
import { Public } from '../auth/decorators/public.decorator';

@Controller('portal')
export class PortalController {
  constructor(private svc: PortalService) {}

  // ── Portal por factura individual ─────────────────────────────────────────
  @Get('i/:invoiceId')
  @Public()
  getInvoice(@Param('invoiceId') id: string) {
    return this.svc.getPublicInvoice(id);
  }

  @Post('i/:invoiceId/pay')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 2, ttl: 1000 }, medium: { limit: 10, ttl: 60000 } })
  payInvoice(@Param('invoiceId') id: string) {
    return this.svc.createPortalPaymentIntent(id);
  }

  @Get('i/:invoiceId/status')
  @Public()
  invoiceStatus(@Param('invoiceId') id: string) {
    return this.svc.getPaymentStatus(id);
  }

  // ── Portal del cliente (todas sus facturas) ───────────────────────────────
  @Get('c/:clientId')
  @Public()
  getClientPortal(@Param('clientId') clientId: string) {
    return this.svc.getClientPortal(clientId);
  }

  @Get('c/:clientId/invoice/:invoiceId')
  @Public()
  getClientInvoice(@Param('clientId') clientId: string, @Param('invoiceId') invoiceId: string) {
    return this.svc.getClientInvoice(clientId, invoiceId);
  }

  @Get('c/:clientId/invoice/:invoiceId/pdf')
  // Cada PDF arranca un navegador en el servidor: pocas veces por minuto y por visitante.
  @Throttle({ short: { limit: 2, ttl: 1000 }, medium: { limit: 12, ttl: 60000 } })
  @Public()
  getClientInvoicePdf(@Param('clientId') clientId: string, @Param('invoiceId') invoiceId: string) {
    return this.svc.getInvoicePdfUrl(clientId, invoiceId);
  }

  @Post('c/:clientId/invoice/:invoiceId/pay')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 2, ttl: 1000 }, medium: { limit: 10, ttl: 60000 } })
  payClientInvoice(@Param('clientId') clientId: string, @Param('invoiceId') invoiceId: string) {
    return this.svc.createPortalPaymentIntent(invoiceId, clientId);
  }

  // ── Portal de presupuestos ─────────────────────────────────────────────────

  @Get('c/:clientId/quotes')
  @Public()
  getClientQuotes(@Param('clientId') clientId: string) {
    return this.svc.getClientQuotes(clientId);
  }

  @Get('c/:clientId/quote/:quoteId')
  @Public()
  getClientQuote(@Param('clientId') clientId: string, @Param('quoteId') quoteId: string) {
    return this.svc.getClientQuote(clientId, quoteId);
  }

  @Get('c/:clientId/quote/:quoteId/pdf')
  // Cada PDF arranca un navegador en el servidor: pocas veces por minuto y por visitante.
  @Throttle({ short: { limit: 2, ttl: 1000 }, medium: { limit: 12, ttl: 60000 } })
  @Public()
  getQuotePdf(@Param('clientId') clientId: string, @Param('quoteId') quoteId: string) {
    return this.svc.getQuotePdfUrl(clientId, quoteId);
  }

  @Get('c/:clientId/quote/:quoteId/report-pdf')
  // Cada PDF arranca un navegador en el servidor: pocas veces por minuto y por visitante.
  @Throttle({ short: { limit: 2, ttl: 1000 }, medium: { limit: 12, ttl: 60000 } })
  @Public()
  getQuoteReportPdf(@Param('clientId') clientId: string, @Param('quoteId') quoteId: string) {
    return this.svc.getQuoteReportPdf(clientId, quoteId);
  }

  @Post('c/:clientId/quote/:quoteId/accept')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 2, ttl: 1000 }, medium: { limit: 10, ttl: 60000 } })
  acceptQuote(@Req() req: any, @Param('clientId') clientId: string, @Param('quoteId') quoteId: string) {
    // La IP queda como prueba de la aceptación. `req.ip` es la del visitante: con «trust proxy» (main.ts) solo
    // cuenta lo que añaden nuestros proxies, no lo que escriba en X-Forwarded-For quien hace la petición.
    const ip = safeIp(String(req.ip ?? '').replace(/^::ffff:/, '')) || safeIp(req.headers['x-real-ip']) || 'desconocida';
    return this.svc.acceptQuote(clientId, quoteId, ip);
  }
}
