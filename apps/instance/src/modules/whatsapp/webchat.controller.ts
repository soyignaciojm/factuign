import { Controller, Get, Put, Post, Body, Query, Req, Res, VERSION_NEUTRAL, Inject, ForbiddenException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { SupabaseClient } from '@supabase/supabase-js';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { WebchatService } from './webchat.service';
import { widgetScript } from './webchat-widget';

const PHOTO_FILE = join(process.cwd(), 'whatsapp-links-photo.jpg');
const appUrl = () => (process.env.APP_URL ?? '').replace(/\/$/, '');

/* ── Gestión (Configuración → Chat de la web) ───────────────── */
@Controller('webchat')
export class WebchatAdminController {
  constructor(private readonly svc: WebchatService, @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient) {}

  @Get('settings')
  async get() {
    const { data: tenant } = await this.sb.from('tenants').select('primary_color').limit(1).maybeSingle();
    return { config: this.svc.getConfig(), brand_color: (tenant as any)?.primary_color || '#62378e', snippet: `<script src="${appUrl()}/webchat/widget.js" async></script>`, demo: `${appUrl()}/webchat/demo` };
  }

  @Put('settings') @Roles(UserRole.ADMIN)
  save(@Body() body: any) { return { config: this.svc.saveConfig(body ?? {}) }; }
}

/* ── Público: lo que carga la web del cliente ───────────────── */
@Controller({ path: 'webchat', version: VERSION_NEUTRAL })
@Public()
export class WebchatPublicController {
  constructor(private readonly svc: WebchatService, @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient) {}

  /** Las peticiones llegan desde otra web: se permite leer la respuesta y se comprueba el dominio. */
  private guard(req: Request, res: Response): void {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const from = String(req.headers.origin || req.headers.referer || '');
    // Desde el propio programa (página de prueba) siempre se permite, aunque haya dominios restringidos.
    if (this.own(req)) { if (!this.svc.getConfig().enabled) throw new ForbiddenException('Chat desactivado'); return; }
    if (!this.svc.originAllowed(from)) throw new ForbiddenException('El chat no está activado para esta web');
  }
  /**
   * ¿La petición sale de una página del propio programa (la página de prueba)? El programa envía
   * `Referrer-Policy: no-referrer`, así que no llega Referer: se usa `Sec-Fetch-Site`, que pone el navegador.
   */
  private own(req: Request): boolean {
    const from = String(req.headers.origin || req.headers.referer || '');
    return (!!appUrl() && from.startsWith(appUrl())) || req.headers['sec-fetch-site'] === 'same-origin';
  }
  private ip(req: Request): string { return String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim(); }

  @Get('widget.js')
  script(@Res() res: Response) {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.end(widgetScript(appUrl()));
  }

  @Get('foto.jpg')
  photo(@Res() res: Response) {
    if (!existsSync(PHOTO_FILE)) { res.status(404).end(); return; }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(readFileSync(PHOTO_FILE));
  }

  @Get('config')
  async config(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const cfg = this.svc.getConfig();
    const from = String(req.headers.origin || req.headers.referer || '');
    const own = this.own(req);
    if (!cfg.enabled || !(own || this.svc.originAllowed(from))) return { enabled: false };
    const { data: tenant } = await this.sb.from('tenants').select('primary_color').limit(1).maybeSingle();
    return { enabled: true, title: cfg.title, subtitle: cfg.subtitle, welcome: cfg.welcome, placeholder: cfg.placeholder, position: cfg.position, show_active: cfg.show_active, style: cfg.style, color: cfg.color || (tenant as any)?.primary_color || '#62378e' };
  }

  @Post('session')
  session(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.guard(req, res);
    return this.svc.newSession(this.ip(req));
  }

  @Post('message')
  message(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: any) {
    this.guard(req, res);
    return this.svc.send(String(body?.visitor ?? ''), String(body?.token ?? ''), String(body?.text ?? ''), this.ip(req), String(body?.page ?? ''));
  }

  @Get('messages')
  messages(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Query('visitor') visitor: string, @Query('token') token: string, @Query('after') after?: string) {
    this.guard(req, res);
    return this.svc.messages(String(visitor ?? ''), String(token ?? ''), after);
  }

  /** Página de prueba: para ver el chat funcionando antes de pegarlo en la web. */
  @Get('demo')
  demo(@Res() res: Response) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prueba del chat</title>
<style>body{font-family:-apple-system,"Segoe UI",sans-serif;margin:0;min-height:100vh;background:linear-gradient(160deg,#dbeafe 0%,#c7d2fe 45%,#e9d5ff 100%);color:#1f2937}main{max-width:640px;margin:0 auto;padding:60px 20px}h1{font-size:24px;margin:0 0 8px}p{line-height:1.6;color:#4b5563}</style></head>
<body><main><h1>Página de prueba del chat</h1><p>Así se ve el chat en una web. Pulsa el botón redondo de la esquina de abajo y escribe como lo haría un visitante. Contesta el mismo agente que en WhatsApp y la conversación aparece en la bandeja del programa.</p>
<p>Si no ves el botón, el chat está desactivado en Configuración → Chat de la web.</p></main>
<script src="${appUrl()}/webchat/widget.js" async></script></body></html>`);
  }
}
