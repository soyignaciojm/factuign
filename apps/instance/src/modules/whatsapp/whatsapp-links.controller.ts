import { Controller, Get, Post, Put, Delete, Body, Param, Query, Req, Res, VERSION_NEUTRAL } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import { WhatsappLinksService } from './whatsapp-links.service';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

/** Foto de perfil que encabeza la página pública (fichero junto al .env). */
const PHOTO_FILE = join(process.cwd(), 'whatsapp-links-photo.jpg');

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const;

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ── Gestión (Ajustes → Enlaces de WhatsApp) ────────────────── */
@Controller('whatsapp-links')
export class WhatsappLinksController {
  constructor(private readonly svc: WhatsappLinksService) {}

  @Get()
  list() { return { number: this.svc.number, links: this.svc.list() }; }

  @Post() @Roles(UserRole.ADMIN)
  create(@Body() body: any) { return this.svc.create(body ?? {}); }

  @Put(':slug') @Roles(UserRole.ADMIN)
  update(@Param('slug') slug: string, @Body() body: any) { return this.svc.update(slug, body ?? {}); }

  @Delete(':slug') @Roles(UserRole.ADMIN)
  remove(@Param('slug') slug: string) { return this.svc.remove(slug); }
}

/* ── Página pública: https://<dominio>/wa/<origen> ──────────── */
@Controller({ path: 'wa', version: VERSION_NEUTRAL })
@Public()
export class WhatsappLinksPublicController {
  constructor(private readonly svc: WhatsappLinksService) {}

  /** Robots y generadores de vista previa (LinkedIn, Facebook/Instagram, WhatsApp…): abren el enlace, pero no son personas. */
  private static readonly BOT = /bot|crawl|spider|preview|facebookexternalhit|meta-external|whatsapp|slack|telegram|twitter|discord|skype|curl|wget|python|headless|go-http|scan|monitor|lighthouse|pingdom|uptime/i;
  /** Última visita contada por persona y enlace, para no sumar recargas (se cuenta una vez cada 24 h). */
  private readonly seen = new Map<string, number>();

  /** ¿Cuenta esta petición como visita de una persona nueva? */
  private isRealVisit(req: Request, slug: string, kind: 'views' | 'clicks'): boolean {
    const ua = String(req.headers['user-agent'] ?? '');
    if (!ua || WhatsappLinksPublicController.BOT.test(ua)) return false;
    const ip = String(req.ip ?? '');
    if (!ip || /^(::ffff:)?127\.|^::1$/.test(ip)) return false;   // pruebas desde el propio servidor
    const key = `${kind}:${slug}:${ip}`;
    const now = Date.now();
    if (now - (this.seen.get(key) ?? 0) < 24 * 3600 * 1000) return false;
    this.seen.set(key, now);
    if (this.seen.size > 20000) for (const [k, t] of this.seen) if (now - t > 24 * 3600 * 1000) this.seen.delete(k);
    return true;
  }

