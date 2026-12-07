"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WhatsappModule = void 0;
const systeme_module_1 = require("../systeme/systeme.module");
const common_1 = require("@nestjs/common");
const whatsapp_controller_1 = require("./whatsapp.controller");
const whatsapp_service_1 = require("./whatsapp.service");
const whatsapp_inbox_controller_1 = require("./whatsapp-inbox.controller");
const whatsapp_inbox_service_1 = require("./whatsapp-inbox.service");
const ycloud_provider_service_1 = require("./ycloud-provider.service");
const whatsapp_links_service_1 = require("./whatsapp-links.service");
const whatsapp_links_controller_1 = require("./whatsapp-links.controller");
const webchat_service_1 = require("./webchat.service");
const webchat_controller_1 = require("./webchat.controller");
const supabase_service_1 = require("../../common/supabase.service");
const supabase_provider_1 = require("../../config/supabase.provider");
const pdf_module_1 = require("../pdf/pdf.module");
const ai_knowledge_module_1 = require("../ai-knowledge/ai-knowledge.module");
const clients_module_1 = require("../clients/clients.module");
const google_calendar_module_1 = require("../google-calendar/google-calendar.module");
const agent_followups_module_1 = require("../agent-followups/agent-followups.module");
const invoices_module_1 = require("../invoices/invoices.module");
const campaigns_service_1 = require("./campaigns.service");
const campaigns_controller_1 = require("./campaigns.controller");
let WhatsappModule = class WhatsappModule {
};
exports.WhatsappModule = WhatsappModule;
exports.WhatsappModule = WhatsappModule = __decorate([
    (0, common_1.Module)({
        imports: [pdf_module_1.PdfModule, ai_knowledge_module_1.AiKnowledgeModule, clients_module_1.ClientsModule, systeme_module_1.SystemeModule, invoices_module_1.InvoicesModule, (0, common_1.forwardRef)(() => google_calendar_module_1.GoogleCalendarModule), (0, common_1.forwardRef)(() => agent_followups_module_1.AgentFollowupsModule)],
        controllers: [whatsapp_controller_1.WhatsappController, whatsapp_inbox_controller_1.WhatsappInboxController, whatsapp_links_controller_1.WhatsappLinksController, whatsapp_links_controller_1.WhatsappLinksPublicController, webchat_controller_1.WebchatAdminController, webchat_controller_1.WebchatPublicController, campaigns_controller_1.CampaignsController, campaigns_controller_1.CampaignsHookController],
        providers: [whatsapp_service_1.WhatsappService, whatsapp_inbox_service_1.WhatsappInboxService, ycloud_provider_service_1.YCloudProviderService, whatsapp_links_service_1.WhatsappLinksService, webchat_service_1.WebchatService, campaigns_service_1.CampaignsService, supabase_service_1.SupabaseService, supabase_provider_1.SupabaseAdminProvider],
        exports: [whatsapp_service_1.WhatsappService, whatsapp_inbox_service_1.WhatsappInboxService, ycloud_provider_service_1.YCloudProviderService, campaigns_service_1.CampaignsService],
    })
], WhatsappModule);
//# sourceMappingURL=whatsapp.module.js.map