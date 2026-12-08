import { Controller, Get, Post, Put, Body, Param, Query, Req, Res, Headers, UseGuards } from '@nestjs/common';
import { AdminKeyGuard } from './admin-key.guard';
import { InstancesService } from './instances.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';

@Controller()
export class InstancesController {
  constructor(
    private inst: InstancesService,
    private subs: SubscriptionsService,
  ) {}

  // ── Super-admin endpoints ──────────────────────────────────
  @Get('api/admin/instances')
  @UseGuards(AdminKeyGuard)
  list(@Query() q: any) { return this.inst.list(q); }

  @Get('api/admin/instances/stats')
  @UseGuards(AdminKeyGuard)
  stats() { return this.inst.getStats(); }

  @Get('api/admin/instances/:id')
  @UseGuards(AdminKeyGuard)
  get(@Param('id') id: string) { return this.inst.get(id); }

  @Post('api/admin/instances')
  @UseGuards(AdminKeyGuard)
  create(@Body() dto: any) { return this.inst.create(dto); }

  @Put('api/admin/instances/:id')
  @UseGuards(AdminKeyGuard)
  update(@Param('id') id: string, @Body() dto: any) { return this.inst.update(id, dto); }

  @Post('api/admin/instances/:id/renew')
  @UseGuards(AdminKeyGuard)
  renew(@Param('id') id: string, @Body() body: { months?: number }) {
    return this.inst.forceRenewLicense(id, body.months ?? 1);
  }

  @Post('api/admin/instances/:id/suspend')
  @UseGuards(AdminKeyGuard)
  suspend(@Param('id') id: string) { return this.inst.forceSuspend(id); }

  // ── Provisioning (llamado al crear nueva instancia de cliente) ─
  @Post('api/provision')
  @UseGuards(AdminKeyGuard)
  provision(@Body() body: { instance_id: string; email: string; name: string }) {
    return this.subs.createSubscription(body.instance_id, body.email, body.name);
  }

  // ── Webhook Stripe (suscripciones de Ignacio) ──────────────
  @Post('webhooks/stripe')
  async stripeWebhook(@Req() req: any, @Res() res: any, @Headers('stripe-signature') sig: string) {
    res.sendStatus(200);
    try {
      await this.subs.handleStripeEvent(req.rawBody ?? Buffer.from(JSON.stringify(req.body)), sig);
    } catch {}
  }
}
