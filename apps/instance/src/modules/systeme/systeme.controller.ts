import { Controller, Post, Req, Res, Headers, Query, BadRequestException } from '@nestjs/common';
import { SystemeService } from './systeme.service';
import { Public } from '../auth/decorators/public.decorator';

@Controller()
export class SystemeController {
  constructor(private svc: SystemeService) {}

  @Public()
  @Post('webhooks/systeme-io')
  async systemeWebhook(
    @Req() req: any,
    @Res() res: any,
    @Headers('x-signature') signature: string,
    @Query('tenant') tenantId: string,
  ) {
    res.sendStatus(200); // Responder rápido

    const rawBody = req.rawBody?.toString() ?? JSON.stringify(req.body);
    const valid = this.svc.verifySignature(rawBody, signature ?? '');
    if (!valid) throw new BadRequestException('Invalid signature');

    await this.svc.handleNewLead(tenantId, req.body);
  }
}