  private page(title: string, body: string, color: string) {
    return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<meta property="og:title" content="${esc(title)}">
<meta property="og:image" content="/wa/foto.jpg">
<meta property="og:description" content="Escríbeme por WhatsApp y te respondo enseguida.">
<style>
  *{box-sizing:border-box} body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f1f5f4;color:#111827}
  .card{width:100%;max-width:440px;background:#fff;border-radius:20px;padding:28px 24px;box-shadow:0 10px 40px rgba(0,0,0,.08)}
  .photo{display:block;width:112px;height:112px;border-radius:50%;object-fit:cover;object-position:center 20%;margin:0 auto 16px;box-shadow:0 4px 16px rgba(0,0,0,.12)}
  h1,.card>p{text-align:center}
  .mark{width:48px;height:48px;border-radius:14px;background:${esc(color)};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:22px;margin-bottom:14px}
  h1{font-size:22px;line-height:1.25;margin:0 0 6px} p{margin:0 0 16px;color:#4b5563;font-size:15px;line-height:1.5}
  label{display:block;font-size:13px;font-weight:600;color:#374151;margin-bottom:6px}
  textarea{width:100%;min-height:120px;border:1px solid #d1d5db;border-radius:12px;padding:12px;font:inherit;font-size:16px;resize:vertical}
  textarea:focus{outline:2px solid #25D366;border-color:transparent}
  button{width:100%;margin-top:14px;border:0;border-radius:12px;background:#25D366;color:#fff;font:inherit;font-size:17px;font-weight:700;padding:14px;cursor:pointer}
  button:hover{background:#1ebe5b}
  .legal{margin-top:16px;padding:12px 14px;border-radius:12px;background:#f3f4f6;font-size:13px;line-height:1.5;color:#4b5563}
  .legal a{color:#111827;font-weight:600}
  .ok{display:flex;align-items:flex-start;gap:10px;margin:12px 0 0;font-size:14px;font-weight:500;color:#111827;cursor:pointer}
  .ok input{width:20px;height:20px;margin:1px 0 0;flex:none;accent-color:#25D366}
  .warn{margin:0 0 14px;padding:10px 12px;border-radius:10px;background:#fef3c7;color:#92400e;font-size:14px;text-align:left}
  .pol{position:fixed;top:0;left:0;right:0;bottom:0;z-index:20;background:#fff;display:flex;flex-direction:column}
  .pol[hidden]{display:none}
  .polbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;border-bottom:1px solid #e5e7eb;font-size:15px}
  .polbar button{width:auto;margin:0;padding:9px 16px;font-size:15px;background:#111827}
  .polbar button:hover{background:#374151}
  .pol iframe{flex:1;width:100%;border:0}
  small{display:block;margin-top:12px;color:#9ca3af;font-size:12px;text-align:center}
</style></head><body><main class="card">${body}</main></body></html>`;
  }

  @Get('foto.jpg')
  photo(@Res() res: Response) {
    if (!existsSync(PHOTO_FILE)) { res.status(404).end(); return; }
    res.setHeader('Cache-Control', 'public, max-age=3600');
    // Se lee a mano: sendFile rechaza rutas con carpetas que empiezan por punto (el proyecto vive en ~/.claude).
    res.setHeader('Content-Type', 'image/jpeg');
    res.end(readFileSync(PHOTO_FILE));
  }

  @Get(':slug')
  async show(@Param('slug') slug: string, @Req() req: Request, @Res() res: Response) {
    const link = this.svc.find(slug);
    const brand = await this.svc.branding();
    // Solo con política de privacidad propia (Configuración → Negocio y agente) se pide aceptarla.
    const privacyUrl = await this.svc.privacyUrl();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const head = existsSync(PHOTO_FILE)
      ? `<img class="photo" src="/wa/foto.jpg" alt="" width="112" height="112">`
      : `<div class="mark">${esc((brand.name || 'W').slice(0, 1).toUpperCase())}</div>`;
    if (!link || !this.svc.number) {
      res.status(404).send(this.page('Enlace no disponible', `${head}<h1>Este enlace ya no está disponible</h1><p>Puede que la dirección esté mal escrita o que se haya retirado.</p>`, brand.color));
      return;
    }
    if (this.isRealVisit(req, link.slug, 'views')) this.svc.bump(link.slug, 'views');
    // Los UTM con los que llega (…/wa/linkedin?utm_campaign=…) se conservan hasta el clic.
    const utmFields = UTM_KEYS.map(k => {
      const v = String((req.query as any)?.[k] ?? '').slice(0, 80);
      return v ? `<input type="hidden" name="${k}" value="${esc(v)}">` : '';
    }).join('');
    // Vuelve aquí con ?falta=1 quien llega a /go sin haber aceptado el aviso de privacidad.
    const missing = String((req.query as any)?.falta ?? '') === '1';
    const kept = String((req.query as any)?.t ?? '').slice(0, 600);
    res.send(this.page('Escríbeme por WhatsApp', `${head}
<h1>Escríbeme por WhatsApp</h1>
<p>Cuéntame qué necesitas. Al pulsar el botón se abre WhatsApp con tu mensaje listo para enviar.</p>
${missing ? '<p class="warn" role="alert">Para continuar hay que marcar la casilla de la política de privacidad.</p>' : ''}
<form method="get" action="/wa/${esc(link.slug)}/go">
  ${utmFields}
  <label for="t">Tu mensaje</label>
  <textarea id="t" name="t" maxlength="600" placeholder="Por ejemplo: quiero información" autofocus>${esc(kept)}</textarea>
  ${privacyUrl ? `<div class="legal">Usaremos los datos que nos des (tu nombre, tu teléfono y lo que nos cuentes) solo para conocerte y gestionar tu solicitud. Quedarás en nuestra base de datos como persona interesada en lo que ofrecemos. Puedes leer la <a id="pollink" href="${esc(privacyUrl)}">política de privacidad</a>.
    <label class="ok" for="ok"><input type="checkbox" id="ok" name="ok" value="1" required> <span>He leído y acepto la política de privacidad</span></label>
  </div>` : ''}
  <button type="submit">${privacyUrl ? 'Aceptar y continuar' : 'Abrir WhatsApp'}</button>
</form>
<div class="pol" id="pol" hidden>
  <div class="polbar"><b>Política de privacidad</b><button type="button" id="polx">Volver</button></div>
  <iframe id="polf" title="Política de privacidad"></iframe>
</div>
<script>
(function () {
  // La política se abre encima de esta página (en el móvil, abrirla aparte hacía perder el mensaje).
  var pol = document.getElementById('pol'), frame = document.getElementById('polf'), link = document.getElementById('pollink'), t = document.getElementById('t');
  var key = 'wa-msg-${esc(link.slug)}';
  function close() { pol.hidden = true; document.body.style.overflow = ''; }
  if (link && pol && frame) {
    link.addEventListener('click', function (ev) {
      ev.preventDefault();
      if (!frame.getAttribute('src')) frame.setAttribute('src', link.href);
      pol.hidden = false; document.body.style.overflow = 'hidden';
    });
    document.getElementById('polx').addEventListener('click', close);
  }
  // Lo escrito se guarda mientras se escribe: si la persona sale y vuelve, sigue ahí.
  try {
    if (t && !t.value) t.value = sessionStorage.getItem(key) || '';
    if (t) t.addEventListener('input', function () { try { sessionStorage.setItem(key, t.value); } catch (e) {} });
    window.addEventListener('pageshow', function () { if (t && !t.value) t.value = sessionStorage.getItem(key) || ''; });
  } catch (e) {}
})();
</script>
<small>Se abrirá la aplicación de WhatsApp. Solo tienes que pulsar enviar.</small>`, brand.color));
  }

  @Get(':slug/go')
  async go(@Param('slug') slug: string, @Query('t') t: string, @Req() req: Request, @Res() res: Response) {
    const link = this.svc.find(slug);
    if (!link || !this.svc.number) { res.redirect(302, `/wa/${encodeURIComponent(slug)}`); return; }
    // Sin la casilla de privacidad marcada no se abre WhatsApp: se vuelve a la página con el mensaje conservado.
    const accepted = String((req.query as any)?.ok ?? '') === '1';
    if (!accepted && await this.svc.privacyUrl()) {
      const back = new URLSearchParams({ falta: '1' });
      const kept = String(t ?? '').trim().slice(0, 600);
      if (kept) back.set('t', kept);
      for (const k of UTM_KEYS) { const v = String((req.query as any)?.[k] ?? '').trim().slice(0, 80); if (v) back.set(k, v); }
      res.setHeader('Cache-Control', 'no-store');
      res.redirect(302, `/wa/${encodeURIComponent(link.slug)}?${back.toString()}`);
      return;
    }
    if (this.isRealVisit(req, link.slug, 'clicks')) this.svc.bump(link.slug, 'clicks');
    // El mensaje es solo lo que ha escrito la persona. El origen va en una marca invisible al final
    // y, además, el clic queda apuntado con sus UTM para casarlo con el mensaje cuando llegue.
    const written = String(t ?? '').trim().slice(0, 600) || 'Hola';
    const utm: Record<string, string> = {};
    for (const k of UTM_KEYS) { const v = String((req.query as any)?.[k] ?? '').trim().slice(0, 80); if (v) utm[k] = v; }
    // La aceptación del aviso de privacidad viaja con el clic y queda en la ficha junto al origen.
    if (accepted) utm.privacy_at = new Date().toISOString();
    this.svc.registerClick(link.slug, written, utm);
    const text = `${written}${this.svc.marker(link)}`;
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, `https://wa.me/${this.svc.number}?text=${encodeURIComponent(text)}`);
  }
}
