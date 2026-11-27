# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**factuIGN** — Sistema SaaS de facturación comercial. Modelo: flota de instancias single-business (cada cliente en su VPS) gobernadas por un control-plane central.

- `/apps/instance` — App de facturación (NestJS + React). Se despliega en el VPS de cada cliente.
- `/apps/control-plane` — Plano de control de Ignacio (NestJS). Gestiona licencias, suscripciones y updates.
- `/db/migrations/` — SQL aplicado a Supabase via CLI (`supabase/migrations/` son los que usa el CLI).
- `/scripts/` — `setup.js` (wizard instalación), `generate-license-keys.js` (par RS256, ejecutar una sola vez).
- `/docker/` — Dockerfile multi-stage + docker-compose (app + Redis).
- `/ecosystem.config.js` — PM2: gestiona `factuign` (puerto 4000) y `factuign-cp` (puerto 4001).

---

## Commands

```bash
# ── Primera instalación en VPS nuevo ──────────────────────────
bash install.sh                        # Checks deps, build, lanza wizard CLI interactivo

# ── Desarrollo ────────────────────────────────────────────────
pnpm --filter instance dev             # NestJS hot-reload (puerto 4000)
pnpm --filter client dev               # Vite dev server (5173, proxy → 4000)

# ── Build en producción (VPS ignaciojm.cloud) ─────────────────
# dist/ es propiedad de root (compilado con sudo en el pasado) — NUNCA escribir ahí.
# El proceso activo (PM2 id=2) corre desde dist-new/. Siempre compilar así:
cd apps/instance && npx tsc --project tsconfig.build.json --outDir dist-new --declaration false
cd apps/client   && ./node_modules/.bin/vite build --outDir /tmp/client-dist-new && cp -r /tmp/client-dist-new/* apps/instance/client/dist-new/

# ── Producción con PM2 ────────────────────────────────────────
# Proceso activo: PM2 id=2 (cambió de id=5 a id=2 el 18-oct tras un pm2 resurrect)
pm2 restart 2
pm2 logs 2 --lines 50

# ── Tests ─────────────────────────────────────────────────────
cd apps/instance && npx jest                              # Todos los unitarios (32 tests)
cd apps/instance && npx jest --testPathPattern=invoices   # Un solo suite
cd apps/instance && npx jest --coverage
# Los tests E2E están en apps/instance/test/app.e2e-spec.ts

# ── Base de datos (Supabase) ──────────────────────────────────
SUPABASE_ACCESS_TOKEN=<pat> supabase db push --yes   # Aplica todas las migraciones
# Nueva migración: crear en db/migrations/00X_nombre.sql
#                  copiar a  supabase/migrations/YYYYMMDDXXXXXX_nombre.sql
#                  ejecutar supabase db push

# ── PDF en producción (VPS) ───────────────────────────────────
# Chromium snap NO funciona desde PM2 (falta entorno interactivo → exit 127).
# Solución: /home/ignaciojm/pdf-engine.js usa Puppeteer del workspace (no snap).
# Ambos servicios (PdfService y ReportPdfService) lo invocan via execFileSync:
#   execFileSync('node', ['/home/ignaciojm/pdf-engine.js', tmpHtmlPath, tmpPdfPath])
# Si el script no existe o falla, TODA la generación de PDF falla. No tocarlo.

# ── Licencias RS256 ───────────────────────────────────────────
node scripts/generate-license-keys.js   # Genera par RSA 2048 (UNA SOLA VEZ)
# → Salida: LICENSE_PRIVATE_KEY para el .env del control-plane
#           LICENSE_PUBLIC_KEY para el .env de cada instancia
```

---

## Architecture

### Dos contextos Stripe (CRÍTICO — no confundir)

1. **Stripe del negocio** (`STRIPE_SECRET_KEY` en la instancia): cobra facturas a sus clientes finales. Configurable desde Ajustes → Integraciones del panel de la instancia.
2. **Stripe de Ignacio** (`STRIPE_SECRET_KEY` en el control-plane): cobra la suscripción mensual a los negocios. `invoice.paid` → renueva licencia; `invoice.payment_failed` → suspende instancia.

### Request flow (instancia)

```
Browser/API → NestJS (/v1/*) → LicenseGuard → AuthGuard → Controller → Service → Supabase

Webhooks (públicos, firmas verificadas internamente):
  POST /webhooks/stripe      → verify Stripe sig → handleStripeEvent → update invoice.status
  POST /webhooks/systeme-io  → verify HMAC-SHA256 → dedupe by email → create client + project
  POST /whatsapp/status      → update invoice.ycloud_status

Orden de guards: LicenseGuard actúa ANTES que AuthGuard.
Si license.status === 'expired' → 403 {code: 'LICENSE_EXPIRED'} sin llegar a Auth.
```

### Sistema de licencias RS256

```
Control-plane emite JWT: { instance_id, tenant_name, plan, valid_until, issued_at }
  firmado con clave privada RSA 2048.

Instancia verifica al arrancar y cada LICENSE_CHECK_INTERVAL_H horas:
  1. Firma RS256 local con LICENSE_PUBLIC_KEY (funciona sin red)
  2. Fecha de expiración
  3. Online check contra control-plane (tolerante a fallos de red)
  4. Grace period: LICENSE_GRACE_PERIOD_H (default 72h) si hubo verificación online previa

Frontend: LicenseCheck wrapper en App.tsx; si status === 'expired' → LicenseBlockedPage.
```

### BullMQ Workers (instancia)

Tres queues definidas en `QueueModule` y sus processors en `src/modules/queue/processors/`:

| Queue | Processor | Cuándo se usa |
|---|---|---|
| `generate-pdf` | `PdfProcessor` | Generación asíncrona de PDF + subida a Supabase Storage |
| `send-invoice` | `WhatsappProcessor` | Envío mensajes YCloud con reintentos y backoff exponencial |
| `process-webhook` | `WebhookProcessor` | Re-procesamiento de webhooks fallidos |

Los servicios `WhatsappService` y `PdfService` también operan síncronamente cuando es necesario (llamadas directas desde controllers); la cola añade resiliencia con los 5 reintentos configurados.

### Módulos NestJS (instancia)

