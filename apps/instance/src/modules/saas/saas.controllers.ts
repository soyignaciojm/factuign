import {
  Controller, Get, Post, Put, Delete, Body, Param, Query, Req, Res, Headers, HttpCode, UseGuards, VERSION_NEUTRAL,
  Injectable, CanActivate, ExecutionContext, ForbiddenException, Inject, BadRequestException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { Public } from '../auth/decorators/public.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';
import { SaasService } from './saas.service';
import { SaasBillingService } from './saas-billing.service';
import { SaasLicensesService } from './saas-licenses.service';
import { formScript, saasPage, plansPage, page } from './saas-form';
import { fmtDate } from './saas.util';
import { PRODUCT, productOf, planOf } from './saas.products';

/**
 * El panel de licencias puede borrar instalaciones enteras: además del rol de la sesión, se exige
 * que el usuario figure como administrador del negocio propietario en la tabla `users`, que solo
 * escribe el servidor (el rol de la sesión sale de datos que el propio usuario puede modificar).
 */
@Injectable()
export class SaasAdminGuard implements CanActivate {
  constructor(@Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient, private readonly saas: SaasService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const user = ctx.switchToHttp().getRequest().user as AuthUser | undefined;
    if (!user?.id) throw new ForbiddenException('Sesión no válida');
    const { data } = await this.sb.from('users').select('role, tenant_id, is_active').eq('id', user.id).maybeSingle();
    const row = data as any;
    const owner = await this.saas.ownerTenantId();
    if (!row || row.role !== 'admin' || row.is_active === false || row.tenant_id !== owner) {
      throw new ForbiddenException('El panel de licencias solo está disponible para el administrador del negocio. Tu usuario no figura como administrador en la tabla «users».');
    }
    return true;
  }
}

/* ── Panel (con sesión de administrador) ───────────────────── */
@Controller('saas')
@Roles(UserRole.ADMIN)
@UseGuards(SaasAdminGuard)
export class SaasController {
  constructor(private readonly saas: SaasService, private readonly billing: SaasBillingService, private readonly licenses: SaasLicensesService) {}
  private who(u: AuthUser): string { return u.email ?? u.id; }

  @Get()                       overview() { return this.saas.overview(); }
  // «product» elige el programa (oneway por defecto, wayp): cada uno tiene su clave pública y sus precios.
  @Get('public-key')           publicKey(@Query('product') p: string) { return { public_key: this.licenses.publicKeyPem(productOf(p)) }; }
  @Get('price')                price(@Query('product') p: string, @Query('plan') pl: string) { return this.billing.price(productOf(p), planOf(productOf(p), pl)); }
  @Put('price')                setPrice(@CurrentUser() u: AuthUser, @Body() body: any, @Query('product') p: string, @Query('plan') pl: string) { return this.billing.setPrices(body ?? {}, this.who(u), productOf(p), planOf(productOf(p), pl)); }
  @Post('stripe-setup')        stripeSetup(@CurrentUser() u: AuthUser, @Body() body: any, @Query('product') p: string, @Query('plan') pl: string) { return this.billing.setupStripe(body ?? {}, this.who(u), productOf(p), planOf(productOf(p), pl)); }
  @Get(':id')                  detail(@Param('id') id: string) { return this.saas.detail(id); }
  @Post()                      create(@CurrentUser() u: AuthUser, @Body() body: any) { return this.saas.createManual(body, this.who(u)); }
  @Post(':id/retry')           retry(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.saas.retry(id, this.who(u)); }
  @Post(':id/suspend')         suspend(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.saas.suspend(id, 'manual', this.who(u)); }
  @Post(':id/resume')          resume(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.saas.resume(id, this.who(u)); }
  @Post(':id/extend')          extend(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.saas.extendTrial(id, Number(body?.days), this.who(u)); }
  @Post(':id/stop')            stop(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.saas.power(id, false, this.who(u)); }
  @Post(':id/start')           start(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.saas.power(id, true, this.who(u)); }
  @Post(':id/backup')          backup(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.saas.backup(id, this.who(u)); }
  @Post(':id/enter')           enter(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.saas.enterAs(id, this.who(u)); }
  @Post(':id/resend-access')   resend(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.saas.resendAccess(id, this.who(u)); }
  @Post(':id/users')           users(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.billing.changeUsers(id, body?.max_users, this.who(u)); }
  @Post(':id/email')           email(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.saas.setEmail(id, body?.email, this.who(u)); }
  @Post(':id/plan')            plan(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.billing.changePlan(id, body?.plan, this.who(u)); }
  @Post(':id/pay-link')        async payLink(@Param('id') id: string) { return { url: this.saas.payLink(await this.saas.get(id)) }; }

  /** Activar la licencia a mano (cobro por transferencia, cortesía…): por meses o hasta una fecha. */
  @Post(':id/activate')
  activate(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) {
    let until: Date;
    if (body?.until) until = new Date(`${String(body.until).slice(0, 10)}T23:59:59Z`);
    else {
      const months = Number(body?.months);
      if (!Number.isInteger(months) || months < 1 || months > 36) throw new BadRequestException('Indica los meses (1-36) o la fecha de fin.');
      until = new Date(); until.setMonth(until.getMonth() + months);
    }
    return this.saas.activate(id, until, this.who(u), { manual: true });
  }

  /** Borrar todo lo del cliente. Hay que escribir el nombre de la instalación. */
  @Delete(':id')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) {
    const inst = await this.saas.get(id);
    if (String(body?.confirm ?? '') === inst.slug) await this.billing.cancelSubscription(inst);
    return this.saas.remove(id, String(body?.confirm ?? ''), body?.notify !== false, this.who(u));
  }
}

