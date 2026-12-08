import { loadBusiness } from '../../common/business-profile';
import { Controller, Get, Post, Put, Delete, Body, Param, Query, Req, BadRequestException, UnauthorizedException, HttpCode, Logger } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import { WhatsappInboxService } from './whatsapp-inbox.service';
import { CampaignsService } from './campaigns.service';
import { YCloudProviderService } from './ycloud-provider.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import type { AuthUser } from '../auth/types';

@Controller('whatsapp-inbox')
export class WhatsappInboxController {
  private readonly hookLog = new Logger('WhatsappWebhook');
  constructor(private readonly svc: WhatsappInboxService, private readonly campaigns: CampaignsService, private readonly ycloud: YCloudProviderService) {}

  /* ── Conversaciones ─────────────────────────────────────── */
  @Get('conversations')
  listConversations(@CurrentUser() u: AuthUser) {
    return this.svc.listConversations(u.tenantId);
  }

  @Post('conversations')
  startConversation(
    @CurrentUser() u: AuthUser,
    @Body() body: { phone: string; client_id?: string },
  ) {
    return this.svc.getOrCreateConversation(u.tenantId, body.phone, body.client_id);
  }

  /** Campañas en las que está esta conversación y aún no ha cerrado (para el botón «Ha cerrado» de la ficha). */
  @Get('conversations/:id/campaigns')
  conversationCampaigns(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.campaigns.pendingForConversation(u.tenantId, id);
  }

  /** «Ha cerrado»: marca desde la ficha del chat que la persona ha cumplido el objetivo de la campaña. */
  @Put('conversations/:id/closed')
  conversationClosed(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: { contact_id?: string; value?: number | string | null }) {
    return this.campaigns.closeFromConversation(u.tenantId, id, body?.contact_id, body?.value);
  }

  @Put('conversations/:id/link-client')
  linkClient(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() body: { client_id: string },
  ) {
    return this.svc.linkClient(u.tenantId, id, body.client_id);
  }

  @Post('conversations/:id/convert-to-client')
  convertToClient(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() body: { name: string; email: string; company?: string; city?: string; address?: string; notes?: string; pipeline?: string },
  ) {
    return this.svc.convertToClient(u.tenantId, id, body);
  }

  /** Pipelines comerciales entre los que se elige al convertir en cliente. */
  @Get('pipelines')
  async pipelines(@CurrentUser() u: AuthUser) { return (await loadBusiness((this.svc as any).sb, u.tenantId)).pipelines; }

  /** Corrige a mano los datos captados del contacto (ficha lateral de la conversación). */
  @Put('conversations/:id/contact-data')
  async updateContactData(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) {
    try { return await this.svc.updateContactData(u.tenantId, id, body ?? {}); }
    catch (e: any) { throw new BadRequestException(e.message); }
  }

  /* ── Mensajes ───────────────────────────────────────────── */
  @Get('conversations/:id/messages')
  getMessages(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.getMessages(u.tenantId, id);
  }

  @Post('conversations/:id/send-text')
  sendText(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() body: { text: string },
  ) {
    return this.svc.sendText(u.tenantId, id, body.text);
  }

  @Post('conversations/:id/send-template')
  sendTemplate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() body: { template_name: string; params?: string[] },
  ) {
    return this.svc.sendTemplate(u.tenantId, id, body.template_name, body.params ?? []);
  }

  @Post('conversations/:id/send-media')
  sendMedia(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() body: { type: 'image' | 'audio' | 'document'; media_url: string; caption?: string },
  ) {
    return this.svc.sendMedia(u.tenantId, id, body.type, body.media_url, body.caption);
  }

  /** Llamada telefónica pendiente ya hecha: deja de salir en el Dashboard. */
  @Put('conversations/:id/call-done')
  callDone(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.markCallDone(u.tenantId, id);
  }

  /** Elimina una conversación y sus mensajes (para dejar en la bandeja solo las que siguen vivas). */
  @Delete('conversations/:id') @Roles(UserRole.ADMIN)
  removeConversation(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.deleteConversation(u.tenantId, id);
  }

  @Put('conversations/:id/ai-agent')
  toggleAiAgent(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() body: { enabled: boolean },
  ) {
    return this.svc.toggleAiAgent(u.tenantId, id, body.enabled);
  }

  /* ── Templates ──────────────────────────────────────────── */
  @Get('templates')
  listTemplates() {
    return this.svc.listTemplates();
  }

  @Post('templates')
  @Roles(UserRole.ADMIN)
  createTemplate(
    @Body() body: { name: string; category: string; language?: string; components: any[] },
  ) {
    return this.svc.createTemplate({
      name: body.name,
      category: body.category,
      language: body.language ?? 'es_ES',
      components: body.components,
    });
  }

  @Delete('templates/:name')
  @Roles(UserRole.ADMIN)
  deleteTemplate(@Param('name') name: string) {
    return this.svc.deleteTemplate(name);
  }

  /* ── Webhook entrante (YCloud → factuIGN) ──────────────── */
  // Rutas públicas: lo único que las protege es la firma de YCloud, que se comprueba antes de leer nada.
  private async fromYCloud(req: any): Promise<void> {
    if (await this.ycloud.verifyWebhook(req.rawBody, req.headers?.['ycloud-signature'])) return;
    this.hookLog.warn(`Aviso de WhatsApp rechazado: firma de YCloud no válida (punto ${String(req.headers?.['x-webhook-endpoint-id'] ?? 'desconocido').slice(0, 40)})`);
    throw new UnauthorizedException('Firma no válida');
  }

  @Public()
  @Post('webhook/incoming')
  @HttpCode(200)
  async handleIncoming(@Req() req: any) {
    await this.fromYCloud(req);
    return this.svc.handleIncoming(req.body);
  }

  @Public()
  @Post('webhook/status')
  @HttpCode(200)
  async handleStatus(@Req() req: any) {
    await this.fromYCloud(req);
    return this.svc.handleStatusUpdate(req.body);
  }
}