| Módulo | Responsabilidad |
|---|---|
| `LicenseModule` | Guard RS256 global + `/license/status` público + check periódico via `OnModuleInit` |
| `AuthModule` | Supabase Auth JWT + guards globales (SupabaseAuthGuard + RolesGuard) + roles admin/user/viewer |
| `CompanyModule` | `GET/PUT /company` — perfil del tenant (colores, logo, prefijos, datos fiscales, IVA) |
| `ClientsModule` | CRUD clientes con paginación, búsqueda ilike, deduplicación email por tenant |
| `ProjectsModule` | Proyectos con `sections` JSONB; total calculado del sum de secciones en cada write |
| `TemplatesModule` | CRUD plantillas HTML con versionado automático, default por tipo, 14 variables predefinidas, integración YCloud templates |
| `InvoicesModule` | Facturas y presupuestos (misma tabla `invoices`, campo `type`): numeración atómica via `next_invoice_number()`, cálculo totales, conversión quote→invoice (`POST /:id/convert`), `GET /:id/pdf`. `update()` lanza 400 si `status !== 'draft'`. `convertToInvoice()` crea la factura en `draft` y marca el presupuesto original con `status: 'converted'`. |
| `PdfModule` | Puppeteer → HTML con colores del tenant → Supabase Storage `invoices/`; URL firmada 7 días |
| `PaymentsModule` | Stripe del negocio: Payment Intent (`POST /payments/intent`), verificación manual (`POST /payments/verify/:invoiceId`), listado stripe_events, balance |
| `WebhooksModule` | Receptores públicos Stripe + Systeme.io con verificación de firma |
| `WhatsappModule` | YCloud: envío factura/PDF, plantillas `es_ES`, status callbacks |
| `SystemeModule` | Webhook Systeme.io: HMAC-SHA256, dedupe email, auto-crea cliente + proyecto |
| `DashboardModule` | `GET /overview` (KPIs: `revenue_this_month` usa `paid_at` del mes actual con `status=paid`) + `GET /revenue` (meses de enero al mes actual del año en curso) |
| `AdminConfigModule` | Actualiza `.env` + `process.env` en runtime sin reiniciar; endpoints test conexión Stripe/YCloud/SMTP. `GET/PUT /admin/config/numbering` gestiona `CREDIT_NOTE_PREFIX` en env |
| `NotificationsModule` | **Global** (`@Global()`). Nodemailer con `initTransporter()` lazy — lee SMTP de `process.env` directamente (no solo ConfigService) y coerciona el puerto a número (`+(process.env.SMTP_PORT)`). **Nunca importar en otros módulos** (causa instancia duplicada sin SMTP) — simplemente inyectar `NotificationsService`. Envía: factura emitida, presupuesto enviado, confirmación de firma al cliente, notificación de firma al propietario |
| `QueueModule` | **Global**. BullMQ + Redis; registra las 3 colas y sus processors |
| `PortalModule` | Rutas públicas (`@Public()`) para el portal del cliente. `GET /portal/i/:invoiceId` — factura individual. `GET/POST /portal/c/:clientId/*` — portal completo: facturas, presupuestos, aceptación de presupuesto con firma digital (IP + timestamp + nombre). `POST /portal/c/:clientId/quote/:quoteId/accept` guarda `accepted_at`, `accepted_by`, `accepted_ip` y envía emails al propietario y al cliente |
| `ReportsModule` | Informes ejecutivos IA: `POST /reports/analyze` (OpenAI gpt-4o con JSON schema estructurado), `POST /reports/executive-pdf` (genera PDF vía `/home/ignaciojm/pdf-engine.js`), `PUT /reports/:id` (actualiza incluyendo `full_analysis`). Los informes se guardan en `design_reports` vinculados por `client_id` y opcionalmente `project_id`. El portal del cliente busca el informe por `project_id` primero, luego por `client_id`. `ReportPdfService.buildHtml()` prioriza `work_sections × hourly_rate` del usuario sobre `work_phases` de la IA para calcular importes. La función `clean()` elimina mojibake/emojis del output de OpenAI antes de renderizar. |

Cross-cutting providers en `AppModule`: `SupabaseClientProvider` (anon), `SupabaseAdminProvider` (service_role). El `SupabaseService` en `src/common/supabase.service.ts` ofrece helpers genéricos de paginación, findOne, create, update, remove — reutilizable en cualquier módulo.

### CRM de WhatsApp (puerto de wacrm)

factuIGN incluye un CRM de WhatsApp completo, portado desde el proyecto open-source [wacrm](https://github.com/ArnasDon/wacrm) (Next.js) adaptado a single-tenant/NestJS. Módulos añadidos a la tabla anterior:

| Módulo | Responsabilidad |
|---|---|
| `WhatsappModule` (ampliado) | `YCloudProviderService` centraliza **todas** las llamadas a YCloud (texto, plantilla, medios, interactivos botones/lista) — ningún otro módulo debe llamar a `axios` contra YCloud directamente. `WhatsappInboxService.handleIncoming()` es el único punto de entrada del webhook entrante y orquesta, en este orden: 1) botones de citas → 2) agente IA. |
| `CrmTagsModule` | Tags de contactos (`crm_tags`/`crm_client_tags`) sobre la tabla `clients` existente — "contactos" del CRM son los mismos `clients` de facturación, no una entidad nueva. |
| `AiKnowledgeModule` | Base de conocimiento (RAG) para el agente IA del inbox (`ai_knowledge_documents`/`ai_knowledge_chunks`, pgvector + HNSW). Retrieval híbrido semántico+léxico, reutiliza el `OPENAI_API_KEY` global (no hay BYO-key cifrada por tenant, innecesario en single-tenant). `claim_ai_reply_slot()` limita respuestas automáticas por conversación (`MAX_AI_REPLIES_PER_CONVERSATION = 3`); `ai_autoreply_disabled` es "sticky" (una vez el modelo deriva a humano con el sentinel `[[HANDOFF]]`, no se reactiva solo). `toggleAiAgent()` es el único punto de reactivación manual: al pasar `enabled: true` limpia también `ai_autoreply_disabled` y `ai_reply_count` — sin esto, reactivar el toggle desde el frontend no tenía ningún efecto real. `ai_agent_enabled` en `whatsapp_conversations` tiene default **`false`** en la BD (migración 010; esta nota decía `true` y era falso): por eso `getOrCreateConversation` lo inserta explícitamente a `true` desde el 26-nov-2026 — antes el agente NO respondía al primer mensaje de ningún número nuevo (p. ej. quien entra por un enlace `/wa/`). El toggle del inbox es para que un humano lo pause. Las respuestas del bot se guardan con `whatsapp_messages.is_ai = true` (migración `017`) para distinguirlas en el chat (icono "Agente IA" en el frontend) de las escritas manualmente. |
| `ApiKeysModule` / `PublicApiModule` | API pública `/api/v1` con API keys (hash SHA-256, scopes). `ApiKeyGuard` + `@Scopes()` conviven con el guard de sesión normal gracias a `@Controller({ path: 'api/v1', version: VERSION_NEUTRAL })` — sin esto, el versionado global de Nest (`/v1/...`) duplicaría el prefijo. Sin webhooks salientes (fuera de alcance, documentado como fase futura). |
| `GoogleCalendarModule` | Reserva de citas por el agente IA vía Google Calendar (OAuth **por negocio**, una instancia = una cuenta conectada). `GoogleOAuthService` (auth-url/callback/refresh, tokens en columnas de `tenants`), `GoogleCalendarService` (freebusy/findSlots/createEvent, TZ resuelta con `Intl` sin librería de fechas), `AppointmentsService` (`bookFromAgent`, confirm/reschedule por botones, `@Cron('*/15 * * * *')` de recordatorio 24h antes). Credenciales de la app de Google (`GOOGLE_OAUTH_CLIENT_ID/SECRET`) configurables desde Ajustes → Agenda (patrón `AdminConfigService` → `.env`). El tipo del cliente OAuth se declara `any` a propósito (hay dos versiones de `google-auth-library` en el árbol y sus tipos chocan). Tabla `appointments`. |
| `AgentFollowupsModule` | Seguimiento automático de leads fríos con plantillas de WhatsApp. `scheduleFor()` tras captar lead; `cancelFor()` cuando el cliente responde/reserva; `@Cron('0 * * * * *')` drain *claim-then-process* (mismo patrón que automations) que envía plantillas aprobadas de YCloud. Plantillas seed (`recordatorio_suave`/`reactivacion`/`ultima_oportunidad`) se crean en YCloud con un clic y requieren aprobación de WhatsApp. Tabla `agent_followup_tasks`; config en `tenants` (`agent_followup_enabled`/`agent_followup_steps`). |

