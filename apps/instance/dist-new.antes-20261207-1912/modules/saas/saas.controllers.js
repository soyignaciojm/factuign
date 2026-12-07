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
Object.defineProperty(exports, "__esModule", { value: true });
exports.SaasStripeController = exports.SaasLicensesController = exports.SaasPublicController = exports.SaasController = exports.SaasAdminGuard = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const public_decorator_1 = require("../auth/decorators/public.decorator");
const current_user_decorator_1 = require("../auth/decorators/current-user.decorator");
const roles_decorator_1 = require("../auth/decorators/roles.decorator");
const types_1 = require("../auth/types");
const saas_service_1 = require("./saas.service");
const saas_billing_service_1 = require("./saas-billing.service");
const saas_licenses_service_1 = require("./saas-licenses.service");
const saas_form_1 = require("./saas-form");
const saas_util_1 = require("./saas.util");
let SaasAdminGuard = class SaasAdminGuard {
    sb;
    saas;
    constructor(sb, saas) {
        this.sb = sb;
        this.saas = saas;
    }
    async canActivate(ctx) {
        const user = ctx.switchToHttp().getRequest().user;
        if (!user?.id)
            throw new common_1.ForbiddenException('Sesión no válida');
        const { data } = await this.sb.from('users').select('role, tenant_id, is_active').eq('id', user.id).maybeSingle();
        const row = data;
        const owner = await this.saas.ownerTenantId();
        if (!row || row.role !== 'admin' || row.is_active === false || row.tenant_id !== owner) {
            throw new common_1.ForbiddenException('El panel de licencias solo está disponible para el administrador del negocio. Tu usuario no figura como administrador en la tabla «users».');
        }
        return true;
    }
};
exports.SaasAdminGuard = SaasAdminGuard;
exports.SaasAdminGuard = SaasAdminGuard = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient, saas_service_1.SaasService])
], SaasAdminGuard);
let SaasController = class SaasController {
    saas;
    billing;
    licenses;
    constructor(saas, billing, licenses) {
        this.saas = saas;
        this.billing = billing;
        this.licenses = licenses;
    }
    who(u) { return u.email ?? u.id; }
    overview() { return this.saas.overview(); }
    publicKey() { return { public_key: this.licenses.publicKeyPem() }; }
    price() { return this.billing.price(); }
    setPrice(u, body) { return this.billing.setPrices(body ?? {}, this.who(u)); }
    stripeSetup(u, body) { return this.billing.setupStripe(body ?? {}, this.who(u)); }
    detail(id) { return this.saas.detail(id); }
    create(u, body) { return this.saas.createManual(body, this.who(u)); }
    retry(u, id) { return this.saas.retry(id, this.who(u)); }
    suspend(u, id) { return this.saas.suspend(id, 'manual', this.who(u)); }
    resume(u, id) { return this.saas.resume(id, this.who(u)); }
    extend(u, id, body) { return this.saas.extendTrial(id, Number(body?.days), this.who(u)); }
    stop(u, id) { return this.saas.power(id, false, this.who(u)); }
    start(u, id) { return this.saas.power(id, true, this.who(u)); }
    backup(u, id) { return this.saas.backup(id, this.who(u)); }
    enter(u, id) { return this.saas.enterAs(id, this.who(u)); }
    resend(u, id) { return this.saas.resendAccess(id, this.who(u)); }
    async payLink(id) { return { url: this.saas.payLink(await this.saas.get(id)) }; }
    activate(u, id, body) {
        let until;
        if (body?.until)
            until = new Date(`${String(body.until).slice(0, 10)}T23:59:59Z`);
        else {
            const months = Number(body?.months);
            if (!Number.isInteger(months) || months < 1 || months > 36)
                throw new common_1.BadRequestException('Indica los meses (1-36) o la fecha de fin.');
            until = new Date();
            until.setMonth(until.getMonth() + months);
        }
        return this.saas.activate(id, until, this.who(u), { manual: true });
    }
    async remove(u, id, body) {
        const inst = await this.saas.get(id);
        if (String(body?.confirm ?? '') === inst.slug)
            await this.billing.cancelSubscription(inst);
        return this.saas.remove(id, String(body?.confirm ?? ''), body?.notify !== false, this.who(u));
    }
};
exports.SaasController = SaasController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "overview", null);
__decorate([
    (0, common_1.Get)('public-key'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "publicKey", null);
__decorate([
    (0, common_1.Get)('price'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "price", null);
__decorate([
    (0, common_1.Put)('price'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "setPrice", null);
__decorate([
    (0, common_1.Post)('stripe-setup'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "stripeSetup", null);
__decorate([
    (0, common_1.Get)(':id'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "detail", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "create", null);
__decorate([
    (0, common_1.Post)(':id/retry'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "retry", null);
__decorate([
    (0, common_1.Post)(':id/suspend'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "suspend", null);
__decorate([
    (0, common_1.Post)(':id/resume'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "resume", null);
__decorate([
    (0, common_1.Post)(':id/extend'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "extend", null);
__decorate([
    (0, common_1.Post)(':id/stop'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "stop", null);
__decorate([
    (0, common_1.Post)(':id/start'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "start", null);
__decorate([
    (0, common_1.Post)(':id/backup'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "backup", null);
__decorate([
    (0, common_1.Post)(':id/enter'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "enter", null);
__decorate([
    (0, common_1.Post)(':id/resend-access'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "resend", null);
__decorate([
    (0, common_1.Post)(':id/pay-link'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], SaasController.prototype, "payLink", null);
__decorate([
    (0, common_1.Post)(':id/activate'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], SaasController.prototype, "activate", null);
__decorate([
    (0, common_1.Delete)(':id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", Promise)
], SaasController.prototype, "remove", null);
exports.SaasController = SaasController = __decorate([
    (0, common_1.Controller)('saas'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    (0, common_1.UseGuards)(SaasAdminGuard),
    __metadata("design:paramtypes", [saas_service_1.SaasService, saas_billing_service_1.SaasBillingService, saas_licenses_service_1.SaasLicensesService])
], SaasController);
let SaasPublicController = class SaasPublicController {
    saas;
    billing;
    sb;
    constructor(saas, billing, sb) {
        this.saas = saas;
        this.billing = billing;
        this.sb = sb;
    }
    ip(req) { return String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim(); }
    originAllowed(req) {
        const allowed = String(process.env.SAAS_FORM_ORIGINS ?? '').split(',').map(s => s.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean);
        if (!allowed.length || req.headers['sec-fetch-site'] === 'same-origin')
            return true;
        let origin = String(req.headers.origin || '');
        if (!origin && req.headers.referer) {
            try {
                origin = new URL(String(req.headers.referer)).origin;
            }
            catch {
                origin = '';
            }
        }
        origin = origin.toLowerCase();
        return origin === this.saas.appUrl().toLowerCase() || allowed.includes(origin);
    }
    html(res, body, code = 200) {
        res.status(code).setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(body);
    }
    async color() {
        try {
            const { data } = await this.sb.from('tenants').select('primary_color').eq('id', await this.saas.ownerTenantId()).maybeSingle();
            return data?.primary_color ?? undefined;
        }
        catch {
            return undefined;
        }
    }
    script(res) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.end((0, saas_form_1.formScript)(this.saas.appUrl(), { days: this.saas.trialDays(), consent: this.saas.consentText(), termsUrl: String(process.env.SAAS_TERMS_URL ?? '') }));
    }
    async demo(res) {
        const color = (await this.color()) ?? '#6366f1';
        this.html(res, `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Formulario de prueba</title>
<style>body{margin:0;min-height:100vh;padding:40px 16px;background:radial-gradient(60rem 40rem at 10% -10%,${color}33,transparent 60%),radial-gradient(50rem 36rem at 110% 110%,${color}26,transparent 60%),#eef2f7}</style></head>
<body><div id="factuign-prueba" data-color="${saas_form_1.page.esc(color)}"></div><script src="${saas_form_1.page.esc(this.saas.appUrl())}/api/saas/formulario.js"></script></body></html>`);
    }
    async signup(req, res, body) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'no-store');
        if (!this.originAllowed(req))
            throw new common_1.ForbiddenException('El formulario no está activado para esta web.');
        const on = (v) => v === true || v === '1' || v === 'true' || v === 'on';
        return this.saas.signup({ name: body?.name, company: body?.company, email: body?.email, phone: body?.phone, trap: String(body?.website ?? ''), consent: on(body?.consent), marketing: on(body?.marketing), ip: this.ip(req) });
    }
    async confirmPage(token, res) {
        const color = await this.color();
        const inst = await this.saas.byVerifyToken(token);
        if (!inst)
            return this.html(res, (0, saas_form_1.saasPage)({ title: 'Este enlace ya no sirve', icon: 'alert', color, tone: 'warning', paragraphs: ['El enlace ha caducado o ya se usó.', 'Si tu instalación ya está creada, entra con el botón del correo de bienvenida. Si no, vuelve a rellenar el formulario.'] }), 410);
        if (inst.status !== 'pending_verification')
            return this.html(res, (0, saas_form_1.saasPage)({ title: 'Tu correo ya está confirmado', icon: 'check', color, paragraphs: ['Tu instalación ya está en marcha o preparándose. Te avisamos por correo en cuanto puedas entrar.'] }));
        this.html(res, (0, saas_form_1.saasPage)({ title: 'Confirma y creamos tu instalación', icon: 'mail', color,
            paragraphs: [`Vas a empezar la prueba gratuita de <strong>${this.saas.trialDays()} días</strong> para <strong>${saas_form_1.page.esc(inst.company ?? inst.name ?? '')}</strong>.`, `Recuerda: si no contratas, al terminar la prueba <strong>se borran todos los datos de forma definitiva</strong>. Te avisaremos antes por correo.`],
            form: { action: `${this.saas.appUrl()}/api/saas/confirmar`, token, label: 'Crear mi instalación' } }));
    }
    async confirm(body, res) {
        const color = await this.color();
        const r = await this.saas.confirm(String(body?.t ?? ''));
        if (r.state === 'invalid')
            return this.html(res, (0, saas_form_1.saasPage)({ title: 'Este enlace ya no sirve', icon: 'alert', color, tone: 'warning', paragraphs: ['El enlace ha caducado o ya se usó. Vuelve a rellenar el formulario.'] }), 410);
        if (r.state === 'waiting')
            return this.html(res, (0, saas_form_1.saasPage)({ title: 'Estás en la lista de espera', icon: 'clock', color, paragraphs: ['Tu correo está confirmado, pero ahora mismo todas las plazas de prueba están ocupadas.', 'En cuanto quede una libre crearemos tu instalación y te llegará un correo con el acceso.'] }));
        if (r.instance?.status === 'failed')
            return this.html(res, (0, saas_form_1.saasPage)({ title: 'Lo estamos revisando', icon: 'clock', color, paragraphs: ['Tu correo está confirmado, pero la instalación no ha podido crearse a la primera.', 'Ya nos ha llegado el aviso: te escribiremos en cuanto esté lista.'] }));
        this.html(res, (0, saas_form_1.saasPage)({ title: 'Estamos creando tu instalación', icon: 'check', color,
            paragraphs: ['Tarda entre 2 y 5 minutos.', `Cuando esté lista te llegará un correo a <strong>${saas_form_1.page.esc(r.instance?.email ?? '')}</strong> con el botón para crear tu contraseña y entrar.`, 'Puedes cerrar esta página.'] }));
    }
    async enter(token, res) {
        const color = await this.color();
        const inst = await this.saas.byAccessToken(token, 'entrar');
        if (!inst)
            return this.html(res, (0, saas_form_1.saasPage)({ title: 'Este enlace ha caducado', icon: 'alert', color, tone: 'warning', paragraphs: ['Entra en tu instalación y usa «He olvidado mi contraseña» para recibir uno nuevo.'] }), 410);
        try {
            res.redirect(303, await this.saas.ownerEntryUrl(inst));
        }
        catch {
            const blocked = ['expired', 'suspended'].includes(inst.status);
            this.html(res, (0, saas_form_1.saasPage)({ title: blocked ? 'Tu instalación está en pausa' : 'Tu instalación no está disponible', icon: 'alert', color, tone: 'warning',
                paragraphs: [blocked ? 'El acceso está bloqueado hasta que se contrate o se regularice el pago.' : 'Vuelve a intentarlo en unos minutos.'],
                link: blocked ? { href: this.saas.payLink(inst), label: 'Contratar' } : undefined }), 409);
        }
    }
    async pay(token, plan, res) {
        const color = await this.color();
        const inst = await this.saas.byAccessToken(token, 'pagar');
        if (!inst || ['deleted', 'deleting'].includes(inst.status))
            return this.html(res, (0, saas_form_1.saasPage)({ title: 'Esta instalación ya no existe', icon: 'alert', color, tone: 'warning', paragraphs: ['El enlace ha caducado o la instalación se ha borrado. Escríbenos y lo vemos.'] }), 410);
        try {
            const interval = plan === 'year' ? 'year' : plan === 'month' ? 'month' : null;
            const offer = interval ? null : await this.billing.offer(inst);
            if (offer) {
                const link = (p) => `${this.saas.appUrl()}/api/saas/contratar?t=${encodeURIComponent(token)}&p=${p}`;
                return this.html(res, (0, saas_form_1.plansPage)({ color: saas_billing_service_1.CHECKOUT_BRAND.button, logo: `${this.saas.appUrl()}${saas_billing_service_1.CHECKOUT_BRAND.logo}`, company: inst.company ?? inst.name ?? '', offer, monthHref: link('month'), yearHref: link('year') }));
            }
            res.redirect(303, await this.billing.payUrl(inst, interval ?? 'month'));
        }
        catch {
            const contact = this.saas.ownerEmail();
            this.html(res, (0, saas_form_1.saasPage)({ title: 'Contratar el programa', icon: 'mail', color,
                paragraphs: ['El pago en línea no está disponible en este momento.', contact ? `Escríbenos a <strong>${saas_form_1.page.esc(contact)}</strong> y lo activamos hoy mismo. ${inst.delete_after && inst.license_kind === 'trial' ? `Tus datos se conservan hasta el ${saas_form_1.page.esc((0, saas_util_1.fmtDate)(inst.delete_after))}.` : ''}` : 'Escríbenos y lo activamos hoy mismo.'],
                link: contact ? { href: `mailto:${contact}?subject=${encodeURIComponent('Quiero contratar el programa')}`, label: 'Escribir ahora' } : undefined }), 503);
        }
    }
};
exports.SaasPublicController = SaasPublicController;
__decorate([
    (0, common_1.Get)('formulario.js'),
    __param(0, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], SaasPublicController.prototype, "script", null);
__decorate([
    (0, common_1.Get)('demo'),
    __param(0, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], SaasPublicController.prototype, "demo", null);
__decorate([
    (0, common_1.Post)('alta'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], SaasPublicController.prototype, "signup", null);
__decorate([
    (0, common_1.Get)('confirmar'),
    __param(0, (0, common_1.Query)('t')),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], SaasPublicController.prototype, "confirmPage", null);
__decorate([
    (0, common_1.Post)('confirmar'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], SaasPublicController.prototype, "confirm", null);
__decorate([
    (0, common_1.Get)('entrar'),
    __param(0, (0, common_1.Query)('t')),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], SaasPublicController.prototype, "enter", null);
__decorate([
    (0, common_1.Get)('contratar'),
    __param(0, (0, common_1.Query)('t')),
    __param(1, (0, common_1.Query)('p')),
    __param(2, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], SaasPublicController.prototype, "pay", null);
exports.SaasPublicController = SaasPublicController = __decorate([
    (0, common_1.Controller)({ path: 'api/saas', version: common_1.VERSION_NEUTRAL }),
    (0, public_decorator_1.Public)(),
    __param(2, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [saas_service_1.SaasService, saas_billing_service_1.SaasBillingService, supabase_js_1.SupabaseClient])
], SaasPublicController);
let SaasLicensesController = class SaasLicensesController {
    saas;
    billing;
    constructor(saas, billing) {
        this.saas = saas;
        this.billing = billing;
    }
    async verify(body) {
        if (!(await this.saas.isReady()))
            return { status: 'valid' };
        return this.saas.verifyLicense(String(body?.license_key ?? ''));
    }
    async checkout(body) {
        const inst = await this.saas.byLicense(String(body?.license_key ?? ''));
        if (!inst)
            throw new common_1.ForbiddenException('Licencia no reconocida');
        return { url: this.saas.payLink(inst) };
    }
    recover(body) {
        return this.saas.recoverPassword(String(body?.license_key ?? ''), String(body?.email ?? ''));
    }
};
exports.SaasLicensesController = SaasLicensesController;
__decorate([
    (0, common_1.Post)('verify'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], SaasLicensesController.prototype, "verify", null);
__decorate([
    (0, common_1.Post)('checkout'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], SaasLicensesController.prototype, "checkout", null);
__decorate([
    (0, common_1.Post)('recover'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], SaasLicensesController.prototype, "recover", null);
exports.SaasLicensesController = SaasLicensesController = __decorate([
    (0, common_1.Controller)({ path: 'api/licenses', version: common_1.VERSION_NEUTRAL }),
    (0, public_decorator_1.Public)(),
    __metadata("design:paramtypes", [saas_service_1.SaasService, saas_billing_service_1.SaasBillingService])
], SaasLicensesController);
let SaasStripeController = class SaasStripeController {
    billing;
    constructor(billing) {
        this.billing = billing;
    }
    webhook(req, signature) {
        if (!Buffer.isBuffer(req.rawBody))
            throw new common_1.BadRequestException('Firma no válida');
        return this.billing.handleWebhook(req.rawBody, signature);
    }
};
exports.SaasStripeController = SaasStripeController;
__decorate([
    (0, common_1.Post)('stripe-saas'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Headers)('stripe-signature')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], SaasStripeController.prototype, "webhook", null);
exports.SaasStripeController = SaasStripeController = __decorate([
    (0, common_1.Controller)({ path: 'webhooks', version: common_1.VERSION_NEUTRAL }),
    (0, public_decorator_1.Public)(),
    __metadata("design:paramtypes", [saas_billing_service_1.SaasBillingService])
], SaasStripeController);
//# sourceMappingURL=saas.controllers.js.map