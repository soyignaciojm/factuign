import { Controller, Get, Post, Put, Delete, Body, Param, Query, HttpCode, Req, UnauthorizedException } from '@nestjs/common';

import { InvoicesService } from './invoices.service';
import { PdfService } from '../pdf/pdf.service';
import { CreateInvoiceDto, UpdateInvoiceDto, UpdateInvoiceStatusDto } from './dto/invoice.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import type { AuthUser } from '../auth/types';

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
  @Put(':id/status') status(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateInvoiceStatusDto) { return this.svc.updateStatus(u.tenantId, id, dto, u.role); }
  @Post(':id/convert')      convert(@CurrentUser() u: AuthUser, @Param('id') id: string)     { return this.svc.convertToInvoice(u.tenantId, id); }
  @Post(':id/credit-note')  creditNote(@CurrentUser() u: AuthUser, @Param('id') id: string)  { return this.svc.createCreditNote(u.tenantId, id); }
  @Delete(':id') @HttpCode(204) remove(@CurrentUser() u: AuthUser, @Param('id') id: string)        { return this.svc.remove(u.tenantId, id, u.role); }

  @Get(':id/pdf')
  async getPdf(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const url = await this.svc.generatePdf(u.tenantId, id, this.pdf);
    return { url };
  }
}
