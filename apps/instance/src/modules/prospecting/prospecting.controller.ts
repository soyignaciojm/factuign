import { Controller, Get, Post, Put, Delete, Body, Param, Query, Req, Res, Header, VERSION_NEUTRAL } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { SequenceService } from './sequence.service';
import { ProspectingService } from './prospecting.service';
import { ProspectingAssistantService } from './assistant.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';

/** Prospección de negocios. Todo, también la lectura, es solo del administrador. */
@Controller('prospecting')
@Roles(UserRole.ADMIN)
export class ProspectingController {
  constructor(private readonly svc: ProspectingService, private readonly seq: SequenceService, private readonly assistantSvc: ProspectingAssistantService) {}

  /** La pantalla la usa para saber si enseña el menú: a quien no es administrador le responde 403. */
  @Get('access')
  async access() { return { ...(await this.svc.access()), sequences: await this.seq.isReady() }; }

  @Post('apify-token')
  saveToken(@Body() body: any) { return this.svc.saveToken(body?.token); }

  @Get('campaigns')
  campaigns(@CurrentUser() u: AuthUser) { return this.svc.listCampaigns(u.tenantId); }

  /** De los negocios encontrados a los clientes, por búsqueda y por campaña, con el coste de cada paso. */
  @Get('funnel')
  funnel(@CurrentUser() u: AuthUser) { return this.svc.funnel(u.tenantId); }

  @Post('campaigns')
  create(@CurrentUser() u: AuthUser, @Body() body: any) { return this.svc.createCampaign(u.tenantId, body ?? {}); }

  @Post('campaigns/:id/run')
  run(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.startRun(u.tenantId, id); }

  @Delete('campaigns/:id')
  removeCampaign(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.deleteCampaign(u.tenantId, id); }

  @Get('leads')
  leads(@CurrentUser() u: AuthUser, @Query('campaign_id') campaign_id?: string, @Query('stage') stage?: string, @Query('search') search?: string) {
    return this.svc.listLeads(u.tenantId, { campaign_id, stage, search });
  }

  @Get('route')
  route(@CurrentUser() u: AuthUser, @Query('campaign_id') campaign_id?: string) { return this.svc.route(u.tenantId, campaign_id); }

  @Put('leads/:id')
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.svc.updateLead(u.tenantId, id, body ?? {}, u.email ?? ''); }

  @Post('leads/:id/appointment')
  appointment(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.svc.setAppointment(u.tenantId, id, body ?? {}, u.email ?? ''); }

  @Delete('leads/:id')
  removeLead(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.deleteLead(u.tenantId, id); }

  /* ── Asistente de campañas: pregunta, analiza, redacta y guarda sin enviar ── */

  @Post('assistant')
  assistant(@CurrentUser() u: AuthUser, @Body() body: any) { return this.assistantSvc.start(u.tenantId, body ?? {}, u.email ?? ''); }

  @Get('assistant/:job')
  assistantJob(@CurrentUser() u: AuthUser, @Param('job') job: string) { return this.assistantSvc.poll(u.tenantId, job); }

  /* ── Campañas de correo (secuencias de mensajes) ── */

  @Get('sequences')
  sequences(@CurrentUser() u: AuthUser) { return this.seq.list(u.tenantId); }

  @Post('sequences')
  createSequence(@CurrentUser() u: AuthUser, @Body() body: any) { return this.seq.create(u.tenantId, body ?? {}); }

  @Get('sequences/:id')
  sequence(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.seq.get(u.tenantId, id); }

  @Put('sequences/:id')
  saveSequence(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.seq.save(u.tenantId, id, body ?? {}); }

  @Delete('sequences/:id')
  removeSequence(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.seq.remove(u.tenantId, id); }

  @Post('sequences/:id/pause')
  pauseSequence(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.seq.pause(u.tenantId, id, body?.paused !== false); }

  /** Sin `confirm` solo enseña a quién iría y los textos; con `confirm` los mete. */
  @Post('sequences/:id/enroll')
  enroll(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.seq.enroll(u.tenantId, id, { ids: body?.ids, stage: body?.stage, campaign_id: body?.campaign_id, confirm: body?.confirm === true }, u.email ?? '');
  }

  @Post('leads/:id/sequence/stop')
  stopSequence(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.seq.stop(u.tenantId, id); }

  /** «No era una respuesta»: el negocio vuelve a la campaña por donde iba. */
  @Post('leads/:id/sequence/resume')
  resumeSequence(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.seq.resumeLead(u.tenantId, id, u.email ?? ''); }

  @Post('leads/:id/wa-consent')
  waConsent(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.seq.setWaConsent(u.tenantId, id, body?.on !== false, u.email ?? ''); }
}

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const page = (title: string, body: string) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1f2937">
<div style="max-width:420px;margin:24px;padding:32px 28px;background:#fff;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.08);text-align:center">${body}</div></body></html>`;

/**
 * Enlaces que van dentro de los correos de prospección: clic, apertura y baja. Públicos; la llave es un código
 * aleatorio por negocio. La baja pide confirmación en pantalla: los filtros de correo abren los enlaces solos.
 */
@Controller({ path: 'api/p', version: VERSION_NEUTRAL })
@Public()
export class ProspectingPublicController {
  constructor(private readonly seq: SequenceService) {}

  @Get('c/:token')
  async click(@Param('token') token: string, @Req() req: Request, @Res() res: Response) {
    const url = await this.seq.click(token, String(req.headers['user-agent'] ?? '')).catch(() => null);
    if (!url) return res.status(404).send(page('Enlace no disponible', '<p style="margin:0">Este enlace ya no está disponible.</p>'));
    return res.redirect(302, url);
  }

  @Get('o/:file')
  async open(@Param('file') file: string, @Req() req: Request, @Res() res: Response) {
    await this.seq.open(String(file).replace(/\.gif$/i, ''), String(req.headers['user-agent'] ?? '')).catch(() => undefined);
    res.setHeader('Content-Type', 'image/gif');
    res.setHeader('Cache-Control', 'no-store, private');
    return res.end(GIF);
  }

  @Get('baja/:token')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async unsubPage(@Param('token') token: string) {
    const info = await this.seq.unsubInfo(token).catch(() => null);
    if (!info) return page('Enlace no disponible', '<p style="margin:0">Este enlace ya no está disponible.</p>');
    if (info.done) return page('Hecho', '<h1 style="margin:0 0 10px;font-size:20px">Hecho</h1><p style="margin:0;color:#6b7280">No volveremos a escribirte.</p>');
    return page('Dejar de recibir correos', `<h1 style="margin:0 0 10px;font-size:20px">¿Dejar de recibir correos?</h1>
<p style="margin:0 0 22px;color:#6b7280">${esc(info.name)} no recibirá más correos nuestros.</p>
<form method="post"><input type="hidden" name="ok" value="1"><button type="submit" style="border:0;border-radius:10px;background:#111827;color:#fff;font-size:15px;font-weight:600;padding:12px 22px;cursor:pointer">Sí, no me escribáis más</button></form>`);
  }

  /** La pulsa la persona en la página, o el programa de correo con su botón «darse de baja» (envío directo). */
  @Post('baja/:token')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async unsub(@Param('token') token: string) {
    const ok = await this.seq.unsubscribe(token).catch(() => false);
    return ok
      ? page('Hecho', '<h1 style="margin:0 0 10px;font-size:20px">Hecho</h1><p style="margin:0;color:#6b7280">No volveremos a escribirte.</p>')
      : page('Enlace no disponible', '<p style="margin:0">Este enlace ya no está disponible.</p>');
  }
}
