import { Controller, Post, Get, Body, Req } from '@nestjs/common';
import { WhatsappService } from './whatsapp.service';
import { SendInvoiceWhatsappDto } from './dto/send-whatsapp.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import type { AuthUser } from '../auth/types';

@Controller('whatsapp')
export class WhatsappController {
  constructor(private svc: WhatsappService) {}

  @Post('send')
  send(@CurrentUser() u: AuthUser, @Body() dto: SendInvoiceWhatsappDto) {
    return this.svc.sendInvoice(u.tenantId, dto);
  }

  @Get('templates')
  templates() { return this.svc.listTemplates(); }

  @Public()
  @Post('status')
  status(@Req() req: any) { return this.svc.handleStatusCallback(req.body); }
}