/* ── Público: formulario de la web y enlaces de los correos ── */
@Controller({ path: 'api/saas', version: VERSION_NEUTRAL })
@Public()
export class SaasPublicController {
  constructor(private readonly saas: SaasService, private readonly billing: SaasBillingService, @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient) {}

  private ip(req: Request): string { return String(req.ip || '').replace(/^::ffff:/, '').trim(); }
  private originAllowed(req: Request): boolean {
    const allowed = String(process.env.SAAS_FORM_ORIGINS ?? '').split(',').map(s => s.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean);
    if (!allowed.length || req.headers['sec-fetch-site'] === 'same-origin') return true;
    let origin = String(req.headers.origin || '');
    if (!origin && req.headers.referer) { try { origin = new URL(String(req.headers.referer)).origin; } catch { origin = ''; } }
    origin = origin.toLowerCase();
    return origin === this.saas.appUrl().toLowerCase() || allowed.includes(origin);
  }
  private html(res: Response, body: string, code = 200) {
    res.status(code).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
  }
  private async color(): Promise<string | undefined> {
    try { const { data } = await this.sb.from('tenants').select('primary_color').eq('id', await this.saas.ownerTenantId()).maybeSingle(); const c = String((data as any)?.primary_color ?? ''); return /^#[0-9a-f]{6}$/i.test(c) ? c : undefined; }
    catch { return undefined; }
  }

  @Get('formulario.js')
  script(@Res() res: Response) {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(formScript(this.saas.appUrl(), { days: this.saas.trialDays(), consent: this.saas.consentText(), termsUrl: String(process.env.SAAS_TERMS_URL ?? '') }));
  }

  /** Página de prueba del formulario, para verlo antes de pegarlo en la web. */
  @Get('demo')
  async demo(@Res() res: Response) {
    const color = (await this.color()) ?? '#6366f1';
    this.html(res, `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Formulario de prueba</title>
<style>body{margin:0;min-height:100vh;padding:40px 16px;background:radial-gradient(60rem 40rem at 10% -10%,${color}33,transparent 60%),radial-gradient(50rem 36rem at 110% 110%,${color}26,transparent 60%),#eef2f7}</style></head>
<body><div id="factuign-prueba" data-color="${page.esc(color)}"></div><script src="${page.esc(this.saas.appUrl())}/api/saas/formulario.js"></script></body></html>`);
  }

  @Post('alta')
  @HttpCode(200)
  async signup(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: any) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    if (!this.originAllowed(req)) throw new ForbiddenException('El formulario no está activado para esta web.');
    const on = (v: unknown) => v === true || v === '1' || v === 'true' || v === 'on';
    return this.saas.signup({ name: body?.name, company: body?.company, email: body?.email, phone: body?.phone, trap: String(body?.website ?? ''), consent: on(body?.consent), marketing: on(body?.marketing), ip: this.ip(req) });
  }

