import { Controller, Get, Post, Put, Delete, Body, Param, Query, HttpCode, Req, UnauthorizedException } from '@nestjs/common';

import { InvoicesService } from './invoices.service';
import { PdfService } from '../pdf/pdf.service';
import { CreateInvoiceDto, UpdateInvoiceDto, UpdateInvoiceStatusDto } from './dto/invoice.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole, type AuthUser } from '../auth/types';

/** Emitir, rectificar, anular y borrar facturas: solo quien lleva la facturación. */
const BILLING = [UserRole.ADMIN, UserRole.USER] as const;

@Controller('invoices')
export class InvoicesController {
  constructor(
    private svc: InvoicesService,
    private pdf: PdfService,
  ) {}

  @Get()           list(@CurrentUser() u: AuthUser, @Query() q: any)                               { return this.svc.list(u.tenantId, q); }
  @Get(':id')      get(@CurrentUser() u: AuthUser, @Param('id') id: string)                        { return this.svc.get(u.tenantId, id); }
  @Post()          create(@CurrentUser() u: AuthUser, @Body() dto: CreateInvoiceDto)                { return this.svc.create(u.tenantId, dto); }
  @Put(':id')      update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateInvoiceDto) { return this.svc.update(u.tenantId, id, dto); }
  @Put(':id/status') @Roles(...BILLING) status(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateInvoiceStatusDto) { return this.svc.updateStatus(u.tenantId, id, dto); }
  @Post(':id/convert')      @Roles(...BILLING) convert(@CurrentUser() u: AuthUser, @Param('id') id: string)     { return this.svc.convertToInvoice(u.tenantId, id); }
  @Post(':id/credit-note')  @Roles(...BILLING) creditNote(@CurrentUser() u: AuthUser, @Param('id') id: string)  { return this.svc.createCreditNote(u.tenantId, id); }
  @Delete(':id') @HttpCode(204) @Roles(...BILLING) remove(@CurrentUser() u: AuthUser, @Param('id') id: string)        { return this.svc.remove(u.tenantId, id); }

  @Get(':id/pdf')
  async getPdf(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const url = await this.svc.generatePdf(u.tenantId, id, this.pdf);
    return { url };
  }
}