**Agente IA configurable por objetivo (wizard de venta del producto)**: el agente del inbox se configura por negocio desde Ajustes → 🤖 Agente IA (wizard de 5 pasos si `ai_agent_setup_completed=false`, editable después) y Ajustes → 📅 Agenda. La config vive en columnas de `tenants` (migraciones `018`–`022`), leída/escrita por `AiKnowledgeService.getAgentSettings/updateAgentSettings` (`GET/PATCH /ai-knowledge/agent-settings`). `ai_agent_objectives` es una **lista** (`sell`/`qualify`/`book`/`follow_up`, multi-selección — migración `022` la sustituyó por el objetivo único anterior): `objectivePromptBlock()` en `agent-objectives.util.ts` combina los bloques de todos los objetivos activos en el system prompt, y determina qué herramientas de function-calling expone `aiReply()`: `capture_lead` (crea el cliente si no está vinculado, avisa por email y lo da de alta en Systeme.io), `book_appointment` (solo si `objectives.includes('book')` **y** Google Calendar conectado). Los botones interactivos de cita (`appt_confirm:`/`appt_reschedule:`/`appt_slot:`) se interceptan en `handleIncoming` **antes** de IA/automatizaciones. El agente respeta el resumen de facturación (`getClientBillingSummary`) sin exponer datos personales, y el `MAX_AI_REPLIES_PER_CONVERSATION` por defecto (50) es override por `tenants.ai_agent_max_replies`. El `ai_agent_custom_prompt` es el prompt de negocio (lo redacta el usuario/el operador); el wizard solo lo autorrellena con una plantilla **si está vacío**, nunca sobreescribe uno existente sin confirmación.

**Dependencias circulares entre motores**: `WhatsappInboxService` ↔ `AutomationsEngineService` ↔ `AppointmentsService` ↔ `AgentFollowupsService` se resuelven con `forwardRef()` en ambos lados (constructor `@Inject(forwardRef(...))` + `imports: [forwardRef(() => XModule)]` en cada módulo). Si se añade un motor más que necesite enviar WhatsApp, sigue el mismo patrón.

**Tablas nuevas**: `crm_tags`, `crm_client_tags`, `automations`, `automation_steps`, `automation_logs`, `automation_pending_executions`, `ai_knowledge_documents`, `ai_knowledge_chunks`, `api_keys` (migraciones `010` a `016` — todas con RLS `tenant_id = current_tenant_id()` y el mismo patrón de escritura `admin/user/agent`). Migración `017`: `whatsapp_messages.is_ai`. `018`: config base del agente en `tenants` (`ai_agent_custom_prompt`, `ai_agent_use_*`, `ai_agent_max_replies`). `019`: `ai_agent_objective` (único, luego sustituido)/`ai_agent_business_type`/`ai_agent_setup_completed`/`ai_agent_capture_fields`. `020`: tokens Google + `agent_availability` en `tenants` + tabla `appointments`. `021`: `agent_followup_enabled`/`agent_followup_steps` en `tenants` + tabla `agent_followup_tasks`. `022`: `ai_agent_objectives JSONB` (lista multi-objetivo; backfill desde `ai_agent_objective`, que queda sin uso).

**Gotcha `env.validation.ts`**: toda variable nueva (`GOOGLE_OAUTH_CLIENT_ID/SECRET/REDIRECT_URI`, `YCLOUD_PHONE_NUMBER_ID`, etc.) **debe** declararse en el schema zod o `@nestjs/config` la descarta silenciosamente en el arranque y nunca llega a `process.env`. Las credenciales configurables en caliente (YCloud/OpenAI/Google) se leen `process.env.X || this.config.get('X')` en el punto de uso, porque `ConfigService` cachea el valor validado del arranque.

**Paridad intencional con wacrm**: varios gaps del proyecto original se mantuvieron a propósito en vez de "arreglarlos" (para no divergir sin necesidad): `time_based` (automatizaciones) está tipado en el schema pero sin disparador real.

### Módulos NestJS (control-plane)

| Módulo | Responsabilidad |
|---|---|
| `LicensesModule` | Emitir JWT RS256, endpoint verificación para instancias, clave pública, revocación |
| `InstancesModule` | CRUD `cp_instances`, stats, forzar renovar/suspender; receptor webhook Stripe propio |
| `SubscriptionsService` | Dentro de InstancesModule: Stripe de Ignacio — crear suscripción, procesar `invoice.paid/failed` |

### Database (Supabase por instancia)

Tablas de negocio: `tenants`, `users`, `clients`, `projects`, `invoices`, `templates`, `stripe_events`, `webhook_log`, `audit_log`, `invoice_sequences`, `design_reports`.

**`design_reports`**: almacena los informes ejecutivos IA. Columnas clave: `transcription TEXT` (briefing original), `full_analysis JSONB` (resultado completo del análisis OpenAI con ~20 campos: `project_summary`, `system_flow`, `work_phases`, `solution_sections`, `monthly_costs`, `key_benefits`, `next_steps`, etc.), `work_sections JSONB` (fases editadas por el usuario), `hourly_rate`, `client_id`, `project_id`. La columna `full_analysis` se añadió post-schema con `ALTER TABLE` — si no existe, el portal genera el PDF con datos básicos únicamente.

Tablas del control-plane (mismo proyecto Supabase o uno separado): `cp_instances`, `cp_license_verifications`, `cp_stripe_events`.

**`next_invoice_number(p_tenant_id, p_type, p_year)`** — función PL/pgSQL atómica con `INSERT … ON CONFLICT DO UPDATE`. Nunca generar el número desde la app (condición de carrera).

**Columnas añadidas post-schema con ALTER TABLE** (no están en el `CREATE TABLE` original — actualizar `db/migrations/001_initial_schema.sql` si se recrea la BD): `email`, `address`, `slots_offered`, `offered_slots`, `gcal_event_id`, `reminder_sent_at`, `appointment_confirmed`, `language`, `payment_plan VARCHAR(20) DEFAULT 'full'`, `payment_plan_deposit_pi VARCHAR(255)`, `accepted_at TIMESTAMPTZ`, `accepted_by VARCHAR(255)`, `accepted_ip VARCHAR(45)`.

**`invoices_status_check`** — la constraint solo incluía `draft|sent|viewed|paid|partially_paid|refunded|overdue|cancelled|converted`. Se amplió con `accepted` (migración `009_credit_note.sql`). Si falla al escribir `status='accepted'` es porque falta correr esa migración.

**`invoice_sequences` CHECK constraint** solo acepta `type IN ('invoice', 'quote')`. Las facturas rectificativas NO usan esta tabla — el número se genera contando las facturas con prefijo `R-YYYY-%` en la tabla `invoices` (campo `invoice_number`). El prefijo es configurable con la variable de entorno `CREDIT_NOTE_PREFIX` (default `'R'`).

**Plan de pago 50/50**: `payment_plan = 'split_50_50'` en `invoices`. El portal crea PIs de Stripe por el 50% del total. Primer pago → `status: 'partially_paid'` + PI en `stripe_payment_intent_id`. Segundo pago → `status: 'paid'` + PI en `payment_plan_deposit_pi`. El webhook distingue la fase por `metadata.payment_phase` (`'deposit'|'final'|'full'`).

**Facturas rectificativas** (serie `R-`): `POST /invoices/:id/credit-note` — crea una nueva factura con items de importe negativo y estado `draft`. Numeración independiente `R-YYYY-NNNN`. La factura original pasa a `refunded`. Los importes negativos requieren que el schema zod en `InvoiceModal` NO tenga `min(0)` en `unit_price`/`quantity`, y que `calcTotals` en el servicio NO use `Math.max(0, ...)`.

**Columnas en `tenants`**: `GET/PUT /company/sequences` devuelve `invoice_next`, `quote_next`, `credit_note_next` (calculado desde tabla `invoices`). `credit_note_prefix` se almacena en `.env` vía `CREDIT_NOTE_PREFIX`.

**RLS** habilitado en todas las tablas vía `002_rls_policies.sql`. El helper `current_tenant_id()` usa `auth.uid()` para resolver el tenant. El `SUPABASE_SERVICE_KEY` del backend bypasea RLS — nunca exponerlo al frontend.

### Frontend (React + Vite + Tailwind v4)

