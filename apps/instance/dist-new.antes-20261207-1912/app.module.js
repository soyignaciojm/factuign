"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const schedule_1 = require("@nestjs/schedule");
const throttler_1 = require("@nestjs/throttler");
const nestjs_pino_1 = require("nestjs-pino");
const env_validation_1 = require("./config/env.validation");
const supabase_provider_1 = require("./config/supabase.provider");
const license_module_1 = require("./modules/license/license.module");
const auth_module_1 = require("./modules/auth/auth.module");
const health_module_1 = require("./modules/health/health.module");
const company_module_1 = require("./modules/company/company.module");
const clients_module_1 = require("./modules/clients/clients.module");
const projects_module_1 = require("./modules/projects/projects.module");
const templates_module_1 = require("./modules/templates/templates.module");
const invoices_module_1 = require("./modules/invoices/invoices.module");
const pdf_module_1 = require("./modules/pdf/pdf.module");
const payments_module_1 = require("./modules/payments/payments.module");
const webhooks_module_1 = require("./modules/webhooks/webhooks.module");
const whatsapp_module_1 = require("./modules/whatsapp/whatsapp.module");
const systeme_module_1 = require("./modules/systeme/systeme.module");
const dashboard_module_1 = require("./modules/dashboard/dashboard.module");
const tasks_module_1 = require("./modules/tasks/tasks.module");
const tickets_module_1 = require("./modules/tickets/tickets.module");
const email_inbox_module_1 = require("./modules/email-inbox/email-inbox.module");
const notifications_module_1 = require("./modules/notifications/notifications.module");
const admin_config_module_1 = require("./modules/admin-config/admin-config.module");
const reports_module_1 = require("./modules/reports/reports.module");
const portal_module_1 = require("./modules/portal/portal.module");
const mcp_module_1 = require("./modules/mcp/mcp.module");
const crm_tags_module_1 = require("./modules/crm-tags/crm-tags.module");
const ai_knowledge_module_1 = require("./modules/ai-knowledge/ai-knowledge.module");
const google_calendar_module_1 = require("./modules/google-calendar/google-calendar.module");
const agent_followups_module_1 = require("./modules/agent-followups/agent-followups.module");
const api_keys_module_1 = require("./modules/api-keys/api-keys.module");
const public_api_module_1 = require("./modules/public-api/public-api.module");
const saas_module_1 = require("./modules/saas/saas.module");
const token_query_middleware_1 = require("./common/token-query.middleware");
let AppModule = class AppModule {
    configure(consumer) {
        consumer.apply(token_query_middleware_1.TokenQueryMiddleware).forRoutes('*');
    }
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            config_1.ConfigModule.forRoot({ isGlobal: true, validate: env_validation_1.validateEnv, envFilePath: '.env' }),
            schedule_1.ScheduleModule.forRoot(),
            nestjs_pino_1.LoggerModule.forRoot({
                pinoHttp: {
                    level: process.env.LOG_LEVEL ?? 'info',
                    transport: process.env.NODE_ENV !== 'production' ? { target: 'pino-pretty' } : undefined,
                },
            }),
            throttler_1.ThrottlerModule.forRoot([
                { name: 'short', ttl: 1000, limit: 10 },
                { name: 'medium', ttl: 60000, limit: 1000 },
            ]),
            health_module_1.HealthModule,
            license_module_1.LicenseModule,
            auth_module_1.AuthModule,
            company_module_1.CompanyModule,
            clients_module_1.ClientsModule,
            projects_module_1.ProjectsModule,
            templates_module_1.TemplatesModule,
            invoices_module_1.InvoicesModule,
            pdf_module_1.PdfModule,
            payments_module_1.PaymentsModule,
            webhooks_module_1.WebhooksModule,
            whatsapp_module_1.WhatsappModule,
            systeme_module_1.SystemeModule,
            dashboard_module_1.DashboardModule,
            tasks_module_1.TasksModule,
            tickets_module_1.TicketsModule,
            email_inbox_module_1.EmailInboxModule,
            notifications_module_1.NotificationsModule,
            admin_config_module_1.AdminConfigModule,
            reports_module_1.ReportsModule,
            portal_module_1.PortalModule,
            mcp_module_1.McpModule,
            crm_tags_module_1.CrmTagsModule,
            ai_knowledge_module_1.AiKnowledgeModule,
            google_calendar_module_1.GoogleCalendarModule,
            agent_followups_module_1.AgentFollowupsModule,
            api_keys_module_1.ApiKeysModule,
            public_api_module_1.PublicApiModule,
            saas_module_1.SaasModule,
        ],
        providers: [supabase_provider_1.SupabaseClientProvider, supabase_provider_1.SupabaseAdminProvider],
        exports: [supabase_provider_1.SupabaseClientProvider, supabase_provider_1.SupabaseAdminProvider],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map