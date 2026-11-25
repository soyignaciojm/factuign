import { Controller, Get, Post, Body, Param, Query, HttpCode, HttpStatus } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { CreatePaymentIntentDto } from './dto/payment.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

@Controller('payments')
export class PaymentsController {
  constructor(private svc: PaymentsService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: any) {
    return this.svc.listTransactions(u.tenantId, q);
  }

  @Get('balance')
  balance() { return this.svc.getBalance(); }

  @Get('ledger')
  ledger(@CurrentUser() u: AuthUser) { return this.svc.getLedger(u.tenantId); }

  @Post('intent')
  createIntent(@CurrentUser() u: AuthUser, @Body() dto: CreatePaymentIntentDto) {
    return this.svc.createPaymentIntent(u.tenantId, dto.invoice_id);
  }

  @Post('verify/:invoiceId')
  @HttpCode(HttpStatus.OK)
  verifyPayment(@CurrentUser() u: AuthUser, @Param('invoiceId') invoiceId: string) {
    return this.svc.verifyPayment(u.tenantId, invoiceId);
  }
}
