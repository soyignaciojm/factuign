import { Module } from '@nestjs/common';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { InvoicesModule } from '../invoices/invoices.module';
import { AdminConfigModule } from '../admin-config/admin-config.module';
import { SaasService } from './saas.service';
import { SaasBillingService } from './saas-billing.service';
import { SaasLicensesService } from './saas-licenses.service';
import { ProvisionerClient } from './provisioner.client';
import { SaasController, SaasPublicController, SaasLicensesController, SaasStripeController, SaasAdminGuard } from './saas.controllers';

/**
 * Licencias de clientes: pruebas de 14 días en instalaciones independientes, cobro recurrente y panel.
 * Sin SAAS_PROV_URL / LICENSE_PRIVATE_KEY el módulo queda inerte: no crea, avisa ni borra nada.
 */
@Module({
  imports: [InvoicesModule, AdminConfigModule],
  controllers: [SaasController, SaasPublicController, SaasLicensesController, SaasStripeController],
  providers: [SaasService, SaasBillingService, SaasLicensesService, ProvisionerClient, SaasAdminGuard, SupabaseAdminProvider],
  exports: [SaasService],
})
export class SaasModule {}