**Sistema de colores dinámico** — cero colores hardcodeados:
- `index.css` declara variables CSS: `--primary`, `--primary-light`, `--secondary`, `--sidebar-from/to`.
- `ThemeProvider` carga `GET /v1/company` al autenticarse y llama `applyTheme(primary, secondary)` inyectando en `document.documentElement.style`.
- El login usa los valores `:root` por defecto hasta que ThemeProvider los sobreescribe.

**Páginas implementadas**: Dashboard (KPIs + chart), Clients (CRUD modal + tags CRM), Projects (CRUD modal con secciones), Invoices (`/invoices` — solo facturas), Quotes (`/quotes` — solo presupuestos, incluye botón "Mis informes" → `/quotes/reports`), Payments (transacciones + balance Stripe), WhatsApp (`/whatsapp` — inbox), Settings (8 tabs: Empresa, Plantilla PDF, Integraciones, Agente IA WhatsApp [wizard de instalación por objetivo + panel editable + seguimientos], Agenda [Google Calendar OAuth + disponibilidad], Base de conocimiento IA, API Keys, Claude MCP).

**Portal del cliente** (`src/pages/portal/`): rutas públicas sin autenticación. `PortalLayout` — header con logo de empresa. `PortalClientPage` (`/portal/c/:clientId`) — lista facturas + presupuestos con tabs. `PortalInvoicePage` (`/portal/c/:clientId/invoice/:invoiceId` o `/portal/i/:invoiceId`) — documento + pago Stripe embebido. `PortalQuotePage` (`/portal/c/:clientId/quote/:quoteId`) — informe IA + presupuesto + botón "Aceptar propuesta" con firma digital. `InvoiceDocument` — componente de renderizado compartido (detecta `invoice.type` para mostrar "PRESUPUESTO" o "FACTURA"). El `clientId` del cliente actúa como token público (UUID v4 — 122 bits de entropía).

**Informes IA** (`/quotes/reports`): lista `design_reports` guardados. Al generar un informe y pulsar "Crear presupuesto", el informe se guarda automáticamente en BD con `client_id` y navega a `/quotes/report/:id`. El portal del cliente muestra el informe vinculado antes del presupuesto si `design_reports.client_id` coincide.

**Facturas y presupuestos comparten `InvoiceModal`** (`src/pages/invoices/InvoiceModal.tsx`). El modal recibe `defaultType: 'invoice' | 'quote'` y activa modo readonly automáticamente cuando `invoice.status !== 'draft'`. Nunca abrir el modal con un selector de tipo — el tipo lo determina la página desde la que se abre.

**Verificación de pago Stripe** (`POST /v1/payments/verify/:invoiceId`): comprueba en Stripe si una factura ya fue cobrada y actualiza su estado. Si tiene `stripe_payment_intent_id` consulta ese PI directamente; si solo tiene `payment_link` o `stripe_payment_link` busca entre las checkout sessions completadas en los últimos 60 días que coincidan en importe y moneda. El botón de verificación (`ShieldCheck`) aparece en `InvoicesPage` para facturas con estado `sent | viewed | overdue` que tengan cualquiera de los dos campos de pago.

### Key gotchas