  /** Enlace del correo de confirmación. Solo enseña el botón: la instalación se crea al pulsarlo (POST). */
  @Get('confirmar')
  async confirmPage(@Query('t') token: string, @Res() res: Response) {
    const color = await this.color();
    const inst = await this.saas.byVerifyToken(token);
    if (!inst) return this.html(res, saasPage({ title: 'Este enlace ya no sirve', icon: 'alert', color, tone: 'warning', paragraphs: ['El enlace ha caducado o ya se usó.', 'Si tu instalación ya está creada, entra con el botón del correo de bienvenida. Si no, vuelve a rellenar el formulario.'] }), 410);
    if (inst.status !== 'pending_verification') return this.html(res, saasPage({ title: 'Tu correo ya está confirmado', icon: 'check', color, paragraphs: ['Tu instalación ya está en marcha o preparándose. Te avisamos por correo en cuanto puedas entrar.'] }));
    this.html(res, saasPage({ title: 'Confirma y creamos tu instalación', icon: 'mail', color,
      paragraphs: [`Vas a empezar la prueba gratuita de <strong>${this.saas.trialDays()} días</strong> para <strong>${page.esc(inst.company ?? inst.name ?? '')}</strong>.`, `Recuerda: si no contratas, al terminar la prueba <strong>se borran todos los datos de forma definitiva</strong>. Te avisaremos antes por correo.`],
      form: { action: `${this.saas.appUrl()}/api/saas/confirmar`, token, label: 'Crear mi instalación' } }));
  }

  @Post('confirmar')
  async confirm(@Body() body: any, @Res() res: Response) {
    const color = await this.color();
    const r = await this.saas.confirm(String(body?.t ?? ''));
    if (r.state === 'invalid') return this.html(res, saasPage({ title: 'Este enlace ya no sirve', icon: 'alert', color, tone: 'warning', paragraphs: ['El enlace ha caducado o ya se usó. Vuelve a rellenar el formulario.'] }), 410);
    if (r.state === 'waiting') return this.html(res, saasPage({ title: 'Estás en la lista de espera', icon: 'clock', color, paragraphs: ['Tu correo está confirmado, pero ahora mismo todas las plazas de prueba están ocupadas.', 'En cuanto quede una libre crearemos tu instalación y te llegará un correo con el acceso.'] }));
    if (r.instance?.status === 'failed') return this.html(res, saasPage({ title: 'Lo estamos revisando', icon: 'clock', color, paragraphs: ['Tu correo está confirmado, pero la instalación no ha podido crearse a la primera.', 'Ya nos ha llegado el aviso: te escribiremos en cuanto esté lista.'] }));
    this.html(res, saasPage({ title: 'Estamos creando tu instalación', icon: 'check', color,
      paragraphs: ['Tarda entre 2 y 5 minutos.', `Cuando esté lista te llegará un correo a <strong>${page.esc(r.instance?.email ?? '')}</strong> con el botón para crear tu contraseña y entrar.`, 'Puedes cerrar esta página.'] }));
  }

  /** Botón «Crear mi contraseña y entrar» de los correos: genera el acceso en el momento. */
  @Get('entrar')
  async enter(@Query('t') token: string, @Res() res: Response) {
    const color = await this.color();
    const inst = await this.saas.byAccessToken(token, 'entrar');
    if (!inst) return this.html(res, saasPage({ title: 'Este enlace ha caducado', icon: 'alert', color, tone: 'warning', paragraphs: ['Entra en tu instalación y usa «He olvidado mi contraseña» para recibir uno nuevo.'] }), 410);
    try { res.redirect(303, await this.saas.ownerEntryUrl(inst)); }
    catch {
      const blocked = ['expired', 'suspended'].includes(inst.status);
      this.html(res, saasPage({ title: blocked ? 'Tu instalación está en pausa' : 'Tu instalación no está disponible', icon: 'alert', color, tone: 'warning',
        paragraphs: [blocked ? 'El acceso está bloqueado hasta que se contrate o se regularice el pago.' : 'Vuelve a intentarlo en unos minutos.'],
        link: blocked ? { href: this.saas.payLink(inst), label: 'Contratar' } : undefined }), 409);
    }
  }

