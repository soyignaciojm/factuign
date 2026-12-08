import { Controller, Post, Req, Res, Headers, Query } from '@nestjs/common';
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
    @Headers('x-webhook-signature') altSignature: string,
    @Query('tenant') tenantId: string,
  ) {
    // Primero se comprueba la firma; solo entonces se da por recibido y se procesa.
    const valid = Buffer.isBuffer(req.rawBody) && this.svc.verifySignature(req.rawBody.toString(), signature ?? altSignature ?? '');
    if (!valid) { res.status(401).json({ error: 'Firma no válida' }); return; }
    res.sendStatus(200);

    await this.svc.handleNewLead(tenantId, req.body);
  }
}
