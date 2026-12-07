"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SaasModule = void 0;
const common_1 = require("@nestjs/common");
const supabase_provider_1 = require("../../config/supabase.provider");
const invoices_module_1 = require("../invoices/invoices.module");
const admin_config_module_1 = require("../admin-config/admin-config.module");
const saas_service_1 = require("./saas.service");
const saas_billing_service_1 = require("./saas-billing.service");
const saas_licenses_service_1 = require("./saas-licenses.service");
const provisioner_client_1 = require("./provisioner.client");
const saas_controllers_1 = require("./saas.controllers");
let SaasModule = class SaasModule {
};
exports.SaasModule = SaasModule;
exports.SaasModule = SaasModule = __decorate([
    (0, common_1.Module)({
        imports: [invoices_module_1.InvoicesModule, admin_config_module_1.AdminConfigModule],
        controllers: [saas_controllers_1.SaasController, saas_controllers_1.SaasPublicController, saas_controllers_1.SaasLicensesController, saas_controllers_1.SaasStripeController],
        providers: [saas_service_1.SaasService, saas_billing_service_1.SaasBillingService, saas_licenses_service_1.SaasLicensesService, provisioner_client_1.ProvisionerClient, saas_controllers_1.SaasAdminGuard, supabase_provider_1.SupabaseAdminProvider],
        exports: [saas_service_1.SaasService],
    })
], SaasModule);
//# sourceMappingURL=saas.module.js.map