  /** Botón «Contratar» de los avisos y del propio programa: lleva al pago. */
  @Get('contratar')
  async pay(@Query('t') token: string, @Query('p') plan: string, @Res() res: Response) {
    const color = await this.color();
    const inst = await this.saas.byAccessToken(token, 'pagar');
    if (!inst || ['deleted', 'deleting'].includes(inst.status)) return this.html(res, saasPage({ title: 'Esta instalación ya no existe', icon: 'alert', color, tone: 'warning', paragraphs: ['El enlace ha caducado o la instalación se ha borrado. Escríbenos y lo vemos.'] }), 410);
    try {
      const interval = plan === 'year' ? 'year' : plan === 'month' ? 'month' : null;
      // Con cuota anual, primero elige cómo pagar; cada opción vuelve aquí con su «p».
      const offer = interval ? null : await this.billing.offer(inst);
      if (offer) {
        const link = (p: string) => `${this.saas.appUrl()}/api/saas/contratar?t=${encodeURIComponent(token)}&p=${p}`;
        const brand = PRODUCT[this.saas.productOf(inst)].brand;
        return this.html(res, plansPage({ color: brand.button, logo: brand.logo ? `${this.saas.appUrl()}${brand.logo}` : '', brand: brand.name, company: inst.company ?? inst.name ?? '', offer, monthHref: link('month'), yearHref: link('year') }));
      }
      res.redirect(303, await this.billing.payUrl(inst, interval ?? 'month'));
    }
    catch {
      const contact = this.saas.ownerEmail();
      this.html(res, saasPage({ title: 'Contratar el programa', icon: 'mail', color,
        paragraphs: ['El pago en línea no está disponible en este momento.', contact ? `Escríbenos a <strong>${page.esc(contact)}</strong> y lo activamos hoy mismo. ${inst.delete_after && inst.license_kind === 'trial' ? `Tus datos se conservan hasta el ${page.esc(fmtDate(inst.delete_after))}.` : ''}` : 'Escríbenos y lo activamos hoy mismo.'],
        link: contact ? { href: `mailto:${contact}?subject=${encodeURIComponent('Quiero contratar el programa')}`, label: 'Escribir ahora' } : undefined }), 503);
    }
  }
}

/* ── Lo que llama cada instalación de cliente ──────────────── */
@Controller({ path: 'api/licenses', version: VERSION_NEUTRAL })
@Public()
export class SaasLicensesController {
  constructor(private readonly saas: SaasService, private readonly billing: SaasBillingService) {}

  @Post('verify')
  @HttpCode(200)
  async verify(@Body() body: any) {
    if (!(await this.saas.isReady())) return { status: 'valid' }; // sin tabla no se bloquea a nadie por un fallo nuestro
    return this.saas.verifyLicense(String(body?.license_key ?? ''));
  }

  @Post('checkout')
  @HttpCode(200)
  async checkout(@Body() body: any) {
    const inst = await this.saas.byLicense(String(body?.license_key ?? ''));
    if (!inst) throw new ForbiddenException('Licencia no reconocida');
    // Se devuelve el enlace firmado: resuelve el pago (o el contacto, si no hay pago en línea) al abrirlo.
    return { url: this.saas.payLink(inst) };
  }

  @Post('recover')
  @HttpCode(200)
  recover(@Body() body: any) {
    return this.saas.recoverPassword(String(body?.license_key ?? ''), String(body?.email ?? ''));
  }
}

/* ── Stripe: cuotas de las licencias ───────────────────────── */
@Controller({ path: 'webhooks', version: VERSION_NEUTRAL })
@Public()
export class SaasStripeController {
  constructor(private readonly billing: SaasBillingService) {}

  @Post('stripe-saas')
  @HttpCode(200)
  webhook(@Req() req: any, @Headers('stripe-signature') signature: string) {
    if (!Buffer.isBuffer(req.rawBody)) throw new BadRequestException('Firma no válida');
    return this.billing.handleWebhook(req.rawBody, signature);
  }
}
