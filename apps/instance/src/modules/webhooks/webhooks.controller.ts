import { Controller, Post, Get, Req, Res, Headers, Query } from '@nestjs/common';
import { WebhooksService } from './webhooks.service';
import { Public } from '../auth/decorators/public.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

@Controller()
export class WebhooksController {
  constructor(private svc: WebhooksService) {}

  /** Stripe webhook — público, firma verificada internamente */
  @Public()
  @Post('webhooks/stripe')
  async stripeWebhook(
    @Req() req: any,
    @Res() res: any,
    @Headers('stripe-signature') sig: string,
    @Query('tenant') tenantId: string,
  ) {
    res.sendStatus(200); // Responder 200 inmediatamente a Stripe
    try {
      const rawBody: Buffer = req.rawBody ?? Buffer.from(JSON.stringify(req.body));
      await this.svc.handleStripe(rawBody, sig, tenantId);
    } catch {}
  }

  @Get('v1/webhooks/logs')
  getLogs(@CurrentUser() u: AuthUser, @Query() q: any) {
    return this.svc.getWebhookLogs(u.tenantId, q);
  }
}
