import { Controller, Post, Get, Body, Req, HttpCode, UnauthorizedException } from '@nestjs/common';
import { YCloudProviderService } from './ycloud-provider.service';
import { WhatsappService } from './whatsapp.service';
import { SendInvoiceWhatsappDto } from './dto/send-whatsapp.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import type { AuthUser } from '../auth/types';

@Controller('whatsapp')
export class WhatsappController {
  constructor(private svc: WhatsappService, private ycloud: YCloudProviderService) {}

  @Post('send')
  send(@CurrentUser() u: AuthUser, @Body() dto: SendInvoiceWhatsappDto) {
    return this.svc.sendInvoice(u.tenantId, dto);
  }

  @Get('templates')
  templates() { return this.svc.listTemplates(); }

  @Public()
  @Post('status')
  @HttpCode(200)
  async status(@Req() req: any) {
    // Ruta pública: solo se atiende si lleva la firma de YCloud.
    if (!(await this.ycloud.verifyWebhook(req.rawBody, req.headers?.['ycloud-signature']))) throw new UnauthorizedException('Firma no válida');
    return this.svc.handleStatusCallback(req.body);
  }
}
