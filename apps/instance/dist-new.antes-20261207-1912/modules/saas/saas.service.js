"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var SaasService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.SaasService = exports.CONSENT_TEXT = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const supabase_js_1 = require("@supabase/supabase-js");
const crypto_1 = require("crypto");
const supabase_provider_1 = require("../../config/supabase.provider");
const notifications_service_1 = require("../notifications/notifications.service");
const saas_licenses_service_1 = require("./saas-licenses.service");
const provisioner_client_1 = require("./provisioner.client");
const saas_util_1 = require("./saas.util");
const T = 'saas_instances';
const MISSING = 'Las licencias de clientes todavía no están disponibles: falta ejecutar en Supabase la migración 034_saas.sql.';
exports.CONSENT_TEXT = 'Acepto las condiciones de la prueba gratuita y entiendo que, si no contrato, a los {days} días se borrarán todos mis datos de forma irreversible.';
let SaasService = SaasService_1 = class SaasService {
    sb;
    notifications;
    licenses;
    prov;
    logger = new common_1.Logger(SaasService_1.name);
    ready = null;
    ownerTenant = null;
    ipHits = new Map();
    running = false;
    constructor(sb, notifications, licenses, prov) {
        this.sb = sb;
        this.notifications = notifications;
        this.licenses = licenses;
        this.prov = prov;
    }
    env(k) { return String(process.env[k] ?? '').trim(); }
    num(k, def) { const n = Number(this.env(k)); return this.env(k) !== '' && Number.isFinite(n) && n >= 0 ? n : def; }
    trialDays() { return this.num('SAAS_TRIAL_DAYS', 14) || 14; }
    graceDays() { return this.num('SAAS_GRACE_DAYS', 0); }
    domain() { return this.env('SAAS_INSTANCE_DOMAIN').toLowerCase(); }
    appUrl() { return this.env('APP_URL').replace(/\/+$/, ''); }
    secret() { return this.env('JWT_SECRET'); }
    ownerEmail() { return this.env('SAAS_NOTIFY_EMAIL') || this.env('LEAD_NOTIFY_EMAIL'); }
    consentText() { return exports.CONSENT_TEXT.replace('{days}', String(this.trialDays())); }
    configured() { return this.prov.configured() && this.licenses.configured() && !!this.domain(); }
    async isReady() {
        if (this.ready)
            return true;
        const { error } = await this.sb.from(T).select('id').limit(1);
        this.ready = !error;
        return this.ready;
    }
    async ownerTenantId() {
        if (this.env('SAAS_OWNER_TENANT_ID'))
            return this.env('SAAS_OWNER_TENANT_ID');
        if (this.ownerTenant)
            return this.ownerTenant;
        const { data } = await this.sb.from('tenants').select('id').order('created_at', { ascending: true }).limit(1).maybeSingle();
        if (!data?.id)
            throw new common_1.ServiceUnavailableException('No hay ningún negocio configurado.');
        this.ownerTenant = data.id;
        return this.ownerTenant;
    }
    async get(id) {
        const { data } = await this.sb.from(T).select('*').eq('id', id).maybeSingle();
        if (!data)
            throw new common_1.NotFoundException('Instalación no encontrada');
        return data;
    }
    async find(id) {
        if (!/^[0-9a-f-]{36}$/i.test(String(id ?? '')))
            return null;
        const { data } = await this.sb.from(T).select('*').eq('id', id).maybeSingle();
        return data ?? null;
    }
    async patch(id, values) {
        const { data, error } = await this.sb.from(T).update({ ...values, updated_at: new Date().toISOString() }).eq('id', id).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data;
    }
    async log(instanceId, type, detail = {}, actor = 'sistema') {
        const { error } = await this.sb.from('saas_events').insert({ instance_id: instanceId, type, detail, actor });
        if (error)
            this.logger.warn(`evento ${type}: ${error.message}`);
    }
    async mail(inst, kind, opts) {
        if (!inst.email)
            return false;
        const ok = await this.notifications.sendSaasEmail({ to: inst.email, ...opts });
        await this.log(inst.id, ok ? 'correo' : 'correo_fallido', { kind, subject: opts.subject });
        return ok;
    }
    async tellOwner(subject, title, paragraphs, link = `${this.appUrl()}/licencias`) {
        const to = this.ownerEmail();
        if (!to)
            return;
        await this.notifications.sendSaasEmail({ to, subject, kicker: 'Licencias de clientes', title, paragraphs, button: { label: 'Abrir el panel de licencias', url: link } });
    }
    accessLink(inst) { return `${this.appUrl()}/api/saas/entrar?t=${(0, saas_util_1.signToken)(inst.id, 'entrar', this.secret(), 30 * saas_util_1.DAY)}`; }
    payLink(inst) { return `${this.appUrl()}/api/saas/contratar?t=${(0, saas_util_1.signToken)(inst.id, 'pagar', this.secret(), 60 * saas_util_1.DAY)}`; }
    async byAccessToken(token, purpose) {
        const id = (0, saas_util_1.readToken)(token, purpose, this.secret());
        return id ? this.find(id) : null;
    }
    throttleIp(ip) {
        const now = Date.now();
        const list = (this.ipHits.get(ip) ?? []).filter(t => now - t < saas_util_1.HOUR);
        if (list.length >= 5)
            throw new common_1.HttpException('Has hecho demasiadas solicitudes. Vuelve a intentarlo dentro de una hora.', 429);
        list.push(now);
        this.ipHits.set(ip, list);
        if (this.ipHits.size > 5000)
            this.ipHits.delete(this.ipHits.keys().next().value);
    }
    async freeSlug(company) {
        const base = (0, saas_util_1.slugify)(company);
        for (let i = 0; i < 40; i++) {
            const candidate = i === 0 ? base : `${base.slice(0, 26)}-${i + 1}`;
            if (!(0, saas_util_1.validSlug)(candidate))
                continue;
            const { data } = await this.sb.from(T).select('id').eq('slug', candidate).maybeSingle();
            if (!data)
                return candidate;
        }
        return `cliente-${(0, crypto_1.randomBytes)(4).toString('hex')}`;
    }
    async signup(input) {
        const done = { ok: true, message: 'Te hemos enviado un correo. Ábrelo y pulsa el botón para crear tu instalación.' };
        if (input.trap)
            return done;
        if (!(await this.isReady()) || !this.configured())
            throw new common_1.ServiceUnavailableException('El alta no está disponible en este momento.');
        const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
        const name = text(input.name, 120), company = text(input.company, 160) || name, phone = text(input.phone, 30);
        const email = String(input.email ?? '').trim().toLowerCase();
        if (name.length < 2)
            throw new common_1.BadRequestException('Escribe tu nombre.');
        if (!(0, saas_util_1.validEmail)(email))
            throw new common_1.BadRequestException('Escribe un correo válido.');
        if (input.consent !== true)
            throw new common_1.BadRequestException('Para empezar la prueba hay que aceptar las condiciones.');
        const domain = email.split('@')[1];
        if ((0, saas_util_1.isDisposable)(domain))
            throw new common_1.BadRequestException('Usa tu correo habitual: no se admiten correos temporales.');
        this.throttleIp(input.ip || 'desconocida');
        const since = new Date(Date.now() - saas_util_1.DAY).toISOString();
        const { count } = await this.sb.from(T).select('id', { count: 'exact', head: true }).gte('created_at', since);
        if ((count ?? 0) >= this.num('SAAS_MAX_SIGNUPS_DAY', 20)) {
            throw new common_1.HttpException('Hoy hemos recibido muchas solicitudes. Vuelve a intentarlo mañana.', 429);
        }
        const hash = (0, saas_util_1.emailHash)(email, this.secret());
        const { data: existing } = await this.sb.from(T).select('*').eq('email_hash', hash).maybeSingle();
        const token = (0, crypto_1.randomBytes)(32).toString('hex');
        const pending = { name, company, email, phone: phone || null, verify_token_hash: (0, saas_util_1.sha256)(token), verify_expires_at: new Date(Date.now() + 2 * saas_util_1.DAY).toISOString(),
            consent_at: new Date().toISOString(), consent_ip: input.ip || null, consent_text: this.consentText(), marketing: input.marketing === true };
        let inst;
        if (existing) {
            const ex = existing;
            if (ex.status === 'pending_verification') {
                inst = await this.patch(ex.id, pending);
            }
            else {
                if (ex.status === 'deleted') {
                    await this.notifications.sendSaasEmail({ to: email, subject: 'Tu prueba gratuita ya terminó', kicker: 'Prueba gratuita', title: 'Ya disfrutaste de la prueba',
                        paragraphs: ['Con este correo ya se hizo una prueba gratuita, y solo hay una por persona.', 'Si quieres contratar el programa, escríbenos y lo dejamos listo.'],
                        button: { label: 'Escribirnos', url: `mailto:${this.ownerEmail() || email}` } });
                }
                else {
                    await this.mail(ex, 'ya_existe', { subject: 'Ya tienes tu instalación', kicker: 'Prueba gratuita', title: 'Tu instalación ya existe',
                        paragraphs: ['Has vuelto a pedir la prueba, pero con este correo ya tienes una instalación.', ex.url ? `Tu dirección es <strong>${ex.url}</strong>.` : 'Se está preparando: te avisaremos en cuanto esté lista.'],
                        button: ex.url && ['trial', 'active'].includes(ex.status) ? { label: 'Entrar en mi instalación', url: this.accessLink(ex) } : undefined });
                }
                return done;
            }
        }
        else {
            if (!(0, saas_util_1.isFreeDomain)(domain)) {
                const { count: same } = await this.sb.from(T).select('id', { count: 'exact', head: true }).eq('email_domain', domain).neq('status', 'deleted');
                if ((same ?? 0) >= 3)
                    throw new common_1.BadRequestException('Tu empresa ya tiene varias pruebas en marcha. Escríbenos si necesitas otra.');
            }
            const { data, error } = await this.sb.from(T).insert({ ...pending, tenant_id: await this.ownerTenantId(), slug: await this.freeSlug(company), status: 'pending_verification', email_hash: hash, email_domain: domain, source: 'form' }).select().single();
            if (error)
                throw new common_1.BadRequestException('No se ha podido registrar la solicitud. Vuelve a intentarlo.');
            inst = data;
            await this.log(inst.id, 'solicitud', { ip: input.ip, marketing: input.marketing === true });
        }
        const sent = await this.mail(inst, 'verificacion', {
            subject: 'Confirma tu correo para empezar la prueba', kicker: `Prueba gratuita de ${this.trialDays()} días`, title: 'Un clic y creamos tu instalación',
            paragraphs: [`Hola ${name.split(' ')[0]}, confirma que este correo es tuyo y prepararemos tu instalación privada.`, 'Tarda unos minutos; te avisaremos por correo cuando puedas entrar.'],
            button: { label: 'Confirmar y crear mi instalación', url: `${this.appUrl()}/api/saas/confirmar?t=${token}` },
            note: 'El enlace caduca en 48 horas. Si no has pedido la prueba, no hagas nada: no se creará nada.',
        });
        if (!sent)
            throw new common_1.ServiceUnavailableException('No hemos podido enviarte el correo de confirmación. Vuelve a intentarlo en unos minutos.');
        return done;
    }
    async byVerifyToken(token) {
        if (!/^[0-9a-f]{64}$/.test(String(token ?? '')))
            return null;
        const { data } = await this.sb.from(T).select('*').eq('verify_token_hash', (0, saas_util_1.sha256)(token)).maybeSingle();
        const inst = data;
        if (!inst || !inst.verify_expires_at || Date.parse(inst.verify_expires_at) < Date.now())
            return null;
        return inst;
    }
    async confirm(token) {
        const inst = await this.byVerifyToken(token);
        if (!inst)
            return { state: 'invalid' };
        if (inst.status !== 'pending_verification')
            return { state: 'already', instance: inst };
        await this.log(inst.id, 'correo_confirmado');
        const after = await this.provision(inst.id);
        return { state: after.status === 'waiting' ? 'waiting' : 'provisioning', instance: after };
    }
    async provision(id, actor = 'sistema') {
        let inst = await this.get(id);
        if (!['pending_verification', 'waiting', 'failed'].includes(inst.status))
            throw new common_1.BadRequestException('Esta instalación ya está creada o en marcha.');
        if (!this.configured())
            throw new common_1.ServiceUnavailableException('Falta configurar el servidor de instalaciones.');
        if (!inst.email)
            throw new common_1.BadRequestException('La instalación no tiene correo del titular.');
        let capacity;
        try {
            capacity = await this.prov.capacity();
        }
        catch (err) {
            inst = await this.patch(id, { status: 'failed', provision_error: err.message });
            await this.tellOwner('No se puede crear una instalación', 'El servidor de instalaciones no responde', [`No se ha podido crear la instalación de <strong>${inst.company ?? inst.email}</strong>: ${err.message}`, 'Cuando el servidor vuelva a responder, pulsa «Reintentar» en el panel.']);
            return inst;
        }
        if (!capacity.can_create) {
            const wasWaiting = inst.status === 'waiting';
            inst = await this.patch(id, { status: 'waiting', provision_error: null });
            if (!wasWaiting) {
                await this.log(id, 'lista_de_espera', { instances: capacity.instances, max: capacity.max_instances });
                await this.mail(inst, 'lista_de_espera', { subject: 'Estás en la lista de espera', kicker: 'Prueba gratuita', title: 'Correo confirmado: te avisamos enseguida',
                    paragraphs: ['Ahora mismo todas las plazas de prueba están ocupadas. Te hemos apuntado en la lista de espera.', 'En cuanto quede una libre crearemos tu instalación y te llegará un correo con el acceso. No tienes que hacer nada más.'] });
                await this.tellOwner('Lista de espera: no quedan plazas', 'Un cliente espera plaza de prueba', [`<strong>${inst.company ?? ''}</strong> (${inst.email}) ha confirmado su correo, pero el servidor está lleno: ${capacity.instances} de ${capacity.max_instances} instalaciones, ${capacity.mem_available_mb} MB de memoria libre.`, 'Borra alguna instalación terminada o sube el máximo; entrará sola cuando haya sitio.']);
            }
            return inst;
        }
        const trialEnds = new Date(Date.now() + this.trialDays() * saas_util_1.DAY);
        const deleteAfter = new Date(trialEnds.getTime() + this.graceDays() * saas_util_1.DAY);
        const license = this.licenses.issue({ instanceId: inst.id, tenantName: inst.company ?? inst.name ?? inst.slug, kind: 'trial', validUntil: trialEnds, deleteAfter });
        const url = `https://${inst.slug}.${this.domain()}`;
        inst = await this.patch(id, { status: 'provisioning', provision_error: null, url, license_key: license, license_kind: 'trial', license_valid_until: trialEnds.toISOString(),
            trial_ends_at: trialEnds.toISOString(), delete_after: deleteAfter.toISOString(), notices: {}, delete_warned_at: null, verify_token_hash: null });
        try {
            await this.prov.create({ slug: inst.slug, email: inst.email, name: inst.name ?? '', company: inst.company ?? inst.name ?? inst.slug, license_key: license });
            await this.log(id, 'creacion_iniciada', { slug: inst.slug }, actor);
        }
        catch (err) {
            inst = await this.patch(id, { status: 'failed', provision_error: err.message });
            await this.log(id, 'creacion_fallida', { error: err.message }, actor);
            await this.tellOwner('Ha fallado la creación de una instalación', 'No se ha podido crear la instalación', [`<strong>${inst.company ?? inst.email}</strong> (${inst.slug}): ${err.message}`, 'Puedes reintentarlo desde el panel.']);
        }
        return inst;
    }
    async watchProvisioning(inst) {
        let st;
        try {
            st = await this.prov.status(inst.slug);
        }
        catch {
            return;
        }
        if (st.status === 'ready') {
            const updated = await this.patch(inst.id, { status: 'trial', ready_at: new Date().toISOString(), provision_error: null });
            await this.log(inst.id, 'lista', { url: inst.url });
            await this.mail(updated, 'bienvenida', {
                subject: 'Tu instalación está lista', kicker: `Prueba gratuita de ${this.trialDays()} días`, title: 'Ya puedes entrar',
                paragraphs: [
                    `Tu instalación privada está en <strong>${inst.url}</strong>.`,
                    'Pulsa el botón para crear tu contraseña y entrar. Dentro, en Ajustes, puedes conectar tu WhatsApp, tu correo y tu cuenta de cobros.',
                    `La prueba termina el <strong>${(0, saas_util_1.fmtDate)(updated.trial_ends_at)}</strong>. Si para entonces no has contratado, la instalación se bloquea y <strong>todos tus datos se borran de forma definitiva</strong>${this.graceDays() ? ` el ${(0, saas_util_1.fmtDate)(updated.delete_after)}` : ' ese mismo día'}. Te avisaremos antes.`,
                ],
                button: { label: 'Crear mi contraseña y entrar', url: this.accessLink(updated) },
                note: `Guarda este correo: el botón te sirve para entrar durante toda la prueba. Tu usuario es ${inst.email}.`,
            });
            await this.tellOwner('Nueva prueba en marcha', 'Un cliente ha empezado la prueba', [`<strong>${inst.company ?? ''}</strong> — ${inst.name ?? ''} (${inst.email})`, `Instalación: ${inst.url}. Termina el ${(0, saas_util_1.fmtDate)(updated.trial_ends_at)}.`]);
            return;
        }
        if (st.status === 'failed' || Date.now() - Date.parse(inst.updated_at) > 45 * 60000) {
            const error = st.error || 'La creación no ha terminado a tiempo.';
            await this.patch(inst.id, { status: 'failed', provision_error: error });
            await this.log(inst.id, 'creacion_fallida', { error, step: st.step });
            await this.tellOwner('Ha fallado la creación de una instalación', 'La instalación no ha terminado de crearse', [`<strong>${inst.company ?? inst.email}</strong> (${inst.slug}), paso «${st.step ?? '?'}»: ${error}`, 'Pulsa «Reintentar» en el panel: continúa por donde se quedó.']);
        }
    }
    async tick() {
        if (this.running || !this.prov.configured() || !(await this.isReady()))
            return;
        this.running = true;
        try {
            const { data } = await this.sb.from(T).select('*').eq('status', 'provisioning').limit(20);
            for (const inst of (data ?? []))
                await this.watchProvisioning(inst);
        }
        catch (err) {
            this.logger.warn(`tick: ${err.message}`);
        }
        finally {
            this.running = false;
        }
    }
    async lifecycle(now = Date.now()) {
        if (!this.configured() || !(await this.isReady()))
            return;
        try {
            const { data } = await this.sb.from(T).select('*').in('status', ['trial', 'expired', 'deleting']);
            for (const inst of (data ?? [])) {
                try {
                    await this.step(inst, now);
                }
                catch (err) {
                    this.logger.error(`ciclo de ${inst.slug}: ${err.message}`);
                }
            }
            const { data: waiting } = await this.sb.from(T).select('id').eq('status', 'waiting').order('created_at', { ascending: true }).limit(3);
            for (const w of (waiting ?? [])) {
                const after = await this.provision(w.id);
                if (after.status === 'waiting')
                    break;
            }
            await this.sb.from(T).delete().eq('status', 'pending_verification').lt('created_at', new Date(now - 7 * saas_util_1.DAY).toISOString());
        }
        catch (err) {
            this.logger.error(`ciclo de vida: ${err.message}`);
        }
    }
    async step(inst, now) {
        if (inst.status === 'deleting') {
            await this.destroy(inst, 'sistema', { notify: true, reason: inst.license_kind === 'trial' ? 'trial' : 'manual' });
            return;
        }
        const todo = (0, saas_util_1.lifecycleStep)(inst, now);
        const hour = (0, saas_util_1.madridHour)(new Date(now));
        const mailHours = hour >= 8 && hour < 21;
        const deleteWhen = (0, saas_util_1.fmtDate)(inst.delete_after ?? inst.trial_ends_at);
        const warned = () => (inst.delete_warned_at ? {} : { delete_warned_at: new Date(now).toISOString() });
        if (todo.do === 'notice' && mailHours) {
            const d = todo.days;
            const ok = await this.mail(inst, `aviso_${d}`, {
                subject: d === 1 ? 'Mañana termina tu prueba: tus datos se borrarán' : `Quedan ${d} días de tu prueba`,
                kicker: 'Prueba gratuita', tone: d <= 3 ? 'warning' : 'normal',
                title: d === 1 ? 'Tu prueba termina mañana' : `Te quedan ${d} días de prueba`,
                paragraphs: [
                    `Tu prueba en <strong>${inst.url}</strong> termina el <strong>${(0, saas_util_1.fmtDate)(inst.trial_ends_at)}</strong>.`,
                    `Si no contratas antes, la instalación se bloquea y <strong>todo lo que hayas guardado se borra de forma definitiva el ${deleteWhen}</strong>: clientes, facturas, conversaciones y ficheros. No se puede recuperar.`,
                    'Si contratas, sigues trabajando con todo lo que ya tienes, sin interrupción.',
                ],
                button: { label: 'Contratar y conservar mis datos', url: this.payLink(inst) },
            });
            if (ok)
                await this.patch(inst.id, { notices: { ...inst.notices, [String(d)]: new Date(now).toISOString() }, ...warned() });
            return;
        }
        if (todo.do === 'expire') {
            await this.patch(inst.id, { status: 'expired' });
            await this.log(inst.id, 'prueba_terminada');
            this.prov.restart(inst.slug).catch(() => undefined);
            return;
        }
        if ((todo.do === 'notice_expired' || todo.do === 'warn_delete') && mailHours) {
            const postponed = todo.do === 'warn_delete' ? new Date(now + saas_util_1.DAY + saas_util_1.HOUR).toISOString() : inst.delete_after;
            const ok = await this.mail(inst, 'prueba_terminada', {
                subject: 'Tu prueba ha terminado: tus datos se van a borrar', kicker: 'Prueba gratuita', tone: 'warning', title: 'La prueba ha terminado',
                paragraphs: [
                    `Tu instalación <strong>${inst.url}</strong> está bloqueada porque la prueba ha terminado.`,
                    `<strong>Todos tus datos se borrarán de forma definitiva el ${(0, saas_util_1.fmtDate)(postponed ?? inst.trial_ends_at)}.</strong> Después no se pueden recuperar.`,
                    'Si contratas antes de esa fecha, se desbloquea al momento con todo lo que tenías.',
                ],
                button: { label: 'Contratar y conservar mis datos', url: this.payLink(inst) },
            });
            if (ok)
                await this.patch(inst.id, { notices: { ...inst.notices, expired: new Date(now).toISOString() }, delete_after: postponed, ...warned() });
            return;
        }
        if (todo.do === 'delete')
            await this.destroy(inst, 'sistema', { notify: true, reason: 'trial' });
    }
    async destroy(inst, actor, opts) {
        if (inst.status === 'deleted')
            return inst;
        const everCreated = !!inst.url && !['pending_verification', 'waiting'].includes(inst.status);
        await this.patch(inst.id, { status: 'deleting' });
        let report = { slug: inst.slug, deleted: true, nothing_to_delete: true, at: new Date().toISOString() };
        if (everCreated || inst.status === 'failed' || inst.status === 'deleting') {
            try {
                report = await this.prov.remove(inst.slug);
            }
            catch (err) {
                if (err instanceof provisioner_client_1.ProvisionerError && err.status === 404)
                    report = { slug: inst.slug, deleted: true, already_gone: true, at: new Date().toISOString() };
                else {
                    const first = !inst.provision_error?.startsWith('Borrado:');
                    const failed = await this.patch(inst.id, { provision_error: `Borrado: ${err.message}` });
                    await this.log(inst.id, 'borrado_fallido', { error: err.message }, actor);
                    if (first)
                        await this.tellOwner('No se ha podido borrar una instalación', 'El borrado ha fallado y se volverá a intentar', [`<strong>${inst.slug}</strong>: ${err.message}`, 'Se reintenta cada hora. Si sigue fallando, bórrala a mano en el servidor: instancia borrar ' + inst.slug + ' ' + inst.slug]);
                    if (actor !== 'sistema')
                        throw new common_1.ServiceUnavailableException(`No se ha podido borrar: ${err.message}`);
                    return failed;
                }
            }
        }
        if (report?.deleted === false) {
            await this.log(inst.id, 'borrado_incompleto', report, actor);
            await this.tellOwner('Borrado incompleto', 'Han quedado restos de una instalación', [`<strong>${inst.slug}</strong>: contenedores ${report.containers_left}, volúmenes ${report.volumes_left}, redes ${report.networks_left}.`, 'Se volverá a intentar en la próxima hora.']);
            if (actor !== 'sistema')
                throw new common_1.ServiceUnavailableException('El borrado ha dejado restos; se volverá a intentar.');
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
    async pushLicense(inst) {
        if (!inst.license_key || !inst.url)
            return;
        try {
            await this.prov.setLicense(inst.slug, inst.license_key);
        }
        catch (err) {
            this.logger.warn(`licencia de ${inst.slug} no entregada (${err.message}); la recogerá sola en su próxima comprobación`);
        }
    }
    async activate(id, validUntil, actor, detail = {}) {
        const inst = await this.get(id);
        if (['deleted', 'deleting', 'pending_verification', 'waiting'].includes(inst.status))
            throw new common_1.BadRequestException('Esta instalación no se puede activar en su estado actual.');
        if (Number.isNaN(validUntil.getTime()) || validUntil.getTime() <= Date.now())
            throw new common_1.BadRequestException('La fecha de fin de la licencia tiene que ser futura.');
        const license = this.licenses.issue({ instanceId: inst.id, tenantName: inst.company ?? inst.slug, kind: 'subscription', validUntil });
        const updated = await this.patch(id, { status: inst.status === 'provisioning' || inst.status === 'failed' ? inst.status : 'active',
            license_key: license, license_kind: 'subscription', license_valid_until: validUntil.toISOString(), delete_after: null, suspended_reason: null, notices: {}, delete_warned_at: null });
        await this.log(id, 'licencia_activada', { valid_until: validUntil.toISOString(), ...detail }, actor);
        await this.pushLicense(updated);
        return updated;
    }
    async suspend(id, reason, actor) {
        const inst = await this.get(id);
        if (!['trial', 'active', 'expired'].includes(inst.status))
            return inst;
        const updated = await this.patch(id, { status: 'suspended', suspended_reason: reason });
        await this.log(id, 'suspendida', { reason }, actor);
        this.prov.restart(inst.slug).catch(() => undefined);
        return updated;
    }
    async resume(id, actor) {
        const inst = await this.get(id);
        if (inst.status !== 'suspended')
            throw new common_1.BadRequestException('La instalación no está suspendida.');
        const valid = !!inst.license_valid_until && Date.parse(inst.license_valid_until) > Date.now();
        const status = inst.license_kind === 'trial' ? (valid ? 'trial' : 'expired') : 'active';
        const updated = await this.patch(id, { status, suspended_reason: null });
        await this.log(id, 'reanudada', {}, actor);
        this.prov.restart(inst.slug).catch(() => undefined);
        return updated;
    }
    async extendTrial(id, days, actor) {
        const inst = await this.get(id);
        if (inst.license_kind !== 'trial' || !['trial', 'expired'].includes(inst.status))
            throw new common_1.BadRequestException('Solo se puede ampliar una prueba en marcha o recién terminada.');
        if (!Number.isInteger(days) || days < 1 || days > 90)
            throw new common_1.BadRequestException('Indica entre 1 y 90 días.');
        const from = Math.max(Date.now(), Date.parse(inst.trial_ends_at ?? ''));
        const ends = new Date(from + days * saas_util_1.DAY), deleteAfter = new Date(ends.getTime() + this.graceDays() * saas_util_1.DAY);
        const license = this.licenses.issue({ instanceId: inst.id, tenantName: inst.company ?? inst.slug, kind: 'trial', validUntil: ends, deleteAfter });
        const updated = await this.patch(id, { status: 'trial', license_key: license, license_valid_until: ends.toISOString(), trial_ends_at: ends.toISOString(), delete_after: deleteAfter.toISOString(), notices: {}, delete_warned_at: null });
        await this.log(id, 'prueba_ampliada', { days, until: ends.toISOString() }, actor);
        await this.pushLicense(updated);
        await this.mail(updated, 'prueba_ampliada', { subject: 'Hemos ampliado tu prueba', kicker: 'Prueba gratuita', title: `Tienes ${days} días más`,
            paragraphs: [`Tu prueba en <strong>${inst.url}</strong> termina ahora el <strong>${(0, saas_util_1.fmtDate)(updated.trial_ends_at)}</strong>.`, 'Si para entonces no has contratado, los datos se borrarán de forma definitiva. Te avisaremos antes.'],
            button: { label: 'Entrar en mi instalación', url: this.accessLink(updated) } });
        return updated;
    }
    async verifyLicense(token) {
        const payload = this.licenses.verify(token);
        if (!payload)
            return { status: 'revoked', reason: 'invalid' };
        const inst = await this.find(payload.instance_id);
        if (!inst || ['deleted', 'deleting'].includes(inst.status))
            return { status: 'revoked', reason: 'suspended' };
        if (inst.status === 'suspended')
            return { status: 'revoked', reason: inst.suspended_reason === 'payment' ? 'payment' : 'suspended', delete_after: null };
        const valid = !!inst.license_valid_until && Date.parse(inst.license_valid_until) > Date.now();
        return {
            status: valid ? 'valid' : 'expired',
            license_key: inst.license_key && inst.license_key !== token ? inst.license_key : undefined,
            delete_after: inst.license_kind === 'trial' ? inst.delete_after : null,
        };
    }
    async byLicense(token) {
        const payload = this.licenses.verify(token);
        if (!payload)
            return null;
        const inst = await this.find(payload.instance_id);
        return inst && !['deleted', 'deleting'].includes(inst.status) ? inst : null;
    }
    recoverHits = new Map();
    async recoverPassword(token, email) {
        const inst = await this.byLicense(token);
        const wanted = String(email ?? '').trim().toLowerCase();
        if (!inst || !inst.email || inst.email.toLowerCase() !== wanted)
            return { ok: true };
        const hits = (this.recoverHits.get(inst.id) ?? []).filter(t => Date.now() - t < saas_util_1.HOUR);
        if (hits.length >= 3)
            return { ok: true };
        hits.push(Date.now());
        this.recoverHits.set(inst.id, hits);
        try {
            const link = await this.prov.accessLink(inst.slug, 'recovery');
            await this.mail(inst, 'recuperar_contrasena', { subject: 'Crea una contraseña nueva', kicker: 'Tu instalación', title: 'Recuperar el acceso',
                paragraphs: [`Has pedido cambiar la contraseña de <strong>${inst.url}</strong>.`, 'Pulsa el botón para crear una nueva. Si no lo has pedido tú, no hagas nada: tu contraseña sigue siendo la misma.'],
                button: { label: 'Crear contraseña nueva', url: link.url }, note: 'El enlace caduca en 1 hora y solo sirve una vez.' });
        }
        catch (err) {
            this.logger.warn(`recuperación de ${inst.slug}: ${err.message}`);
        }
        return { ok: true };
    }
    async ownerEntryUrl(inst) {
        if (!['trial', 'active'].includes(inst.status) || !inst.url)
            throw new common_1.BadRequestException('La instalación no está disponible.');
        return (await this.prov.accessLink(inst.slug, 'recovery')).url;
    }
    view(i) {
        const { license_key, verify_token_hash, email_hash, ...rest } = i;
        void license_key;
        void verify_token_hash;
        void email_hash;
        return { ...rest, days_left: i.license_kind === 'trial' && ['trial'].includes(i.status) ? (0, saas_util_1.daysLeft)(i.trial_ends_at) : i.status === 'active' ? (0, saas_util_1.daysLeft)(i.license_valid_until) : null };
    }
    async overview() {
        const ready = await this.isReady();
        const setup = { table: ready, provisioner: this.prov.configured(), license_key: this.licenses.configured(), domain: this.domain(), stripe: !!this.env('SAAS_STRIPE_PRICE_ID') && !!this.env('SAAS_STRIPE_WEBHOOK_SECRET'),
            trial_days: this.trialDays(), grace_days: this.graceDays(), form_url: `${this.appUrl()}/api/saas/formulario.js`, missing: ready ? null : MISSING };
        if (!ready)
            return { setup, instances: [], capacity: null };
        const { data } = await this.sb.from(T).select('*').order('created_at', { ascending: false }).limit(500);
        let capacity = null;
        if (this.prov.configured()) {
            try {
                capacity = await this.prov.capacity();
            }
            catch {
                capacity = null;
            }
        }
        return { setup, instances: (data ?? []).map(i => this.view(i)), capacity };
    }
    async detail(id) {
        const inst = await this.get(id);
        const [{ data: events }, { data: payments }] = await Promise.all([
            this.sb.from('saas_events').select('*').eq('instance_id', id).order('created_at', { ascending: false }).limit(100),
            this.sb.from('saas_payments').select('*, invoice:invoices(id, invoice_number, total, status)').eq('instance_id', id).order('created_at', { ascending: false }).limit(50),
        ]);
        let server = null;
        if (inst.url && this.prov.configured() && inst.status !== 'deleted') {
            try {
                server = await this.prov.status(inst.slug);
            }
            catch {
                server = null;
            }
        }
        return { instance: this.view(inst), events: events ?? [], payments: payments ?? [], server };
    }
    async createManual(body, actor) {
        if (!(await this.isReady()))
            throw new common_1.BadRequestException(MISSING);
        const name = String(body?.name ?? '').trim().slice(0, 120), company = String(body?.company ?? '').trim().slice(0, 160) || name;
        const email = String(body?.email ?? '').trim().toLowerCase();
        if (name.length < 2 || !(0, saas_util_1.validEmail)(email))
            throw new common_1.BadRequestException('Indica el nombre y un correo válido.');
        const hash = (0, saas_util_1.emailHash)(email, this.secret());
        const { data: existing } = await this.sb.from(T).select('id, status').eq('email_hash', hash).maybeSingle();
        if (existing && existing.status !== 'deleted')
            throw new common_1.BadRequestException('Ya hay una instalación con ese correo.');
        if (existing)
            await this.sb.from(T).delete().eq('id', existing.id);
        const { data, error } = await this.sb.from(T).insert({ tenant_id: await this.ownerTenantId(), slug: await this.freeSlug(company), status: 'pending_verification', name, company, email,
            phone: String(body?.phone ?? '').trim().slice(0, 30) || null, email_hash: hash, email_domain: email.split('@')[1], source: 'panel', consent_text: 'Alta hecha por el proveedor desde el panel.' }).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        await this.log(data.id, 'alta_manual', {}, actor);
        return this.provision(data.id, actor);
    }
    async retry(id, actor) {
        const inst = await this.get(id);
        if (inst.status === 'waiting' || inst.status === 'pending_verification')
            return this.provision(id, actor);
        if (inst.status !== 'failed')
            throw new common_1.BadRequestException('Solo se reintenta una creación que ha fallado.');
        if (!inst.license_key)
            return this.provision(id, actor);
        try {
            const st = await this.prov.status(inst.slug);
            if (st.status === 'missing')
                await this.prov.create({ slug: inst.slug, email: inst.email, name: inst.name ?? '', company: inst.company ?? inst.slug, license_key: inst.license_key });
            else if (st.status !== 'ready')
                await this.prov.retry(inst.slug);
        }
        catch (err) {
            throw new common_1.ServiceUnavailableException(`No se ha podido reintentar: ${err.message}`);
        }
        await this.log(id, 'reintento', {}, actor);
        return this.patch(id, { status: 'provisioning', provision_error: null });
    }
    async power(id, on, actor) {
        const inst = await this.get(id);
        if (!inst.url || ['deleted', 'deleting', 'provisioning'].includes(inst.status))
            throw new common_1.BadRequestException('La instalación no está creada.');
        try {
            on ? await this.prov.start(inst.slug) : await this.prov.stop(inst.slug);
        }
        catch (err) {
            throw new common_1.ServiceUnavailableException(err.message);
        }
        await this.log(id, on ? 'arrancada' : 'parada', {}, actor);
        return this.patch(id, { stopped: !on });
    }
    async backup(id, actor) {
        const inst = await this.get(id);
        if (!inst.url)
            throw new common_1.BadRequestException('La instalación no está creada.');
        try {
            const r = await this.prov.backup(inst.slug);
            await this.log(id, 'copia', r, actor);
            return r;
        }
        catch (err) {
            throw new common_1.ServiceUnavailableException(err.message);
        }
    }
    async enterAs(id, actor) {
        const inst = await this.get(id);
        if (!inst.url || ['deleted', 'deleting', 'provisioning', 'failed'].includes(inst.status))
            throw new common_1.BadRequestException('La instalación no está disponible.');
        try {
            const link = await this.prov.accessLink(inst.slug, 'magiclink');
            await this.log(id, 'acceso_del_proveedor', {}, actor);
            return { url: link.url };
        }
        catch (err) {
            throw new common_1.ServiceUnavailableException(err.message);
        }
    }
    async resendAccess(id, actor) {
        const inst = await this.get(id);
        if (!['trial', 'active'].includes(inst.status))
            throw new common_1.BadRequestException('La instalación no está en marcha.');
        const ok = await this.mail(inst, 'acceso', { subject: 'Tu acceso a la instalación', kicker: 'Tu instalación', title: 'Entra cuando quieras',
            paragraphs: [`Tu instalación está en <strong>${inst.url}</strong> y tu usuario es ${inst.email}.`, 'Con el botón puedes crear una contraseña nueva y entrar.'], button: { label: 'Crear contraseña y entrar', url: this.accessLink(inst) } });
        await this.log(id, 'acceso_reenviado', { ok }, actor);
        return { ok };
    }
    async remove(id, confirm, notify, actor) {
        const inst = await this.get(id);
        if (confirm !== inst.slug)
            throw new common_1.BadRequestException('Escribe el nombre exacto de la instalación para confirmar el borrado.');
        return this.destroy(inst, actor, { notify, reason: 'manual' });
    }
};
exports.SaasService = SaasService;
__decorate([
    (0, schedule_1.Cron)('30 * * * * *'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], SaasService.prototype, "tick", null);
__decorate([
    (0, schedule_1.Cron)('0 5 * * * *'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], SaasService.prototype, "lifecycle", null);
exports.SaasService = SaasService = SaasService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient,
        notifications_service_1.NotificationsService,
        saas_licenses_service_1.SaasLicensesService,
        provisioner_client_1.ProvisionerClient])
], SaasService);
//# sourceMappingURL=saas.service.js.map