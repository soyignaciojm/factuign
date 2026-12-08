import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LOG_REDACT, logRequest } from './common/log-redact';
import { AppThrottlerGuard } from './common/app-throttler.guard';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { validateEnv } from './config/env.validation';
import { SupabaseClientProvider, SupabaseAdminProvider } from './config/supabase.provider';
import { LicenseModule } from './modules/license/license.module';
import { AuthModule } from './modules/auth/auth.module';
// import { QueueModule } from './modules/queue/queue.module'; // Requires Redis
import { HealthModule } from './modules/health/health.module';
import { CompanyModule } from './modules/company/company.module';
import { ClientsModule } from './modules/clients/clients.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { TemplatesModule } from './modules/templates/templates.module';
// TemplatesModule already imported from './modules/templates/templates.module';
import { InvoicesModule } from './modules/invoices/invoices.module';
import { PdfModule } from './modules/pdf/pdf.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { VerifactuModule } from './modules/verifactu/verifactu.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';
import { WhatsappModule } from './modules/whatsapp/whatsapp.module';
import { SystemeModule } from './modules/systeme/systeme.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { TicketsModule } from './modules/tickets/tickets.module';
import { EmailInboxModule } from './modules/email-inbox/email-inbox.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AdminConfigModule } from './modules/admin-config/admin-config.module';
import { ReportsModule } from './modules/reports/reports.module';
import { PortalModule } from './modules/portal/portal.module';
import { McpModule } from './modules/mcp/mcp.module';
import { CrmTagsModule } from './modules/crm-tags/crm-tags.module';
import { AiKnowledgeModule } from './modules/ai-knowledge/ai-knowledge.module';
import { GoogleCalendarModule } from './modules/google-calendar/google-calendar.module';
import { AgentFollowupsModule } from './modules/agent-followups/agent-followups.module';
import { ApiKeysModule } from './modules/api-keys/api-keys.module';
import { PublicApiModule } from './modules/public-api/public-api.module';

import { TokenQueryMiddleware } from './common/token-query.middleware';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, envFilePath: process.env.ENV_FILE || '.env' }),
    ScheduleModule.forRoot(),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        transport: process.env.NODE_ENV !== 'production' ? { target: 'pino-pretty' } : undefined,
        redact: LOG_REDACT,
        serializers: { req: logRequest },
      },
    }),
    // Por IP. Holgado para el uso normal (una pantalla lanza muchas peticiones a la vez y una oficina
    // entera sale por la misma IP); las rutas delicadas llevan su propio límite con @Throttle.
    ThrottlerModule.forRoot([
      { name: 'short',  ttl: 1000,  limit: 50   },
      { name: 'medium', ttl: 60000, limit: 1200 },
    ]),
    // QueueModule, // Requires Redis — enable after: apt install redis-server
    HealthModule,
    LicenseModule, // License guard runs before Auth
    AuthModule,
    CompanyModule,
    ClientsModule,
    ProjectsModule,
    TemplatesModule,
    InvoicesModule,
    PdfModule,
    PaymentsModule,
    VerifactuModule,
    WebhooksModule,
    WhatsappModule,
    SystemeModule,
    DashboardModule,
    TasksModule,
    TicketsModule,
    EmailInboxModule,
    NotificationsModule,
    AdminConfigModule,
    ReportsModule,
    PortalModule,
    McpModule,
    CrmTagsModule,
    AiKnowledgeModule,
    GoogleCalendarModule,
    AgentFollowupsModule,
    ApiKeysModule,
    PublicApiModule,
  ],
  providers: [SupabaseClientProvider, SupabaseAdminProvider, { provide: APP_GUARD, useClass: AppThrottlerGuard }],
  exports: [SupabaseClientProvider, SupabaseAdminProvider],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TokenQueryMiddleware).forRoutes('*');
  }
}