- **Build**: usar siempre `./node_modules/.bin/nest build` desde `apps/instance/`, no `pnpm build` desde raíz — pnpm puede dejar el `dist/` desactualizado por cache.
- **PM2**: arrancar con `NODE_ENV=production` (evita que `nestjs-pino` busque `pino-pretty` que no está instalado en producción). El `--cwd` debe apuntar a `apps/instance/` para que `ConfigModule.forRoot({ envFilePath: '.env' })` encuentre el `.env`.
- **Express 5**: el wildcard de la SPA fallback es `/{*splat}` (no `*`). Además, usar `app.use()` con exclusión de prefijos `/v1/` y `/webhooks/`, no `app.get()`, para que las rutas API no sean interceptadas por el catch-all del SPA.
- **QueueModule requiere Redis**: si Redis no está disponible, comentar `QueueModule` en `app.module.ts`. Los servicios funcionan sin colas (llaman síncronamente a WhatsApp y PDF); las colas sólo añaden reintentos automáticos. Para activarlo: `apt install redis-server` o configurar Upstash (Redis cloud).
- **Cada módulo que inyecta `SUPABASE_ADMIN` debe incluir `SupabaseAdminProvider` en su propio `providers[]`** — no es suficiente con que `AppModule` lo registre como provider global. Afecta a: `AdminConfigModule`, y cualquier módulo nuevo que use `@Inject(SUPABASE_ADMIN)`.
- **YCloud**: idioma de plantillas `es_ES` (no `es`). Error `132000` = desajuste en nº de parámetros del body del template.
- **Puppeteer en Alpine**: requiere `apk add chromium` + `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser` + `PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true`.
- **LicenseModule antes que AuthModule** en `app.module.ts` — el orden importa porque ambos registran `APP_GUARD`; NestJS los aplica en orden de registro.
- **AdminConfigModule** escribe directamente en el archivo `.env` del proceso + actualiza `process.env` — los cambios de credenciales son inmediatos sin reiniciar PM2.
- **`SupabaseService.paginate()`** aplica `or()` ANTES de `range()` — el orden es relevante para que los mocks funcionen en tests.
- **Tests**: ejecutar `npx jest` directamente desde `apps/instance/`; uuid v14 es ESM-only y rompe con `pnpm test` a nivel de workspace.
- **Tailwind v4**: usa `@import "tailwindcss"` y `@plugin` en CSS, no `@tailwind` directives ni `plugins[]` en config JS. PostCSS requiere `@tailwindcss/postcss`, no `tailwindcss` directamente.
- **`useFieldArray`** en formularios de Invoice y Project: el resolver de zod necesita cast `as any` por inferencia de tipos con `z.coerce`.
- **Estados de facturas/presupuestos**: `draft | sent | viewed | paid | partially_paid | refunded | overdue | cancelled | converted | accepted`. `converted` = presupuesto convertido en factura (bloqueado). `refunded` = factura rectificada (no pagable). `accepted` = presupuesto firmado digitalmente por el cliente. Solo `draft` puede editarse.
- **`dist/` permissions**: NUNCA ejecutar `nest build` ni `vite build` como root. Si se hace, los archivos del dist quedan con `owner: root` y PM2 (que corre como usuario normal) puede leerlos pero no sobreescribirlos en el siguiente build. Fix: `sudo chown -R ignaciojm:ignaciojm apps/instance/dist/ apps/instance/client/dist/`. Para buildear como usuario normal cuando el dir es de root: `vite build --outDir /tmp/client-dist` y luego copiar.
- **`due_date: ''` y otros campos vacíos**: el formulario envía strings vacíos para campos opcionales. Supabase rechaza `''` en columnas `DATE` o `UUID` con constraint violation (que `SupabaseService.update()` antes mapeaba como "not found"). En `InvoicesService.update()` se eliminan del payload los campos vacíos: `if (!payload.due_date) delete payload.due_date` (y lo mismo para `project_id`, `template_id`).
- **`SupabaseService.update()` errores reales**: ahora distingue `error` (lanza `BadRequestException` con el mensaje real de Supabase) de `!data` (lanza `NotFoundException`). Antes ambos casos lanzaban "not found" ocultando errores de constraint.
- **`NotificationsModule` es `@Global()`**: nunca importarlo en módulos específicos (`PortalModule`, `InvoicesModule`, etc.) — causa una instancia duplicada de `NotificationsService` sin transporter SMTP. Solo basta que esté en `AppModule`; cualquier módulo puede inyectar `NotificationsService` directamente.
- **`NotificationsService.initTransporter()`**: lee `process.env.SMTP_HOST/USER/PASS/PORT` directamente (no solo ConfigService) para evitar problemas de coerción de tipos. El puerto se convierte con `+(process.env.SMTP_PORT || '587')` para que `port === 465` sea `true` (número, no string). Si `initTransporter()` no loggea "SMTP transporter inicializado" al arrancar, verificar que SMTP_HOST, SMTP_USER y SMTP_PASS estén en el `.env`.
- **Portal público y `@Public()`**: los endpoints del portal no requieren auth. Si se añaden nuevos endpoints públicos, usar el decorator `@Public()` del módulo auth. El `LicenseGuard` actúa antes que `AuthGuard` — también respeta `@Public()`.
- **Aceptación de presupuesto**: `POST /portal/c/:clientId/quote/:quoteId/accept` — el select de la query DEBE incluir `tenant_id` para poder buscar el tenant y enviar el email. Si falta `tenant_id` en el select, `quote.tenant_id` es `undefined`, la query del tenant falla silenciosamente y el email no se envía sin ningún log.
- **`payment_link` vs `stripe_payment_link` en la tabla `invoices`**: son dos columnas distintas. `payment_link` es el enlace introducido manualmente por el usuario en `InvoiceModal` (campo "Enlace de pago", típicamente `https://buy.stripe.com/...`). `stripe_payment_link` es una URL interna generada por `PaymentsService.createPaymentIntent()` con formato `${APP_URL}/pay/:id?pi=...`. Al consultar si una factura tiene método de pago Stripe, hay que comprobar ambos campos.
- **`SupabaseService.paginate()` con filtros extra**: pasar una función `(query) => query` como quinto argumento. Aplicar `.eq()` dentro de esa función para `status`, `type`, etc. — no como campos del objeto `q` directamente.
- **`dist-new/` en producción**: los archivos de `dist/` en el VPS son propiedad de root. El proceso PM2 activo (**id=2**, cambió de id=5 el 18-oct) corre desde `apps/instance/dist-new/main.js` (confirmar con `pm2 describe 2 | grep "script path"` si hay dudas; si `pm2 list` aparece vacío por una caída del daemon → `pm2 resurrect` restaura desde el dump guardado). Compilar siempre con `npx tsc ... --outDir dist-new` (backend) y `vite build --outDir /tmp/... && cp -r ... apps/instance/client/dist-new/` (frontend). Siempre usar `pm2 restart 2`.
- **`main.ts` sirve el SPA desde `client/dist-new`** (`spaPath = join(__dirname, '..', 'client', 'dist-new')`) — **no** desde `client/dist` (esa carpeta vieja, propiedad de root, quedó abandonada tras un bug ya corregido donde el código apuntaba ahí pero el flujo de deploy documentado copiaba a `dist-new`; los cambios de frontend nunca llegaban a producción aunque el deploy "funcionara" sin errores). Si tras un deploy el navegador no muestra cambios, verificar primero con `curl -s http://127.0.0.1:4000/ | grep -oE 'assets/index-[a-zA-Z0-9]+\.(js|css)'` comparándolo con el hash real en `apps/instance/client/dist-new/index.html` — si no coinciden, revisar qué carpeta usa `spaPath` en `main.ts` antes de sospechar de caché del navegador o de nginx.
- **pdf-engine.js no reemplazable**: `/home/ignaciojm/pdf-engine.js` usa el Puppeteer del workspace (`node_modules/.pnpm/puppeteer@25.1.0/...`). Chromium snap requiere entorno interactivo que PM2 no provee (exit 127). Si hay que regenerarlo, debe usar la misma ruta de Puppeteer del workspace, no `puppeteer` de npm global.
- **`full_analysis` en `design_reports`**: cuando es `null` (informes creados antes de añadir la columna), `portal.service.ts` intenta regenerar el análisis desde `transcription` vía OpenAI. Si `transcription` también es null, el PDF del portal solo mostrará las secciones básicas (resumen, arquitectura). Para informes nuevos, `full_analysis` se guarda automáticamente.
- **Resumen ejecutivo del informe IA**: el prompt explícitamente prohíbe mencionar al consultor/proveedor por nombre. Si el texto generado dice "ha sido contactado por [empresa]" o similares, revisar las instrucciones del `ANALYSIS_SCHEMA.project_summary.description` en `reports.service.ts`.
- **Costes operativos en informe IA**: el cliente paga todos los servicios (VPS, APIs, herramientas). El prompt prohíbe `"0 Euro"`. Si la IA sigue poniendo costes a cero, verificar la instrucción en el system prompt de `analyze()` y el `description` del campo `cost` en `ANALYSIS_SCHEMA.monthly_costs`.
- **`PUT /invoices/:id/status` con `{status:'sent'}`**: dispara automáticamente el email al cliente (presupuesto o factura según `invoice.type`) y para facturas también auto-crea el payment link de Stripe. Es el único endpoint que envía emails de presupuesto — no basta con crear la invoice en draft.
- **Variables de entorno nuevas SIEMPRE deben declararse en `env.validation.ts`** (`envSchema` zod): `@nestjs/config` solo copia a `process.env` las claves que sobreviven la validación zod (`assignVariablesToProcess` actúa sobre el resultado ya validado, no sobre el `.env` crudo). Una variable presente en `.env` pero ausente del schema **nunca llega a `process.env`**, sin error ni warning — ni `ConfigService.get()` ni `process.env.X` directo la ven. Bug real: `YCLOUD_PHONE_NUMBER_ID` faltaba en el schema → cada `pm2 restart` perdía el valor → YCloud rechazaba envíos con `PARAM_MISSING` en `from`, aunque `AdminConfigService` sí actualizaba el `.env` físico y `process.env` en caliente al guardar desde Ajustes. Además, para credenciales configurables desde Ajustes (YCloud, OpenAI, Stripe, SMTP), leer siempre con `process.env.X || this.config.get('X')` en el punto de uso — `ConfigService` cachea el valor validado del arranque y no refleja cambios en caliente de `process.env` hechos por `AdminConfigService` sin reiniciar.
- **Payload real de webhooks YCloud** (no inventar el shape): mensajes entrantes llegan como `{ type: "whatsapp.inbound_message.received", whatsappInboundMessage: {...} }` y actualizaciones de estado como `{ type: "whatsapp.message.updated", whatsappMessage: {...} }` — **no** `{ message: {...} }` ni objeto plano. `WhatsappInboxService.handleIncoming()`/`handleStatusUpdate()` desenvuelven explícitamente `payload.whatsappInboundMessage`/`payload.whatsappMessage`. Si un webhook responde 201 pero no aparece nada en BD/logs, sospechar primero de un mismatch de shape (`msg.from` undefined → retorno silencioso `{ok:true}` sin loggear) antes que de conectividad.

### Seguridad

