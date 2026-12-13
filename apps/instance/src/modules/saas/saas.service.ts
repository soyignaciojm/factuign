import { Injectable, Inject, Logger, BadRequestException, NotFoundException, HttpException, ServiceUnavailableException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { randomBytes } from 'crypto';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { NotificationsService } from '../notifications/notifications.service';
import { SaasLicensesService } from './saas-licenses.service';
import { ProvisionerClient, ProvisionerError, ProvCapacity, ProvStatus } from './provisioner.client';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { looksLikeBounce, parseBounce } from './saas-bounces';
import { PRODUCT, PRODUCTS, SaasProduct, SaasPlan, productOf, planOf, planName, penv, envName, defaultUsers, validUsers } from './saas.products';
import {
  DAY, HOUR, SaasInstance, SaasStatus, slugify, validSlug, validEmail, normalizeEmail, emailHash, sha256,
  isDisposable, isFreeDomain, signToken, readToken, daysLeft, lifecycleStep, fmtDate, madridHour,
} from './saas.util';

const T = 'saas_instances';
const MISSING_PLANS = 'Para dar de alta o cambiar al plan Wayp Pedidos falta ejecutar en Supabase la migración 040_saas_planes.sql.';
const MISSING_PRODUCTS = 'Para dar de alta instalaciones de Wayp falta ejecutar en Supabase la migración 036_saas_productos.sql.';
const MISSING = 'Las licencias de clientes todavía no están disponibles: falta ejecutar en Supabase la migración 034_saas.sql.';
export const CONSENT_TEXT = 'Acepto las condiciones de la prueba gratuita y entiendo que, si no contrato, a los {days} días se borrarán todos mis datos de forma irreversible.';

export interface SignupInput { name: string; company: string; email: string; phone?: string; consent: boolean; marketing?: boolean; ip: string; trap?: string }

/**
 * Instalaciones de clientes: alta desde el formulario, prueba de 14 días con avisos, caducidad,
 * borrado y operaciones del panel. Aquí está la verdad sobre cada instalación; el servidor de
 * instalaciones solo ejecuta lo que se le ordena.
 */
@Injectable()
export class SaasService {
  private readonly logger = new Logger(SaasService.name);
  private ready: boolean | null = null;
  private ownerTenant: string | null = null;
  private readonly ipHits = new Map<string, number[]>();
  private running = false;

  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    private readonly notifications: NotificationsService,
    private readonly licenses: SaasLicensesService,
    private readonly prov: ProvisionerClient,
  ) {}

  // ── Configuración ───────────────────────────────────────────
  private env(k: string): string { return String(process.env[k] ?? '').trim(); }
  private num(k: string, def: number): number { const n = Number(this.env(k)); return this.env(k) !== '' && Number.isFinite(n) && n >= 0 ? n : def; }
  trialDays(p: SaasProduct = 'oneway'): number { return (p === 'wayp' ? this.num('SAAS_WAYP_TRIAL_DAYS', 0) : 0) || this.num('SAAS_TRIAL_DAYS', 14) || 14; }
  graceDays(): number { return this.num('SAAS_GRACE_DAYS', 0); }
  domain(p: SaasProduct = 'oneway'): string { return penv(p, 'INSTANCE_DOMAIN').toLowerCase(); }
  productOf(inst: Pick<SaasInstance, 'product'> | null | undefined): SaasProduct { return productOf(inst?.product); }
  appUrl(): string { return this.env('APP_URL').replace(/\/+$/, ''); }
  secret(): string { return this.env('JWT_SECRET'); }
  ownerEmail(): string { return this.env('SAAS_NOTIFY_EMAIL') || this.env('LEAD_NOTIFY_EMAIL'); }
  consentText(): string { return CONSENT_TEXT.replace('{days}', String(this.trialDays())); }
  /** Todo lo necesario para dar altas: servidor de instalaciones, clave de licencias y dominio. */
  configured(p: SaasProduct = 'oneway'): boolean { return this.prov.configured(p) && this.licenses.configured(p) && !!this.domain(p); }

  /** ¿Está la columna `product` (migración 036)? Sin ella solo hay OneWay y nada se filtra por producto. */
  private productsOk: boolean | null = null;
  async productsReady(): Promise<boolean> {
    if (this.productsOk) return true;
    const { error } = await this.sb.from(T).select('product').limit(1);
    this.productsOk = !error;
    return this.productsOk;
  }
  /** ¿Está la columna `plan` (migración 040)? Sin ella todas las instalaciones son del plan «base». */
  private plansOk: boolean | null = null;
  async plansReady(): Promise<boolean> {
    if (this.plansOk) return true;
    const { error } = await this.sb.from(T).select('plan').limit(1);
    this.plansOk = !error;
    return this.plansOk;
  }
  planOf(inst: Pick<SaasInstance, 'product' | 'plan'> | null | undefined): SaasPlan { return planOf(this.productOf(inst), inst?.plan); }

  /**
   * Limita una consulta a un producto (el correo y el nombre son únicos por producto). No es asíncrona a
   * propósito: una consulta de Supabase se ejecuta en cuanto se la espera con await.
   */
  private scope(q: any, p: SaasProduct, productsOk: boolean): any { return productsOk ? q.eq('product', p) : q; }
  /** Licencia de una instalación, con lo que lleve su producto (tope de usuarios en Wayp). */
  private issueFor(inst: SaasInstance, kind: 'trial' | 'subscription', validUntil: Date, deleteAfter?: Date | null): string {
    const p = this.productOf(inst);
    return this.licenses.issue({ instanceId: inst.id, tenantName: inst.company ?? inst.name ?? inst.slug, kind, validUntil, deleteAfter, product: p,
      maxUsers: PRODUCT[p].users ? (inst.max_users ?? defaultUsers(p, this.planOf(inst))) : null,
      // El plan va firmado: la instalación abre o cierra servicios (pedidos) según lo que diga aquí.
      tier: PRODUCT[p].plans ? this.planOf(inst) : null });
  }

  async isReady(): Promise<boolean> {
    if (this.ready) return true;
    const { error } = await this.sb.from(T).select('id').limit(1);
    this.ready = !error;
    return this.ready;
  }

  async ownerTenantId(): Promise<string> {
    if (this.env('SAAS_OWNER_TENANT_ID')) return this.env('SAAS_OWNER_TENANT_ID');
    if (this.ownerTenant) return this.ownerTenant;
    const { data } = await this.sb.from('tenants').select('id').order('created_at', { ascending: true }).limit(1).maybeSingle();
    if (!(data as any)?.id) throw new ServiceUnavailableException('No hay ningún negocio configurado.');
    this.ownerTenant = (data as any).id;
    return this.ownerTenant!;
  }

  // ── Acceso a datos ──────────────────────────────────────────
  async get(id: string): Promise<SaasInstance> {
    const { data } = await this.sb.from(T).select('*').eq('id', id).maybeSingle();
    if (!data) throw new NotFoundException('Instalación no encontrada');
    return data as SaasInstance;
  }
  private async find(id: string): Promise<SaasInstance | null> {
    if (!/^[0-9a-f-]{36}$/i.test(String(id ?? ''))) return null;
    const { data } = await this.sb.from(T).select('*').eq('id', id).maybeSingle();
    return (data as SaasInstance) ?? null;
  }
  async patch(id: string, values: Partial<SaasInstance> & Record<string, unknown>): Promise<SaasInstance> {
    const { data, error } = await this.sb.from(T).update({ ...values, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw new BadRequestException(error.message);
    return data as SaasInstance;
  }
  async log(instanceId: string, type: string, detail: Record<string, unknown> = {}, actor = 'sistema') {
    const { error } = await this.sb.from('saas_events').insert({ instance_id: instanceId, type, detail, actor });
    if (error) this.logger.warn(`evento ${type}: ${error.message}`);
  }
  private async mail(inst: Pick<SaasInstance, 'id' | 'email'>, kind: string, opts: Omit<Parameters<NotificationsService['sendSaasEmail']>[0], 'to'>): Promise<boolean> {
    if (!inst.email) return false;
    const ok = await this.notifications.sendSaasEmail({ to: inst.email, ...opts });
    await this.log(inst.id, ok ? 'correo' : 'correo_fallido', { kind, subject: opts.subject });
    return ok;
  }
  private async tellOwner(subject: string, title: string, paragraphs: string[], link = `${this.appUrl()}/licencias`) {
    const to = this.ownerEmail();
    if (!to) return;
    await this.notifications.sendSaasEmail({ to, subject, kicker: 'Licencias de clientes', title, paragraphs, button: { label: 'Abrir el panel de licencias', url: link } });
  }

  // ── Enlaces firmados ────────────────────────────────────────
  accessLink(inst: Pick<SaasInstance, 'id'>): string { return `${this.appUrl()}/api/saas/entrar?t=${signToken(inst.id, 'entrar', this.secret(), 30 * DAY)}`; }
  payLink(inst: Pick<SaasInstance, 'id'>): string { return `${this.appUrl()}/api/saas/contratar?t=${signToken(inst.id, 'pagar', this.secret(), 60 * DAY)}`; }
  async byAccessToken(token: string, purpose: 'entrar' | 'pagar'): Promise<SaasInstance | null> {
    const id = readToken(token, purpose, this.secret());
    return id ? this.find(id) : null;
  }

  // ── Alta desde el formulario ────────────────────────────────
  private throttleIp(ip: string) {
    const now = Date.now();
    const list = (this.ipHits.get(ip) ?? []).filter(t => now - t < HOUR);
    if (list.length >= 5) throw new HttpException('Has hecho demasiadas solicitudes. Vuelve a intentarlo dentro de una hora.', 429);
    list.push(now); this.ipHits.set(ip, list);
    if (this.ipHits.size > 5000) this.ipHits.delete(this.ipHits.keys().next().value!);
  }

  private async freeSlug(company: string, p: SaasProduct = 'oneway'): Promise<string> {
    const base = slugify(company), ok = await this.productsReady();
    for (let i = 0; i < 40; i++) {
      const candidate = i === 0 ? base : `${base.slice(0, 26)}-${i + 1}`;
      if (!validSlug(candidate)) continue;
      const { data } = await this.scope(this.sb.from(T).select('id').eq('slug', candidate), p, ok).maybeSingle();
      if (!data) return candidate;
    }
    return `cliente-${randomBytes(4).toString('hex')}`;
  }

  /** Siempre responde lo mismo: no se dice si un correo ya tenía prueba. */
  async signup(input: SignupInput): Promise<{ ok: true; message: string }> {
    const done = { ok: true as const, message: 'Te hemos enviado un correo. Ábrelo y pulsa el botón para crear tu instalación.' };
    if (input.trap) return done; // campo trampa: lo rellenan los robots
    if (!(await this.isReady()) || !this.configured()) throw new ServiceUnavailableException('El alta no está disponible en este momento.');

    const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
    const name = text(input.name, 120), company = text(input.company, 160) || name, phone = text(input.phone, 30);
    const email = String(input.email ?? '').trim().toLowerCase();
    if (name.length < 2) throw new BadRequestException('Escribe tu nombre.');
    if (!validEmail(email)) throw new BadRequestException('Escribe un correo válido.');
    if (input.consent !== true) throw new BadRequestException('Para empezar la prueba hay que aceptar las condiciones.');
    const domain = email.split('@')[1];
    if (isDisposable(domain)) throw new BadRequestException('Usa tu correo habitual: no se admiten correos temporales.');
    this.throttleIp(input.ip || 'desconocida');

    const since = new Date(Date.now() - DAY).toISOString();
    const { count } = await this.sb.from(T).select('id', { count: 'exact', head: true }).gte('created_at', since);
    if ((count ?? 0) >= this.num('SAAS_MAX_SIGNUPS_DAY', 20)) {
      throw new HttpException('Hoy hemos recibido muchas solicitudes. Vuelve a intentarlo mañana.', 429);
    }

    const hash = emailHash(email, this.secret());
    const { data: existing } = await this.scope(this.sb.from(T).select('*').eq('email_hash', hash), 'oneway', await this.productsReady()).maybeSingle();
    const token = randomBytes(32).toString('hex');
    const pending = { name, company, email, phone: phone || null, verify_token_hash: sha256(token), verify_expires_at: new Date(Date.now() + 2 * DAY).toISOString(),
      consent_at: new Date().toISOString(), consent_ip: input.ip || null, consent_text: this.consentText(), marketing: input.marketing === true };

    let inst: SaasInstance;
    if (existing) {
      const ex = existing as SaasInstance;
      if (ex.status === 'pending_verification') {
        inst = await this.patch(ex.id, pending);
      } else {
        // Ya tuvo o tiene instalación: se le recuerda por correo, sin crear nada.
        if (ex.status === 'deleted') {
          await this.notifications.sendSaasEmail({ to: email, subject: 'Tu prueba gratuita ya terminó', kicker: 'Prueba gratuita', title: 'Ya disfrutaste de la prueba',
            paragraphs: ['Con este correo ya se hizo una prueba gratuita, y solo hay una por persona.', 'Si quieres contratar el programa, escríbenos y lo dejamos listo.'],
            button: { label: 'Escribirnos', url: `mailto:${this.ownerEmail() || email}` } });
        } else {
          await this.mail(ex, 'ya_existe', { subject: 'Ya tienes tu instalación', kicker: 'Prueba gratuita', title: 'Tu instalación ya existe',
            paragraphs: ['Has vuelto a pedir la prueba, pero con este correo ya tienes una instalación.', ex.url ? `Tu dirección es <strong>${ex.url}</strong>.` : 'Se está preparando: te avisaremos en cuanto esté lista.'],
            button: ex.url && ['trial', 'active'].includes(ex.status) ? { label: 'Entrar en mi instalación', url: this.accessLink(ex) } : undefined });
        }
        return done;
      }
    } else {
      if (!isFreeDomain(domain)) {
        const { count: same } = await this.sb.from(T).select('id', { count: 'exact', head: true }).eq('email_domain', domain).neq('status', 'deleted');
        if ((same ?? 0) >= 3) throw new BadRequestException('Tu empresa ya tiene varias pruebas en marcha. Escríbenos si necesitas otra.');
      }
      const { data, error } = await this.sb.from(T).insert({ ...pending, tenant_id: await this.ownerTenantId(), slug: await this.freeSlug(company), status: 'pending_verification', email_hash: hash, email_domain: domain, source: 'form' }).select().single();
      if (error) throw new BadRequestException('No se ha podido registrar la solicitud. Vuelve a intentarlo.');
      inst = data as SaasInstance;
      await this.log(inst.id, 'solicitud', { ip: input.ip, marketing: input.marketing === true });
    }

    const sent = await this.mail(inst, 'verificacion', {
      subject: 'Confirma tu correo para empezar la prueba', kicker: `Prueba gratuita de ${this.trialDays()} días`, title: 'Un clic y creamos tu instalación',
      paragraphs: [`Hola ${name.split(' ')[0]}, confirma que este correo es tuyo y prepararemos tu instalación privada.`, 'Tarda unos minutos; te avisaremos por correo cuando puedas entrar.'],
      button: { label: 'Confirmar y crear mi instalación', url: `${this.appUrl()}/api/saas/confirmar?t=${token}` },
      note: 'El enlace caduca en 48 horas. Si no has pedido la prueba, no hagas nada: no se creará nada.',
    });
    if (!sent) throw new ServiceUnavailableException('No hemos podido enviarte el correo de confirmación. Vuelve a intentarlo en unos minutos.');
    return done;
  }

  async byVerifyToken(token: string): Promise<SaasInstance | null> {
    if (!/^[0-9a-f]{64}$/.test(String(token ?? ''))) return null;
    const { data } = await this.sb.from(T).select('*').eq('verify_token_hash', sha256(token)).maybeSingle();
    const inst = data as SaasInstance | null;
    if (!inst || !inst.verify_expires_at || Date.parse(inst.verify_expires_at) < Date.now()) return null;
    return inst;
  }

  /** El titular ha confirmado su correo: se crea la instalación (o pasa a la lista de espera). */
  async confirm(token: string): Promise<{ state: 'provisioning' | 'waiting' | 'already' | 'invalid'; instance?: SaasInstance }> {
    const inst = await this.byVerifyToken(token);
    if (!inst) return { state: 'invalid' };
    if (inst.status !== 'pending_verification') return { state: 'already', instance: inst };
    await this.log(inst.id, 'correo_confirmado');
    const after = await this.provision(inst.id);
    return { state: after.status === 'waiting' ? 'waiting' : 'provisioning', instance: after };
  }

  // ── Creación de la instalación ──────────────────────────────
  /** Emite la licencia de prueba y ordena crear la instalación. Si no hay sitio, la deja en espera. */
  async provision(id: string, actor = 'sistema'): Promise<SaasInstance> {
    let inst = await this.get(id);
    if (!['pending_verification', 'waiting', 'failed'].includes(inst.status)) throw new BadRequestException('Esta instalación ya está creada o en marcha.');
    const p = this.productOf(inst), prov = this.prov.of(p);
    if (!this.configured(p)) throw new ServiceUnavailableException(`Falta configurar el servidor de instalaciones de ${PRODUCT[p].name}.`);
    if (!inst.email) throw new BadRequestException('La instalación no tiene correo del titular.');

    let capacity;
    try { capacity = await prov.capacity(); }
    catch (err: any) {
      inst = await this.patch(id, { status: 'failed', provision_error: err.message });
      await this.tellOwner('No se puede crear una instalación', 'El servidor de instalaciones no responde', [`No se ha podido crear la instalación de ${PRODUCT[p].name} de <strong>${inst.company ?? inst.email}</strong>: ${err.message}`, 'Cuando el servidor vuelva a responder, pulsa «Reintentar» en el panel.']);
      return inst;
    }
    if (!capacity.can_create) {
      const wasWaiting = inst.status === 'waiting';
      inst = await this.patch(id, { status: 'waiting', provision_error: null });
      if (!wasWaiting) {
        await this.log(id, 'lista_de_espera', { instances: capacity.instances, max: capacity.max_instances });
        await this.mail(inst, 'lista_de_espera', { subject: 'Estás en la lista de espera', kicker: PRODUCT[p].name, title: 'Te avisamos enseguida',
          paragraphs: ['Ahora mismo todas las plazas están ocupadas. Te hemos apuntado en la lista de espera.', 'En cuanto quede una libre crearemos tu instalación y te llegará un correo con el acceso. No tienes que hacer nada más.'] });
        await this.tellOwner('Lista de espera: no quedan plazas', 'Un cliente espera plaza de prueba', [`<strong>${inst.company ?? ''}</strong> (${inst.email}) espera su instalación de ${PRODUCT[p].name}, pero el servidor está lleno: ${capacity.instances} de ${capacity.max_instances} instalaciones, ${capacity.mem_available_mb} MB de memoria libre.`, 'Borra alguna instalación terminada o sube el máximo; entrará sola cuando haya sitio.']);
      }
      return inst;
    }

    // Alta ya pagada desde el panel (la fila trae la suscripción): nace con licencia de pago, sin fecha de borrado.
    const paidUntil = inst.license_kind === 'subscription' && inst.license_valid_until && Date.parse(inst.license_valid_until) > Date.now() ? new Date(inst.license_valid_until) : null;
    const trialEnds = new Date(Date.now() + this.trialDays(p) * DAY);
    const deleteAfter = new Date(trialEnds.getTime() + this.graceDays() * DAY);
    const license = paidUntil ? this.issueFor(inst, 'subscription', paidUntil) : this.issueFor(inst, 'trial', trialEnds, deleteAfter);
    const url = `https://${inst.slug}.${this.domain(p)}`;
    inst = await this.patch(id, { status: 'provisioning', provision_error: null, url, license_key: license, notices: {}, delete_warned_at: null, verify_token_hash: null,
      ...(paidUntil
        ? { license_kind: 'subscription', license_valid_until: paidUntil.toISOString(), trial_ends_at: null, delete_after: null }
        : { license_kind: 'trial', license_valid_until: trialEnds.toISOString(), trial_ends_at: trialEnds.toISOString(), delete_after: deleteAfter.toISOString() }) });
    try {
      await prov.create({ slug: inst.slug, email: inst.email!, name: inst.name ?? '', company: inst.company ?? inst.name ?? inst.slug, license_key: license });
      await this.log(id, 'creacion_iniciada', { slug: inst.slug }, actor);
    } catch (err: any) {
      inst = await this.patch(id, { status: 'failed', provision_error: err.message });
      await this.log(id, 'creacion_fallida', { error: err.message }, actor);
      await this.tellOwner('Ha fallado la creación de una instalación', 'No se ha podido crear la instalación', [`<strong>${inst.company ?? inst.email}</strong> (${inst.slug}): ${err.message}`, 'Puedes reintentarlo desde el panel.']);
    }
    return inst;
  }

  /** Comprueba cómo va una instalación que se está creando y la da por lista o por fallida. */
  private async watchProvisioning(inst: SaasInstance) {
    const p = this.productOf(inst);
    if (!this.prov.configured(p)) return;
    let st;
    try { st = await this.prov.of(p).status(inst.slug); } catch { return; }
    if (st.status === 'ready') {
      const paid = inst.license_kind === 'subscription';
      const updated = await this.patch(inst.id, { status: paid ? 'active' : 'trial', ready_at: new Date().toISOString(), provision_error: null });
      await this.log(inst.id, 'lista', { url: inst.url });
      await this.mail(updated, 'bienvenida', {
        subject: 'Tu instalación está lista', kicker: paid ? PRODUCT[p].name : `Prueba gratuita de ${this.trialDays(p)} días`, title: 'Ya puedes entrar',
        paragraphs: [
          `Tu instalación privada de ${PRODUCT[p].name} está en <strong>${inst.url}</strong>.`,
          `Pulsa el botón para crear tu contraseña y entrar. ${PRODUCT[p].firstSteps}`,
          paid
            ? `Tu licencia está activa hasta el <strong>${fmtDate(updated.license_valid_until, false)}</strong>.`
            : `La prueba termina el <strong>${fmtDate(updated.trial_ends_at)}</strong>. Si para entonces no has contratado, la instalación se bloquea y <strong>todos tus datos se borran de forma definitiva</strong>${this.graceDays() ? ` el ${fmtDate(updated.delete_after)}` : ' ese mismo día'}. Te avisaremos antes.`,
        ],
        button: { label: 'Crear mi contraseña y entrar', url: this.accessLink(updated) },
        note: `Guarda este correo: el botón te sirve para entrar durante ${paid ? 'los próximos 30 días' : 'toda la prueba'}. Tu usuario es ${inst.email}.`,
      });
      await this.tellOwner(paid ? `Nueva instalación de ${PRODUCT[p].name}` : `Nueva prueba de ${PRODUCT[p].name} en marcha`, paid ? 'Instalación lista' : 'Un cliente ha empezado la prueba',
        [`<strong>${inst.company ?? ''}</strong> — ${inst.name ?? ''} (${inst.email})`, paid ? `Instalación: ${inst.url}. Licencia hasta el ${fmtDate(updated.license_valid_until, false)}.` : `Instalación: ${inst.url}. Termina el ${fmtDate(updated.trial_ends_at)}.`]);
      return;
    }
    // Una creación normal tarda de 2 a 5 minutos; pasados 45 se da por fallida.
    if (st.status === 'failed' || Date.now() - Date.parse(inst.updated_at) > 45 * 60000) {
      const error = st.error || 'La creación no ha terminado a tiempo.';
      await this.patch(inst.id, { status: 'failed', provision_error: error });
      await this.log(inst.id, 'creacion_fallida', { error, step: st.step });
      await this.tellOwner('Ha fallado la creación de una instalación', 'La instalación no ha terminado de crearse', [`<strong>${inst.company ?? inst.email}</strong> (${inst.slug}), paso «${st.step ?? '?'}»: ${error}`, 'Pulsa «Reintentar» en el panel: continúa por donde se quedó.']);
    }
  }

  // ── Tareas programadas ──────────────────────────────────────
  @Cron('30 * * * * *')
  async tick() {
    if (this.running || !PRODUCTS.some(p => this.prov.configured(p)) || !(await this.isReady())) return;
    this.running = true;
    try {
      const { data } = await this.sb.from(T).select('*').eq('status', 'provisioning').limit(20);
      for (const inst of (data ?? []) as SaasInstance[]) await this.watchProvisioning(inst);
    } catch (err: any) { this.logger.warn(`tick: ${err.message}`); }
    finally { this.running = false; }
  }

  /** Cada hora: avisos de la prueba, caducidad, borrado, lista de espera y solicitudes sin confirmar. */
  @Cron('0 5 * * * *')
  async lifecycle(now = Date.now()) {
    if (!PRODUCTS.some(p => this.configured(p)) || !(await this.isReady())) return;
    try {
      const { data } = await this.sb.from(T).select('*').in('status', ['trial', 'expired', 'deleting']);
      for (const inst of (data ?? []) as SaasInstance[]) {
        if (!this.configured(this.productOf(inst))) continue; // su servidor no está configurado: no se avisa ni se borra nada
        try { await this.step(inst, now); } catch (err: any) { this.logger.error(`ciclo de ${inst.slug}: ${err.message}`); }
      }
      // Lista de espera: entra la más antigua si hay sitio.
      const { data: waiting } = await this.sb.from(T).select('*').eq('status', 'waiting').order('created_at', { ascending: true }).limit(6);
      const full = new Set<SaasProduct>();
      for (const w of (waiting ?? []) as SaasInstance[]) {
        const wp = this.productOf(w);
        if (full.has(wp) || !this.configured(wp)) continue;
        const after = await this.provision(w.id);
        if (after.status === 'waiting') full.add(wp);
      }
      // Solicitudes que nunca confirmaron el correo: no se guardan datos de quien no siguió adelante.
      await this.sb.from(T).delete().eq('status', 'pending_verification').lt('created_at', new Date(now - 7 * DAY).toISOString());
    } catch (err: any) { this.logger.error(`ciclo de vida: ${err.message}`); }
  }

  private async step(inst: SaasInstance, now: number) {
    if (inst.status === 'deleting') { await this.destroy(inst, 'sistema', { notify: true, reason: inst.license_kind === 'trial' ? 'trial' : 'manual' }); return; }
    const todo = lifecycleStep(inst, now);
    const p = this.productOf(inst);
    const hour = madridHour(new Date(now));
    const mailHours = hour >= 8 && hour < 21; // los avisos no se mandan de madrugada
    const deleteWhen = fmtDate(inst.delete_after ?? inst.trial_ends_at);
    const warned = (): Partial<SaasInstance> => (inst.delete_warned_at ? {} : { delete_warned_at: new Date(now).toISOString() });

    if (todo.do === 'notice' && mailHours) {
      const d = todo.days;
      const ok = await this.mail(inst, `aviso_${d}`, {
        subject: d === 1 ? 'Mañana termina tu prueba: tus datos se borrarán' : `Quedan ${d} días de tu prueba`,
        kicker: 'Prueba gratuita', tone: d <= 3 ? 'warning' : 'normal',
        title: d === 1 ? 'Tu prueba termina mañana' : `Te quedan ${d} días de prueba`,
        paragraphs: [
          `Tu prueba en <strong>${inst.url}</strong> termina el <strong>${fmtDate(inst.trial_ends_at)}</strong>.`,
          `Si no contratas antes, la instalación se bloquea y <strong>todo lo que hayas guardado se borra de forma definitiva el ${deleteWhen}</strong>: ${PRODUCT[p].data}. No se puede recuperar.`,
          'Si contratas, sigues trabajando con todo lo que ya tienes, sin interrupción.',
        ],
        button: { label: 'Contratar y conservar mis datos', url: this.payLink(inst) },
      });
      if (ok) await this.patch(inst.id, { notices: { ...inst.notices, [String(d)]: new Date(now).toISOString() }, ...warned() });
      return;
    }

    if (todo.do === 'expire') {
      await this.patch(inst.id, { status: 'expired' });
      await this.log(inst.id, 'prueba_terminada');
      // Que la instalación lo sepa ya, sin esperar a su comprobación de cada hora.
      this.prov.of(p).restart(inst.slug).catch(() => undefined);
      return;
    }

    if ((todo.do === 'notice_expired' || todo.do === 'warn_delete') && mailHours) {
      // Si el aviso final no llegó a salir, se avisa ahora y el borrado espera al menos un día más.
      const postponed = todo.do === 'warn_delete' ? new Date(now + DAY + HOUR).toISOString() : inst.delete_after;
      const ok = await this.mail(inst, 'prueba_terminada', {
        subject: 'Tu prueba ha terminado: tus datos se van a borrar', kicker: 'Prueba gratuita', tone: 'warning', title: 'La prueba ha terminado',
        paragraphs: [
          `Tu instalación <strong>${inst.url}</strong> está bloqueada porque la prueba ha terminado.`,
          `<strong>Todos tus datos se borrarán de forma definitiva el ${fmtDate(postponed ?? inst.trial_ends_at)}.</strong> Después no se pueden recuperar.`,
          'Si contratas antes de esa fecha, se desbloquea al momento con todo lo que tenías.',
        ],
        button: { label: 'Contratar y conservar mis datos', url: this.payLink(inst) },
      });
      if (ok) await this.patch(inst.id, { notices: { ...inst.notices, expired: new Date(now).toISOString() }, delete_after: postponed, ...warned() });
      return;
    }

    if (todo.do === 'delete') await this.destroy(inst, 'sistema', { notify: true, reason: 'trial' });
  }

  // ── Borrado ─────────────────────────────────────────────────
  /** Borra la instalación entera en el servidor y deja aquí solo la constancia del borrado. */
  async destroy(inst: SaasInstance, actor: string, opts: { notify: boolean; reason: 'trial' | 'manual' }): Promise<SaasInstance> {
    if (inst.status === 'deleted') return inst;
    const everCreated = !!inst.url && !['pending_verification', 'waiting'].includes(inst.status);
    await this.patch(inst.id, { status: 'deleting' });
    let report: any = { slug: inst.slug, deleted: true, nothing_to_delete: true, at: new Date().toISOString() };
    if (everCreated || inst.status === 'failed' || inst.status === 'deleting') {
      try { report = await this.prov.of(this.productOf(inst)).remove(inst.slug); }
      catch (err: any) {
        if (err instanceof ProvisionerError && err.status === 404) report = { slug: inst.slug, deleted: true, already_gone: true, at: new Date().toISOString() };
        else {
          const first = !inst.provision_error?.startsWith('Borrado:');
          const failed = await this.patch(inst.id, { provision_error: `Borrado: ${err.message}` });
          await this.log(inst.id, 'borrado_fallido', { error: err.message }, actor);
          if (first) await this.tellOwner('No se ha podido borrar una instalación', 'El borrado ha fallado y se volverá a intentar', [`<strong>${inst.slug}</strong>: ${err.message}`, 'Se reintenta cada hora. Si sigue fallando, bórrala a mano en el servidor: instancia borrar ' + inst.slug + ' ' + inst.slug]);
          if (actor !== 'sistema') throw new ServiceUnavailableException(`No se ha podido borrar: ${err.message}`);
          return failed;
        }
      }
    }
    if (report?.deleted === false) {
      await this.log(inst.id, 'borrado_incompleto', report, actor);
      await this.tellOwner('Borrado incompleto', 'Han quedado restos de una instalación', [`<strong>${inst.slug}</strong>: contenedores ${report.containers_left}, volúmenes ${report.volumes_left}, redes ${report.networks_left}.`, 'Se volverá a intentar en la próxima hora.']);
      if (actor !== 'sistema') throw new ServiceUnavailableException('El borrado ha dejado restos; se volverá a intentar.');
      return this.get(inst.id);
    }

    if (opts.notify && inst.email) {
      await this.notifications.sendSaasEmail({
        to: inst.email, subject: 'Tus datos han sido borrados', kicker: 'Prueba gratuita', title: 'Instalación y datos borrados',
        paragraphs: [
          opts.reason === 'trial' ? `La prueba de <strong>${inst.url ?? inst.slug}</strong> terminó sin contratación y, como te avisamos, hemos borrado la instalación.` : `Hemos borrado la instalación <strong>${inst.url ?? inst.slug}</strong>.`,
          'Se ha eliminado de forma definitiva la base de datos, los ficheros y las cuentas de usuario. No conservamos copia.',
          'Si más adelante quieres usar el programa, escríbenos.',
        ],
        button: { label: 'Escribirnos', url: `mailto:${this.ownerEmail() || inst.email}` },
      });
    }
    const done = await this.patch(inst.id, {
      status: 'deleted', deleted_at: new Date().toISOString(), deletion_report: report,
      name: null, company: null, email: null, phone: null, email_domain: null, consent_ip: null, url: null,
      license_key: null, verify_token_hash: null, provision_error: null, stripe_subscription_id: null,
    });
    await this.log(inst.id, 'borrada', { reason: opts.reason, report }, actor);
    return done;
  }

  // ── Licencia: activar, suspender, ampliar ───────────────────
  private async pushLicense(inst: SaasInstance) {
    if (!inst.license_key || !inst.url) return;
    try { await this.prov.of(this.productOf(inst)).setLicense(inst.slug, inst.license_key); }
    catch (err: any) { this.logger.warn(`licencia de ${inst.slug} no entregada (${err.message}); la recogerá sola en su próxima comprobación`); }
  }

  /** Pasa la instalación a suscripción hasta la fecha dada (cobro recibido o activación a mano). */
  async activate(id: string, validUntil: Date, actor: string, detail: Record<string, unknown> = {}): Promise<SaasInstance> {
    const inst = await this.get(id);
    if (['deleted', 'deleting', 'pending_verification', 'waiting'].includes(inst.status)) throw new BadRequestException('Esta instalación no se puede activar en su estado actual.');
    if (Number.isNaN(validUntil.getTime()) || validUntil.getTime() <= Date.now()) throw new BadRequestException('La fecha de fin de la licencia tiene que ser futura.');
    const license = this.issueFor(inst, 'subscription', validUntil);
    const updated = await this.patch(id, { status: inst.status === 'provisioning' || inst.status === 'failed' ? inst.status : 'active',
      license_key: license, license_kind: 'subscription', license_valid_until: validUntil.toISOString(), delete_after: null, suspended_reason: null, notices: {}, delete_warned_at: null });
    await this.log(id, 'licencia_activada', { valid_until: validUntil.toISOString(), ...detail }, actor);
    await this.pushLicense(updated);
    return updated;
  }

  async suspend(id: string, reason: 'payment' | 'manual', actor: string): Promise<SaasInstance> {
    const inst = await this.get(id);
    if (!['trial', 'active', 'expired'].includes(inst.status)) return inst;
    const updated = await this.patch(id, { status: 'suspended', suspended_reason: reason });
    await this.log(id, 'suspendida', { reason }, actor);
    this.prov.of(this.productOf(inst)).restart(inst.slug).catch(() => undefined); // para que lo compruebe ya
    return updated;
  }

  async resume(id: string, actor: string): Promise<SaasInstance> {
    const inst = await this.get(id);
    if (inst.status !== 'suspended') throw new BadRequestException('La instalación no está suspendida.');
    const valid = !!inst.license_valid_until && Date.parse(inst.license_valid_until) > Date.now();
    const status: SaasStatus = inst.license_kind === 'trial' ? (valid ? 'trial' : 'expired') : 'active';
    const updated = await this.patch(id, { status, suspended_reason: null });
    await this.log(id, 'reanudada', {}, actor);
    this.prov.of(this.productOf(inst)).restart(inst.slug).catch(() => undefined);
    return updated;
  }

  async extendTrial(id: string, days: number, actor: string): Promise<SaasInstance> {
    const inst = await this.get(id);
    if (inst.license_kind !== 'trial' || !['trial', 'expired'].includes(inst.status)) throw new BadRequestException('Solo se puede ampliar una prueba en marcha o recién terminada.');
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new BadRequestException('Indica entre 1 y 90 días.');
    const from = Math.max(Date.now(), Date.parse(inst.trial_ends_at ?? ''));
    const ends = new Date(from + days * DAY), deleteAfter = new Date(ends.getTime() + this.graceDays() * DAY);
    const license = this.issueFor(inst, 'trial', ends, deleteAfter);
    const updated = await this.patch(id, { status: 'trial', license_key: license, license_valid_until: ends.toISOString(), trial_ends_at: ends.toISOString(), delete_after: deleteAfter.toISOString(), notices: {}, delete_warned_at: null });
    await this.log(id, 'prueba_ampliada', { days, until: ends.toISOString() }, actor);
    await this.pushLicense(updated);
    await this.mail(updated, 'prueba_ampliada', { subject: 'Hemos ampliado tu prueba', kicker: 'Prueba gratuita', title: `Tienes ${days} días más`,
      paragraphs: [`Tu prueba en <strong>${inst.url}</strong> termina ahora el <strong>${fmtDate(updated.trial_ends_at)}</strong>.`, 'Si para entonces no has contratado, los datos se borrarán de forma definitiva. Te avisaremos antes.'],
      button: { label: 'Entrar en mi instalación', url: this.accessLink(updated) } });
    return updated;
  }

  // ── Lo que pregunta cada instalación ────────────────────────
  /** Respuesta a la comprobación periódica de licencia de una instalación. */
  async verifyLicense(token: string) {
    const payload = this.licenses.verify(token);
    if (!payload) return { status: 'revoked', reason: 'invalid' };
    const inst = await this.find(payload.instance_id);
    if (!inst || ['deleted', 'deleting'].includes(inst.status)) return { status: 'revoked', reason: 'suspended' };
    if (inst.status === 'suspended') return { status: 'revoked', reason: inst.suspended_reason === 'payment' ? 'payment' : 'suspended', delete_after: null };
    const valid = !!inst.license_valid_until && Date.parse(inst.license_valid_until) > Date.now();
    return {
      status: valid ? 'valid' : 'expired',
      // Si aquí hay una licencia más nueva (cobro, ampliación), la instalación la adopta.
      license_key: inst.license_key && inst.license_key !== token ? inst.license_key : undefined,
      delete_after: inst.license_kind === 'trial' ? inst.delete_after : null,
    };
  }

  /** La instalación identifica quién es con su licencia (vale aunque esté caducada). */
  async byLicense(token: string): Promise<SaasInstance | null> {
    const payload = this.licenses.verify(token);
    if (!payload) return null;
    const inst = await this.find(payload.instance_id);
    return inst && !['deleted', 'deleting'].includes(inst.status) ? inst : null;
  }

  private readonly recoverHits = new Map<string, number[]>();
  /** Recuperar contraseña: la instalación no tiene correo propio, así que lo envía este servidor. Solo al titular. */
  async recoverPassword(token: string, email: string): Promise<{ ok: true }> {
    const inst = await this.byLicense(token);
    const wanted = String(email ?? '').trim().toLowerCase();
    // A quien lo pide nunca se le dice si el correo existe; al proveedor sí le queda apuntado por qué no salió.
    if (!inst) { this.logger.warn('recuperación de contraseña: la licencia recibida no es de ninguna instalación en vigor'); return { ok: true }; }
    if (!inst.email || inst.email.toLowerCase() !== wanted) {
      await this.log(inst.id, 'recuperacion_no_enviada', { reason: 'El correo escrito no es el del titular: solo el titular puede recuperar la contraseña por esta vía.' });
      return { ok: true };
    }
    const hits = (this.recoverHits.get(inst.id) ?? []).filter(t => Date.now() - t < HOUR);
    if (hits.length >= 3) { await this.log(inst.id, 'recuperacion_no_enviada', { reason: 'Más de 3 peticiones en una hora.' }); return { ok: true }; }
    hits.push(Date.now()); this.recoverHits.set(inst.id, hits);
    try {
      const link = await this.prov.of(this.productOf(inst)).accessLink(inst.slug, 'recovery');
      await this.mail(inst, 'recuperar_contrasena', { subject: 'Crea una contraseña nueva', kicker: 'Tu instalación', title: 'Recuperar el acceso',
        paragraphs: [`Has pedido cambiar la contraseña de <strong>${inst.url}</strong>.`, 'Pulsa el botón para crear una nueva. Si no lo has pedido tú, no hagas nada: tu contraseña sigue siendo la misma.'],
        button: { label: 'Crear contraseña nueva', url: link.url }, note: 'El enlace caduca en 1 hora y solo sirve una vez.' });
    } catch (err: any) { this.logger.warn(`recuperación de ${inst.slug}: ${err.message}`); await this.log(inst.id, 'recuperacion_no_enviada', { reason: `No se pudo crear el enlace: ${err.message}` }); }
    return { ok: true };
  }

  /** Dirección para que el titular fije su contraseña y entre (se genera en el momento del clic). */
  async ownerEntryUrl(inst: SaasInstance): Promise<string> {
    if (!['trial', 'active'].includes(inst.status) || !inst.url) throw new BadRequestException('La instalación no está disponible.');
    return (await this.prov.of(this.productOf(inst)).accessLink(inst.slug, 'recovery')).url;
  }

  // ── Panel ───────────────────────────────────────────────────
  private view(i: SaasInstance) {
    const { license_key, verify_token_hash, email_hash, ...rest } = i as any;
    void license_key; void verify_token_hash; void email_hash;
    return { ...rest, product: this.productOf(i), plan: this.planOf(i), plan_name: planName(this.productOf(i), this.planOf(i)), days_left: i.license_kind === 'trial' && ['trial'].includes(i.status) ? daysLeft(i.trial_ends_at) : i.status === 'active' ? daysLeft(i.license_valid_until) : null };
  }

  /** Qué tiene y qué le falta a un producto para poder dar altas. */
  private productSetup(p: SaasProduct, productsOk: boolean, plansOk = false) {
    return {
      plans_table: plansOk,
      plans: (PRODUCT[p].plans ?? []).map(d => ({ key: d.key, name: d.name, includes: d.includes, default_users: defaultUsers(p, d.key), suggested: d.suggested,
        stripe: !!penv(p, 'STRIPE_PRICE_ID', d.key), available: d.key === 'base' || plansOk })),
      key: p, name: PRODUCT[p].name, users: PRODUCT[p].users, default_users: defaultUsers(p), suggested: PRODUCT[p].suggested,
      table: p === 'oneway' || productsOk, provisioner: this.prov.configured(p), license_key: this.licenses.configured(p), domain: this.domain(p),
      stripe: !!penv(p, 'STRIPE_PRICE_ID') && !!this.env('SAAS_STRIPE_WEBHOOK_SECRET'), trial_days: this.trialDays(p),
      ready: (p === 'oneway' || productsOk) && this.configured(p),
      env: { url: envName(p, 'PROV_URL'), secret: envName(p, 'PROV_SECRET'), domain: envName(p, 'INSTANCE_DOMAIN') },
    };
  }

  async overview() {
    const ready = await this.isReady();
    const productsOk = ready && (await this.productsReady());
    const setup = { table: ready, provisioner: this.prov.configured(), license_key: this.licenses.configured(), domain: this.domain(), stripe: !!this.env('SAAS_STRIPE_PRICE_ID') && !!this.env('SAAS_STRIPE_WEBHOOK_SECRET'),
      trial_days: this.trialDays(), grace_days: this.graceDays(), form_url: `${this.appUrl()}/api/saas/formulario.js`, missing: ready ? null : MISSING };
    const plansOk = productsOk && (await this.plansReady());
    const products = PRODUCTS.map(p => ({ ...this.productSetup(p, productsOk, plansOk), capacity: null as ProvCapacity | null }));
    if (!ready) return { setup, products, instances: [], capacity: null };
    const { data } = await this.sb.from(T).select('*').order('created_at', { ascending: false }).limit(500);
    await Promise.all(products.map(async pr => {
      if (!pr.provisioner) return;
      try { pr.capacity = await this.prov.of(pr.key).capacity(); } catch { pr.capacity = null; }
    }));
    const bounced: Map<string, any> = await this.bounced().catch(() => new Map());
    const flag = (i: SaasInstance) => { const b = bounced.get(i.id); return b && b.email === String(i.email ?? '').toLowerCase() ? { mail_bounced: { reason: b.reason, at: b.at } } : {}; };
    return { setup, products, instances: ((data ?? []) as SaasInstance[]).map(i => ({ ...this.view(i), ...flag(i) })), capacity: products[0].capacity };
  }

  async detail(id: string) {
    const inst = await this.get(id);
    const [{ data: events }, { data: payments }] = await Promise.all([
      this.sb.from('saas_events').select('*').eq('instance_id', id).order('created_at', { ascending: false }).limit(100),
      this.sb.from('saas_payments').select('*, invoice:invoices(id, invoice_number, total, status)').eq('instance_id', id).order('created_at', { ascending: false }).limit(50),
    ]);
    let server: ProvStatus | null = null;
    const p = this.productOf(inst);
    if (inst.url && this.prov.configured(p) && inst.status !== 'deleted') { try { server = await this.prov.of(p).status(inst.slug); } catch { server = null; } }
    const b: any = (await this.bounced().catch(() => new Map())).get(id);
    const mail_bounced = b && b.email === String(inst.email ?? '').toLowerCase() ? { reason: b.reason, at: b.at } : null;
    return { instance: { ...this.view(inst), ...(mail_bounced ? { mail_bounced } : {}) }, events: events ?? [], payments: payments ?? [], server };
  }

  /**
   * Alta a mano desde el panel: sin formulario ni confirmación de correo.
   * `product` elige el programa; `months` (o `until`) la da de alta ya pagada, sin prueba ni fecha de borrado;
   * `max_users` es el tope de usuarios que irá en la licencia (solo Wayp).
   */
  async createManual(body: any, actor: string): Promise<SaasInstance> {
    if (!(await this.isReady())) throw new BadRequestException(MISSING);
    const p = productOf(body?.product);
    const productsOk = await this.productsReady();
    if (p !== 'oneway' && !productsOk) throw new BadRequestException(MISSING_PRODUCTS);
    if (!this.configured(p)) throw new ServiceUnavailableException(`Falta configurar el servidor de instalaciones de ${PRODUCT[p].name}.`);
    // Cliente ya dado de alta en factuIGN: la licencia nace unida a su ficha (sus facturas, su portal y sus tickets) y hereda sus datos.
    let client: any = null;
    if (body?.client_id) {
      const { data: c } = await this.sb.from('clients').select('id, name, company, email, phone_whatsapp').eq('id', String(body.client_id)).eq('tenant_id', await this.ownerTenantId()).maybeSingle();
      if (!c) throw new BadRequestException('Ese cliente no existe.');
      client = c;
    }
    const name = (String(body?.name ?? '').trim() || String(client?.name ?? '').trim()).slice(0, 120), company = (String(body?.company ?? '').trim() || String(client?.company ?? '').trim()).slice(0, 160) || name;
    const email = (String(body?.email ?? '').trim() || String(client?.email ?? '').trim()).toLowerCase();
    if (client && !validEmail(email)) throw new BadRequestException('La ficha de ese cliente no tiene un correo válido: ponlo en su ficha o escríbelo aquí.');
    if (name.length < 2 || !validEmail(email)) throw new BadRequestException('Indica el nombre y un correo válido.');

    const plan = planOf(p, body?.plan);
    if (plan !== 'base' && !(await this.plansReady())) throw new BadRequestException(MISSING_PLANS);
    let users: number | null = null;
    if (PRODUCT[p].users) {
      users = body?.max_users === undefined || body?.max_users === null || body?.max_users === '' ? defaultUsers(p, plan) : validUsers(body.max_users);
      if (!users) throw new BadRequestException('El número de usuarios tiene que estar entre 1 y 500.');
    }
    let paidUntil: Date | null = null;
    if (body?.until) paidUntil = new Date(`${String(body.until).slice(0, 10)}T23:59:59Z`);
    else if (body?.months !== undefined && body?.months !== null && body?.months !== '' && Number(body.months) !== 0) {
      const months = Number(body.months);
      if (!Number.isInteger(months) || months < 1 || months > 36) throw new BadRequestException('Indica los meses ya pagados (1-36) o déjalo vacío para empezar en prueba.');
      paidUntil = new Date(); paidUntil.setMonth(paidUntil.getMonth() + months);
    }
    if (paidUntil && (Number.isNaN(paidUntil.getTime()) || paidUntil.getTime() <= Date.now())) throw new BadRequestException('La fecha de fin de la licencia tiene que ser futura.');

    const hash = emailHash(email, this.secret());
    const { data: existing } = await this.scope(this.sb.from(T).select('id, status').eq('email_hash', hash), p, productsOk).maybeSingle();
    if (existing && (existing as any).status !== 'deleted') throw new BadRequestException(`Ya hay una instalación de ${PRODUCT[p].name} con ese correo.`);
    if (existing) await this.sb.from(T).delete().eq('id', (existing as any).id); // constancia de una prueba antigua: el proveedor decide repetir
    const { data, error } = await this.sb.from(T).insert({ tenant_id: await this.ownerTenantId(), slug: await this.freeSlug(company, p), status: 'pending_verification', name, company, email,
      phone: (String(body?.phone ?? '').trim() || String(client?.phone_whatsapp ?? '').trim()).slice(0, 30) || null, ...(client ? { client_id: client.id } : {}), email_hash: hash, email_domain: email.split('@')[1], source: 'panel', consent_text: 'Alta hecha por el proveedor desde el panel.',
      ...(productsOk ? { product: p, max_users: users } : {}),
      ...(plan !== 'base' ? { plan } : {}),
      ...(paidUntil ? { license_kind: 'subscription', license_valid_until: paidUntil.toISOString() } : {}) }).select().single();
    if (error) throw new BadRequestException(error.message);
    await this.log((data as any).id, 'alta_manual', { product: p, ...(PRODUCT[p].plans ? { plan } : {}), ...(paidUntil ? { paid_until: paidUntil.toISOString() } : {}), ...(users ? { max_users: users } : {}) }, actor);
    return this.provision((data as any).id, actor);
  }

  /** Cambia el tope de usuarios de una instalación de Wayp: se emite la licencia de nuevo y se le entrega. */
  async setUsers(id: string, value: unknown, actor: string): Promise<SaasInstance> {
    const inst = await this.get(id);
    const p = this.productOf(inst);
    if (!PRODUCT[p].users) throw new BadRequestException(`${PRODUCT[p].name} no lleva tope de usuarios.`);
    if (!(await this.productsReady())) throw new BadRequestException(MISSING_PRODUCTS);
    if (['deleted', 'deleting'].includes(inst.status)) throw new BadRequestException('Esta instalación ya no existe.');
    const users = validUsers(value);
    if (!users) throw new BadRequestException('El número de usuarios tiene que estar entre 1 y 500.');
    if (users === inst.max_users) return inst;
    const withUsers = { ...inst, max_users: users };
    let license: string | null = inst.license_key;
    if (inst.license_key && inst.license_kind && inst.license_valid_until) {
      license = this.issueFor(withUsers, inst.license_kind, new Date(inst.license_valid_until), inst.delete_after ? new Date(inst.delete_after) : null);
    }
    const updated = await this.patch(id, { max_users: users, license_key: license });
    await this.log(id, 'usuarios', { from: inst.max_users ?? null, to: users }, actor);
    if (!['pending_verification', 'waiting', 'provisioning', 'failed'].includes(updated.status)) await this.pushLicense(updated);
    return updated;
  }

  /**
   * Cambia el plan de una instalación (Wayp ↔ Wayp Pedidos): se emite la licencia de nuevo, con el plan dentro,
   * y se le entrega. Al subir de plan los usuarios pasan, como mínimo, a los que incluye el nuevo; al bajar, a los del nuevo.
   */
  async setPlan(id: string, value: unknown, actor: string): Promise<SaasInstance> {
    const inst = await this.get(id);
    const p = this.productOf(inst);
    if (!PRODUCT[p].plans) throw new BadRequestException(`${PRODUCT[p].name} tiene un único plan.`);
    if (!PRODUCT[p].plans!.some(d => d.key === value)) throw new BadRequestException('Ese plan no existe.');
    if (!(await this.plansReady())) throw new BadRequestException(MISSING_PLANS);
    if (['deleted', 'deleting'].includes(inst.status)) throw new BadRequestException('Esta instalación ya no existe.');
    const plan = value as SaasPlan, from = this.planOf(inst);
    if (plan === from) return inst;
    const users = this.usersAfterPlan(inst, plan);
    const next = { ...inst, plan, max_users: users };
    let license: string | null = inst.license_key;
    if (inst.license_key && inst.license_kind && inst.license_valid_until) {
      license = this.issueFor(next, inst.license_kind, new Date(inst.license_valid_until), inst.delete_after ? new Date(inst.delete_after) : null);
    }
    const updated = await this.patch(id, { plan, max_users: users, license_key: license });
    await this.log(id, 'plan', { from, to: plan, users }, actor);
    if (!['pending_verification', 'waiting', 'provisioning', 'failed'].includes(updated.status)) await this.pushLicense(updated);
    return updated;
  }
  /** Usuarios que quedan al cambiar de plan. */
  usersAfterPlan(inst: SaasInstance, plan: SaasPlan): number {
    const p = this.productOf(inst), inc = defaultUsers(p, plan) ?? 2, was = defaultUsers(p, this.planOf(inst)) ?? 2;
    const cur = inst.max_users ?? was;
    return inc >= was ? Math.max(cur, inc) : inc;
  }

  async retry(id: string, actor: string): Promise<SaasInstance> {
    const inst = await this.get(id);
    if (inst.status === 'waiting' || inst.status === 'pending_verification') return this.provision(id, actor);
    if (inst.status !== 'failed') throw new BadRequestException('Solo se reintenta una creación que ha fallado.');
    if (!inst.license_key) return this.provision(id, actor);
    try {
      const prov = this.prov.of(this.productOf(inst));
      const st = await prov.status(inst.slug);
      if (st.status === 'missing') await prov.create({ slug: inst.slug, email: inst.email!, name: inst.name ?? '', company: inst.company ?? inst.slug, license_key: inst.license_key });
      else if (st.status !== 'ready') await prov.retry(inst.slug);
    } catch (err: any) { throw new ServiceUnavailableException(`No se ha podido reintentar: ${err.message}`); }
    await this.log(id, 'reintento', {}, actor);
    return this.patch(id, { status: 'provisioning', provision_error: null });
  }

  async power(id: string, on: boolean, actor: string): Promise<SaasInstance> {
    const inst = await this.get(id);
    if (!inst.url || ['deleted', 'deleting', 'provisioning'].includes(inst.status)) throw new BadRequestException('La instalación no está creada.');
    const prov = this.prov.of(this.productOf(inst));
    try { on ? await prov.start(inst.slug) : await prov.stop(inst.slug); }
    catch (err: any) { throw new ServiceUnavailableException(err.message); }
    await this.log(id, on ? 'arrancada' : 'parada', {}, actor);
    return this.patch(id, { stopped: !on });
  }

  async backup(id: string, actor: string) {
    const inst = await this.get(id);
    if (!inst.url) throw new BadRequestException('La instalación no está creada.');
    try { const r = await this.prov.of(this.productOf(inst)).backup(inst.slug); await this.log(id, 'copia', r, actor); return r; }
    catch (err: any) { throw new ServiceUnavailableException(err.message); }
  }

  /** Entrar en la plataforma del cliente como su titular. Queda anotado en su historial. */
  async enterAs(id: string, actor: string): Promise<{ url: string }> {
    const inst = await this.get(id);
    if (!inst.url || ['deleted', 'deleting', 'provisioning', 'failed'].includes(inst.status)) throw new BadRequestException('La instalación no está disponible.');
    try {
      const link = await this.prov.of(this.productOf(inst)).accessLink(inst.slug, 'magiclink');
      await this.log(id, 'acceso_del_proveedor', {}, actor);
      return { url: link.url };
    } catch (err: any) { throw new ServiceUnavailableException(err.message); }
  }

  /**
   * Cambia el correo del titular: dentro de su instalación (el usuario con el que entra) y aquí.
   * Primero la instalación; si falla, aquí no cambia nada. Después se le envía el acceso al correo nuevo.
   */
  async setEmail(id: string, value: unknown, actor: string) {
    const inst = await this.get(id);
    if (['deleted', 'deleting'].includes(inst.status)) throw new BadRequestException('Esta instalación ya no existe.');
    if (inst.status === 'provisioning') throw new BadRequestException('La instalación se está creando: espera a que termine.');
    const email = String(value ?? '').trim().toLowerCase();
    if (!validEmail(email)) throw new BadRequestException('Escribe un correo válido.');
    if (email === String(inst.email ?? '').toLowerCase()) throw new BadRequestException('Ese ya es su correo.');
    const p = this.productOf(inst), productsOk = await this.productsReady();
    const hash = emailHash(email, this.secret());
    const { data: other } = await this.scope(this.sb.from(T).select('id, status').eq('email_hash', hash).neq('id', id), p, productsOk).maybeSingle();
    if (other && (other as any).status !== 'deleted') throw new BadRequestException(`Ya hay otra instalación de ${PRODUCT[p].name} con ese correo.`);
    if (other) await this.sb.from(T).delete().eq('id', (other as any).id);
    const created = !!inst.url && !['pending_verification', 'waiting', 'failed'].includes(inst.status);
    if (created) {
      try { await this.prov.of(p).setEmail(inst.slug, email); }
      catch (err: any) {
        const old = /no existe|404/.test(String(err.message)) && err.status === 404;
        throw new BadRequestException(old ? 'El servidor de instalaciones todavía no sabe cambiar el correo: hay que actualizarlo (git pull y actualizar.sh) y volver a probar.' : `No se ha podido cambiar en su instalación, así que no se ha cambiado nada: ${err.message}`);
      }
    }
    const updated = await this.patch(id, { email, email_hash: hash, email_domain: email.split('@')[1] });
    await this.log(id, 'correo_cambiado', { in_installation: created }, actor);
    let sent = false;
    if (['trial', 'active'].includes(updated.status)) sent = (await this.resendAccess(id, actor)).ok;
    return { ...this.view(updated), access_sent: sent };
  }

  // ── Correos que no llegan ───────────────────────────────────
  /**
   * Mira en el buzón del remitente los avisos de «no entregado» de los últimos días. Si el destinatario es el
   * titular de una instalación, queda en su historial y se avisa al proveedor: el panel deja de decir solo «enviado».
   */
  @Cron('0 */10 * * * *')
  async watchBounces(): Promise<number> {
    if (!(await this.isReady())) return 0;
    const smtp = this.env('SMTP_HOST');
    const host = this.env('IMAP_HOST') || (smtp ? smtp.replace(/^smtp\./i, 'imap.') : '');
    const user = this.env('IMAP_USER') || this.env('SMTP_USER'), pass = this.env('IMAP_PASS') || this.env('SMTP_PASS');
    if (!host || !user || !pass) return 0;
    const { data: live } = await this.sb.from(T).select('id, email, slug, company, url').not('status', 'in', '(deleted,deleting)').not('email', 'is', null);
    const byEmail = new Map<string, any>();
    for (const i of (live ?? []) as any[]) byEmail.set(String(i.email).toLowerCase(), i);
    if (!byEmail.size) return 0;
    const client = new ImapFlow({ host, port: Number(this.env('IMAP_PORT')) || 993, secure: true, auth: { user, pass }, logger: false, socketTimeout: 60000 });
    let found = 0;
    const told = new Set<string>(); // un solo aviso por instalación en cada pasada
    try {
      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      try {
        const ids = await client.search({ since: new Date(Date.now() - 3 * DAY) });
        if (!ids || !ids.length) return 0;
        const suspects: number[] = [];
        for await (const m of client.fetch(ids, { envelope: true })) {
          if (looksLikeBounce(m.envelope?.from?.[0]?.address ?? '', m.envelope?.subject ?? '')) suspects.push(m.seq);
        }
        for (const seq of suspects.slice(-40)) {
          const m: any = await client.fetchOne(String(seq), { source: true, envelope: true });
          if (!m?.source) continue;
          const parsed = await simpleParser(m.source);
          const extra = (parsed.attachments ?? []).filter(a => /delivery-status|rfc822-headers|text\//i.test(a.contentType)).map(a => a.content.toString('utf8')).join('\n');
          const b = parseBounce(`${parsed.text ?? ''}\n${extra}`);
          const inst = b ? byEmail.get(b.to) : null;
          if (!b || !inst) continue;
          const ref = String(parsed.messageId ?? m.envelope?.messageId ?? `${seq}-${parsed.date?.toISOString()}`).slice(0, 200);
          const { data: seen } = await this.sb.from('saas_events').select('id').eq('instance_id', inst.id).eq('type', 'correo_rebotado').eq('detail->>ref', ref).limit(1);
          if ((seen ?? []).length) continue;
          await this.log(inst.id, 'correo_rebotado', { ref, email: b.to, reason: b.reason, at: (parsed.date ?? new Date()).toISOString() });
          found++;
          if (told.has(inst.id)) continue;
          told.add(inst.id);
          await this.tellOwner(`Un correo a ${inst.company ?? inst.slug} no ha llegado`, 'Correo no entregado',
            [`Un correo enviado al titular de <strong>${inst.company ?? inst.slug}</strong> (${b.to}) ha sido devuelto.`, `Motivo: ${b.reason}`, 'Si la dirección está mal, cámbiala en el panel con «Cambiar correo»: se cambia también en su instalación y se le reenvía el acceso.']);
        }
      } finally { lock.release(); }
    } catch (err: any) { this.logger.warn(`correos devueltos: ${err.message}`); }
    finally { try { await client.logout(); } catch { /* ya cerrado */ } }
    return found;
  }

  /** Instalaciones cuyo correo actual ha devuelto algún mensaje en los últimos 14 días. */
  private async bounced(): Promise<Map<string, { reason: string; at: string }>> {
    const map = new Map<string, { reason: string; at: string; email: string }>();
    const { data } = await this.sb.from('saas_events').select('instance_id, detail, created_at').eq('type', 'correo_rebotado').gte('created_at', new Date(Date.now() - 14 * DAY).toISOString()).order('created_at', { ascending: true }).limit(500);
    for (const e of (data ?? []) as any[]) map.set(e.instance_id, { reason: String(e.detail?.reason ?? ''), at: e.detail?.at ?? e.created_at, email: String(e.detail?.email ?? '').toLowerCase() });
    return map as any;
  }

  async resendAccess(id: string, actor: string) {
    const inst = await this.get(id);
    if (!['trial', 'active'].includes(inst.status)) throw new BadRequestException('La instalación no está en marcha.');
    const ok = await this.mail(inst, 'acceso', { subject: 'Tu acceso a la instalación', kicker: 'Tu instalación', title: 'Entra cuando quieras',
      paragraphs: [`Tu instalación está en <strong>${inst.url}</strong> y tu usuario es ${inst.email}.`, 'Con el botón puedes crear una contraseña nueva y entrar.'], button: { label: 'Crear contraseña y entrar', url: this.accessLink(inst) } });
    await this.log(id, 'acceso_reenviado', { ok }, actor);
    return { ok };
  }

  async remove(id: string, confirm: string, notify: boolean, actor: string): Promise<SaasInstance> {
    const inst = await this.get(id);
    if (confirm !== inst.slug) throw new BadRequestException('Escribe el nombre exacto de la instalación para confirmar el borrado.');
    return this.destroy(inst, actor, { notify, reason: 'manual' });
  }
}