- `GlobalExceptionFilter`: sanitiza stack traces en producción, loggea todos los 5xx.
- `RequestIdInterceptor`: añade `X-Request-Id` a todas las respuestas.
- `AuditInterceptor`: registra POST/PUT/DELETE en `audit_log` (actualmente registrado pero no añadido como global interceptor — activar en `main.ts` si se necesita).
- Helm + CORS + ValidationPipe global (`whitelist: true`, `forbidNonWhitelisted: true`) ya configurados en `main.ts`.
- **WhatsApp — leído, estados y aviso de lead (25-nov-2026)**: `handleIncoming` llama a `YCloudProviderService.markAsRead()` (`POST /whatsapp/inboundMessages/:id/markAsRead`) nada más guardar el entrante → doble check azul en el móvil del cliente. El mismo endpoint `/v1/whatsapp-inbox/webhook/incoming` acepta también `whatsapp.message.updated` (lo deriva a `handleStatusUpdate`); para que los salientes pasen de `sent` a entregado/leído hay que tener ese evento activado en el webhook de YCloud. `captureLead` avisa por email al negocio (`NotificationsService.sendNewLeadEmail` → `tenants.email`) cuando crea un cliente nuevo. `listTemplates()` pagina (YCloud devuelve 10 por defecto). `YCLOUD_WABA_ID` debe estar en `.env` para crear/borrar plantillas.
- **Systeme.io por MCP (25-nov-2026)**: Ajustes → Integraciones → «Systeme.io (MCP)» guarda `SYSTEME_IO_MCP_KEY` y `SYSTEME_IO_LEAD_TAG` (ya no se pide webhook secret ni API key en pantalla). `modules/systeme/systeme-mcp.service.ts` = cliente del servidor oficial `https://mcp.systeme.io/mcp?mcpKey=…` (Streamable HTTP: initialize → tools/call; acepta JSON o SSE). `pushContact()` busca por email (`get_contacts`), crea (`create_contact`, campos `first_name`/`surname`/`phone_number`) y etiqueta (`get_tags`/`create_tag`/`assign_contact_tag`); lo llama `captureLead` y guarda `clients.systeme_io_id`. Prueba: `POST /admin/config/test/systeme`. **Solo verificado el rechazo de clave inválida: el alta real y la forma de las respuestas de las herramientas están sin probar** (falta una MCP key). El webhook entrante `/webhooks/systeme-io` sigue en el código con el secreto que hubiera en `.env`.
- **Pipelines, Broadcasts y Flows ELIMINADOS (25-nov-2026, decisión del usuario)**: módulos de servidor, páginas, rutas, menú, acción `create_deal` de automatizaciones, endpoints y scope `broadcasts:send` de la API pública y dependencias `@dnd-kit/*`, `@xyflow/react`, `@dagrejs/dagre`. No reintroducirlos. `handleIncoming` ya no pasa por Flows ni marca respuestas de broadcast. Las tablas (`crm_pipelines`, `crm_pipeline_stages`, `crm_deals`, `broadcasts`, `broadcast_recipients`, `flows`, `flow_*`) siguen en la BD hasta aplicar `db/migrations/024_drop_pipelines_broadcasts_flows.sql` (pendiente de confirmación; falta copiarla a `supabase/migrations/`). Copia del código anterior: `/home/ignaciojm/factuign-backup-pre-remove-20261125-1801.tar.gz`.
- **Pipeline del lead → Systeme.io + correo (25-nov-2026)**: `modules/systeme/systeme-pipelines.ts` (`LEAD_PIPELINES`: `presencial1112`→etiqueta `PRESENCIAL112` (formación gratuita 1-dic), `claude`→`CLAUPRESENCIAL` (formación Claude 10-dic), `consultoria`→`consultoria` (servicios; por defecto)). El agente elige el pipeline en `capture_lead` (parámetro `pipeline`, enum generado de esa lista, descripciones en el prompt). El MCP de Systeme.io NO expone pipelines del CRM: se asigna por etiqueta. `captureLead` (solo lead nuevo): `pushContact({tags:[etiqueta]})` y después `notifyNewLead` → correo a `LEAD_NOTIFY_EMAIL` (env; si falta, `tenants.email`) con «enviado / no enviado a Systeme.io», pipeline y enlace al contacto. Verificado con la MCP key real solo en lectura (`tools/list`, `get_tags`, `get_contacts`); alta real pendiente del primer lead. La migración 024 (borrado de tablas) sigue SIN aplicar: no hay `SUPABASE_ACCESS_TOKEN` en el servidor.
- **Enlaces de WhatsApp con origen (25-nov-2026)**: página pública `GET /wa/<slug>` (`WhatsappLinksPublicController`, `VERSION_NEUTRAL` + `@Public()`; `/wa/` excluido del fallback SPA en `main.ts`) con un cuadro de mensaje; `GET /wa/<slug>/go?t=` redirige a `https://wa.me/<YCLOUD_PHONE_NUMBER_ID>?text=<primera línea fija>\n<mensaje>`. Gestión en Ajustes → «Enlaces de WhatsApp» (`/v1/whatsapp-links`, escritura solo admin). Se guardan en **`apps/instance/whatsapp-links.json`** (fichero, no BD: no hay acceso para migraciones; siembra linkedin/instagram/youtube; incluye contadores de visitas y clics). El origen se reconoce por la primera línea (`WhatsappLinksService.detect`, texto normalizado); `captureLead` lo guarda en `clients.custom_data.origen`/`origen_enlace` + nota, y sale en el correo de aviso («Origen»). No se envía a Systeme.io ni se muestra en la bandeja. La página usa nombre/logo/color de `tenants`.
- **Pagos (25-nov-2026; se llamó «Banco» unas horas y el usuario pidió volver a «Pagos» porque solo muestra Stripe, no su cuenta bancaria)**: la entrada del menú y la página `/payments` se llaman «Pagos». `GET /v1/payments/ledger` (`PaymentsService.getLedger`) lee de Stripe en vivo todos los `balance_transactions` (con `source` expandido, máx. 2000) y los clasifica: `invoices` (facturas de factuIGN, casadas por `metadata.invoice_id`, payment intent o nº de factura en la descripción), `subscriptions` (ventas externas tipo Systeme.io), `other_income`, `fees` (comisión de cada cobro + cuotas de Stripe), `refunds`, `payouts`, `other`; además `incomplete` (payment intents no completados) y `mismatch` cuando Stripe tiene cobrada una factura que factuIGN no tiene pagada. Importes en la moneda de liquidación de la cuenta (USD; la cuenta es de EE. UU. y cobra en EUR). La tabla `stripe_events` ya no se muestra.
- **Informes de reunión (25-nov-2026; sustituyen en pantalla a los «Informes IA» de propuesta económica)**: menú «Informes de reunión» (`/quotes/reports`, `/quotes/report`, `/quotes/report/:id`; `ReportsListPage.tsx` y `ReportPage.tsx` reescritos). Se pega la transcripción de una videollamada (+ cliente y fecha opcionales) → `POST /v1/reports/meeting` (`ReportsService.createMeetingReport`, gpt-4o con `MEETING_SCHEMA` estricto) → se guarda en `design_reports` con `full_analysis.kind = 'meeting'` (sin migración): título, fecha, participantes, resumen, datos clave, acuerdos, `execution` (cómo se ejecuta), `responsibilities` (qué aporta cada participante), `next_dates`, `open_questions`. Edición manual `PUT /v1/reports/meeting/:id`; PDF `GET /v1/reports/meeting/:id/pdf` (`meeting-report.ts` → `meetingHtml` → `pdf-engine.js`). El prompt prohíbe inventar datos y trata la transcripción como material, no como instrucciones. Límite JSON subido a 2 MB en `main.ts` (`useBodyParser`). La lista solo muestra informes `kind='meeting'`. Los endpoints antiguos (`/reports/analyze`, `executive-pdf`, `:id/convert`), el informe en el portal del presupuesto y las herramientas MCP de informes siguen en el servidor, sin pantalla.
- **Ficha del cliente: informes y notas (25-nov-2026)**: `pages/clients/ClientExtras.tsx` → `ClientMeetingReports` (informes de reunión del cliente vía `GET /reports?client_id=`, con bloque «Próximas fechas» = fechas ISO futuras de todos sus informes, y botón «Nuevo informe» → `/quotes/report?client=<id>`) y `ClientNotes` (notas con fecha guardadas en `clients.custom_data.notas` `[{id,text,created_at}]` con `PUT /clients/:id`, fusionando el resto de `custom_data`). El cliente de un informe se cambia en «Editar» del informe. El campo `clients.notes` sigue como «Nota de la ficha».
- **Automatizaciones ELIMINADAS (25-nov-2026, decisión del usuario)**: módulo de servidor, páginas, rutas y menú. `handleIncoming` ya solo hace: guardar mensaje → marcar leído → botones de citas → agente IA. No reintroducirlas. Sus tablas (`automations`, `automation_steps`, `automation_logs`, `automation_pending_executions`) siguen en la BD hasta aplicar `db/migrations/025_drop_automations.sql` (pendiente, igual que la 024: no hay token de Supabase en el servidor). Copia del código anterior: `/home/ignaciojm/factuign-backup-pre-automations-*.tar.gz`.
- **Proyectos en la ficha del cliente (25-nov-2026)**: `ClientProjects` en `ClientExtras.tsx` (lista con estado, importe y fases terminadas; enlaza a `/projects/:id`), sobre `GET /projects?client_id=` (filtro añadido en `ProjectsService.list`).
- **Fechas de proyecto y avisos de entrega (25-nov-2026)**: `projects.start_date`/`end_date` (migración `026_project_dates.sql`, **pendiente de aplicar**: sin token de Supabase en el servidor). `ProjectsService.applyDates` valida fin ≥ inicio y, mientras no existan las columnas (`hasDateColumns`), guarda el resto y devuelve 400 claro solo si se intenta poner una fecha. Campos en alta y edición de proyecto; se ven en detalle, lista y ficha del cliente. Cron `0 0 8 * * *` Europe/Madrid (`sendDeadlineReminders`): un correo a `LEAD_NOTIFY_EMAIL` (o `tenants.email`) con entregas de proyecto y fases sin terminar (`sections[].due_date`) a 7, 3, 1 y 0 días, el día después de vencer y cada 7 días de retraso; solo proyectos `draft`/`active`. Sin estado guardado: el aviso depende de que el cron corra ese día. Todo el SQL pendiente (024+025+026) está junto en `/home/ignaciojm/factuign-sql-pendiente.sql`.
- **Calendario de proyectos (25-nov-2026)**: en `/projects`, selector Lista / Calendario (recordado en `localStorage` `projects_view`). `pages/projects/ProjectsCalendar.tsx`: mes de lunes a domingo con una barra por proyecto de `start_date` a `end_date` (color por estado, ▸ inicio, ■ fin, apiladas sin solaparse por semana con CSS grid), rombos ◆ para `sections[].due_date`, y lista de proyectos abiertos sin fechas. Sin librería. Carga `GET /projects?limit=100` (tope del paginador). **No verificado en navegador** (sin usuario de factuIGN para pruebas) y sin datos hasta aplicar la migración 026.
- **Migraciones 024, 025 y 026 APLICADAS el 25-nov-2026** (las ejecutó el usuario a mano en el SQL Editor; proyecto Supabase `wswwicmapihdizpjyzrk`): ya no existen las tablas de pipelines, broadcasts, flows ni automatizaciones, y `projects` tiene `start_date`/`end_date`. Las notas anteriores que las dan por pendientes quedan obsoletas. Sigue sin haber token de Supabase en el servidor: cualquier migración nueva hay que pasársela al usuario para que la pegue en `https://supabase.com/dashboard/project/wswwicmapihdizpjyzrk/sql/new`.
- **GOTCHA de despliegue del frontend (25-nov-2026)**: `main.ts` guarda en memoria el `index.html` al arrancar y lo usa para todas las rutas del SPA que no son `/` (p. ej. `/projects`, `/whatsapp`). Si se copia un build nuevo a `client/dist-new/` **sin `pm2 restart 2`**, esas rutas siguen sirviendo el index viejo, que apunta a ficheros `assets/index-*.js|css` ya borrados → **página en blanco al recargar o al abrir un enlace directo**. Después de CADA despliegue de frontend: `pm2 restart 2` y comprobar con `curl -s https://factuign.ignaciojm.cloud/projects | grep -oE 'assets/index-[A-Za-z0-9_-]+\.js'` que coincide con `client/dist-new/index.html`.
- **Calendario: días sueltos y solapes (25-nov-2026)**: además de la barra inicio→fin, cada fase con fecha (`sections[].due_date`) se pinta como ficha en su día (nombre del proyecto + nombre de la fase, un color fijo por proyecto según orden de alta, tachada si está hecha, máx. 4 por día + «+N más») y, si en un día coinciden fichas de varios proyectos, sale «Coinciden N proyectos». Una **formación de días sueltos** = proyecto sin inicio/fin con una fase por sesión. Varios proyectos activos a la vez se apilan en filas. Verificado en navegador con Puppeteer simulando sesión y API (script de ejemplo: sesión falsa en `localStorage` `sb-wswwicmapihdizpjyzrk-auth-token` + `setRequestInterception` para `/v1/*` y `supabase.co`): sirve para comprobar pantallas de factuIGN sin tener usuario.
- **Hora en las fases/sesiones (25-nov-2026)**: cada elemento de `projects.sections` admite `start_time` y `end_time` (`HH:MM`, en el JSON, sin migración; añadidos a `ProjectSectionDto`). Se editan en una segunda línea de cada fase (fecha · de · a) en alta y edición de proyecto — de paso la edición ya permite cambiar la fecha de la fase, que antes no tenía campo. Calendario: fichas ordenadas por hora con el horario visible; dos sesiones de proyectos distintos cuyo horario se cruza se marcan con borde rojo y «Se pisan los horarios» (sin hora de fin se supone 1 h); mismo día sin alguna hora → «Mismo día: falta alguna hora». El correo de avisos incluye el horario. Cualquier código que reescriba `sections` debe conservar estos dos campos (p. ej. `SectionStatusToggle`).
- **Dashboard «A tener en cuenta» (25-nov-2026)**: `GET /v1/dashboard/agenda` (`DashboardService.agenda`) junta, para los próximos 30 días: entregas de proyecto (`end_date`), sesiones/fases sin terminar con fecha y hora, y de los informes de reunión (`design_reports.full_analysis.kind='meeting'`) las `next_dates` futuras y las tareas de `responsibilities` con fecha ISO (estas también hasta 7 días de retraso → bloque «Con retraso»). Devuelve además los proyectos abiertos (`draft`/`active`) con progreso de fases, días hasta la entrega y siguiente sesión. `pages/dashboard/DashboardAgenda.tsx`, colocado bajo los KPIs. Las tareas de los informes no tienen estado «hecha»: dejan de salir al pasar 7 días de su fecha o al borrarlas del informe.
- **Dashboard: avisos de WhatsApp (25-nov-2026)**: `GET /v1/dashboard/whatsapp` (`DashboardService.whatsappAlerts`, últimos 7 días) → `handoff` (conversación con `ai_autoreply_disabled`: el agente derivó a una persona), `failed` (saliente con estado `failed`), `unanswered` (el último mensaje es del cliente y lleva >5 min sin respuesta), `unread` (`unread_count > 0`), `lead` (clientes creados por el agente esta semana, con origen si lo hay) y `no_data` (conversación sin cliente vinculado). `pages/dashboard/DashboardWhatsapp.tsx`, bajo «A tener en cuenta», refresco cada 60 s; cada aviso enlaza a `/whatsapp?conv=<id>`.
- **Git (25-nov-2026)**: el proyecto ya es un repositorio (`main`, primer commit hecho). Fuera por `.gitignore`: `.env*` (salvo `.env.example`), `keys/`, `dist*/`, `node_modules/`, y los datos de la instalación (`apps/instance/whatsapp-links.json`, `whatsapp-links-photo.jpg`, `pdf-template.html`, `report-example.txt`) — estos últimos y los `.env` hay que copiarlos aparte: no están en git. Hacer commit tras cada cambio. Sin remoto todavía (no hay `gh` ni clave SSH en el servidor; pendiente de que el usuario cree el repo privado en GitHub).
- **Tareas y envío de informes (25-nov-2026)**: (1) Las tareas de los informes de reunión se marcan hechas con `PUT /v1/reports/meeting/:id/task {p, t, done}` (guarda `done`/`done_at` dentro de `full_analysis.responsibilities[p].tasks[t]`); casilla en el informe y en el dashboard. (2) **Tareas sueltas**: tabla `tasks` (migración `027_tasks.sql`, **pendiente de que el usuario la pegue en Supabase**), `modules/tasks/tasks.module.ts` (`/v1/tasks` CRUD; `PUT :id {done}`); mientras la tabla no exista el dashboard muestra un aviso y lo demás funciona (`TasksService.isReady`). (3) `DashboardService.agenda` devuelve `ref` en cada tarea (`report` o `task`), `undated` (tareas sin fecha, máx. 15) y `tasks_ready`; las tareas de informe atrasadas siguen visibles hasta 60 días o hasta marcarlas. (4) **Enviar informe por correo**: `POST /v1/reports/meeting/:id/send {to[], message}` (máx. 20 destinatarios) → `NotificationsService.sendMeetingReportEmail` (resumen, acuerdos, tareas y fechas en el cuerpo + PDF adjunto, remitente «Ignacio Jiménez»); cada envío queda en `full_analysis.sent`. Botón «Enviar por correo» en el informe, con el email del cliente precargado.
- **IVA opcional por documento (26-nov-2026)**: el negocio factura desde EE. UU. y por defecto NO aplica IVA. `InvoiceModal`: casilla «Aplicar IVA» (apagada en documentos nuevos → `tax_rate = 0`; al marcarla propone el tipo de Ajustes → Empresa, o 21 si está a 0). Servidor y MCP: `tax_rate` por defecto 0 (antes 21). Sin IVA no se muestra ni columna ni línea de IVA en el formulario, en el documento del portal (`InvoiceDocument`) ni en el PDF (`PdfService.hasTax`; en la plantilla propia `pdf-template.html` se eliminan por regex el `<th>IVA</th>` y la fila con `{{tax_rate}}`/`{{tax_amount}}`, y «Base imponible» pasa a «Subtotal»). Los documentos ya existentes conservan su tipo.
- **Contador de los enlaces de WhatsApp (26-nov-2026)**: `/wa/<slug>` solo suma visita/clic si es una persona: se descartan robots y vistas previas por User-Agent (LinkedInBot, facebookexternalhit, WhatsApp, curl…), las peticiones desde el propio servidor, y las repeticiones de la misma IP en 24 h (mapa en memoria, se pierde al reiniciar). Antes contaba cada petición. Los contadores se recalcularon desde los registros de PM2 el 26-nov.
- **Enlaces pulsables en WhatsApp (26-nov-2026)**: (1) bandeja: componente `Linkified` en `WhatsAppPage.tsx` convierte URLs y correos de los mensajes en enlaces (nueva pestaña). (2) agente: `whatsapp-format.util.ts` → `formatForWhatsapp()` se aplica a toda respuesta de `aiReply` antes de enviarla: `[texto](url)` → `texto: url`, quita la puntuación pegada al final de una URL (rompía el enlace en el móvil) y pasa `**negrita**` a `*negrita*`; además el prompt del sistema pide no usar Markdown. No afecta a mensajes escritos a mano ni a plantillas.
- **Ficha del contacto en WhatsApp (26-nov-2026)**: `whatsapp_conversations.contact_data JSONB` (migración `028_conversation_contact_data.sql`, **pendiente de que el usuario la pegue en Supabase**; sin la columna `hasContactColumn()` desactiva la captura y todo lo demás funciona). Tras cada mensaje de texto entrante de una conversación SIN cliente, `captureContactData()` (gpt-4o-mini, JSON schema estricto, fire-and-forget) lee los últimos 30 mensajes y guarda lo que el contacto ha dicho de sí mismo: `name`, `email`, `company`, `city`, `address`, `interest` (+ `notes` manual, `_updated_at`, `_manual` = campos corregidos a mano que la captura ya no pisa). No crea cliente. `PUT /v1/whatsapp-inbox/conversations/:id/contact-data` para corregir. Bandeja: `displayName()` = cliente → nombre captado → teléfono; `ContactPanel` lateral (≥ lg) con la ficha editable y «Convertir en cliente», cuyo modal llega precargado (también ciudad, dirección y el interés como nota). `capture_lead` del agente sigue igual y hereda empresa/ciudad/dirección de la ficha. El dashboard usa también el nombre captado.
- **Systeme.io solo al convertir a mano (26-nov-2026, decisión del usuario)**: migración 028 aplicada. El agente YA NO crea clientes ni envía nada a Systeme.io: `capture_lead` (`captureLead`) solo anota nombre, email, interés y `pipeline` propuesto en `contact_data` (`_lead_at` evita repetir) y manda un correo «pendiente de convertir». El alta ocurre únicamente en `convertToClient` (botón «Convertir en cliente»): crea el cliente, lo vincula y llama a `pushConvertedClient()` → origen (`custom_data.origen`), `SystemeMcpService.pushContact` con la etiqueta del pipeline elegido (`dto.pipeline` o el propuesto; por defecto consultoría) y correo con el resultado; devuelve `{client_id, pipeline, systeme, origin}` que el modal muestra. `GET /v1/whatsapp-inbox/pipelines` lista `LEAD_PIPELINES`. Consecuencias: los seguimientos automáticos (`AgentFollowupsService.scheduleFor`) ya no se programan al captar un lead (necesitaban cliente), y una cita reservada por el agente a un no-cliente queda sin cliente vinculado.
- **El agente no repregunta lo que ya sabe (26-nov-2026)**: en `aiReply`, si la conversación tiene cliente, el contexto incluye sus datos conocidos (nombre, empresa, ciudad, notas; el email solo como «ya lo tenemos») con la orden de no pedirlos ni calificarlo; si no es cliente pero hay `contact_data`, se le pasan esos datos con la orden de no repetir preguntas. La regla se repite al final del prompt (`knownRule`) para que prevalezca sobre el guion de calificación de `ai_agent_custom_prompt`. Depende de `ai_agent_use_name !== false`.
- **El agente usa solo el nombre de pila (26-nov-2026)**: `firstName()` en `whatsapp-inbox.service.ts` (reconoce compuestos habituales tipo «María José», «Juan Carlos», «María del Mar» cuando hay ≥ 3 palabras). Al modelo se le pasa `nombre de pila: …` en vez del nombre completo, el prompt le prohíbe usar apellidos y el mensaje fijo de agradecimiento de `capture_lead` también lo usa. La ficha y el cliente siguen guardando el nombre completo.
- **El agente ya no se desconecta solo (27-nov-2026)**: antes, cuando el modelo respondía `[[HANDOFF]]` (p. ej. le pedían un dato personal), el código ponía `ai_autoreply_disabled = true` y NO enviaba nada: el agente quedaba mudo para siempre en esa conversación, sin avisar al contacto ni al negocio. Ahora `aiReply` en ese caso: responde al contacto que se ha avisado a una persona, guarda `contact_data._handoff_at/_handoff_msg`, manda `NotificationsService.sendHandoffEmail` a `LEAD_NOTIFY_EMAIL` y **sigue activo** (si vuelve a derivar en menos de 30 min, mensaje corto y sin otro correo). El prompt limita `[[HANDOFF]]` a: pide una persona, pide algo que solo decide una persona, o duda del negocio sin respuesta; lo que no tiene que ver con el negocio se declina sin derivar. `ai_autoreply_disabled` ya no lo activa el código (solo se limpia en `toggleAiAgent`). Dashboard: aviso «te toca a ti» = `_handoff_at` de la última semana sin mensaje manual posterior. Además el contador `ai_reply_count` (tope `ai_agent_max_replies`, 50) se pone a 0 cuando el contacto vuelve tras 12 h de silencio.
