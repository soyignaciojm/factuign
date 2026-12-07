"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentFollowupsModule = void 0;
const common_1 = require("@nestjs/common");
const agent_followups_controller_1 = require("./agent-followups.controller");
const agent_followups_service_1 = require("./agent-followups.service");
const supabase_provider_1 = require("../../config/supabase.provider");
const whatsapp_module_1 = require("../whatsapp/whatsapp.module");
let AgentFollowupsModule = class AgentFollowupsModule {
};
exports.AgentFollowupsModule = AgentFollowupsModule;
exports.AgentFollowupsModule = AgentFollowupsModule = __decorate([
    (0, common_1.Module)({
        imports: [(0, common_1.forwardRef)(() => whatsapp_module_1.WhatsappModule)],
        controllers: [agent_followups_controller_1.AgentFollowupsController],
        providers: [agent_followups_service_1.AgentFollowupsService, supabase_provider_1.SupabaseAdminProvider],
        exports: [agent_followups_service_1.AgentFollowupsService],
    })
], AgentFollowupsModule);
//# sourceMappingURL=agent-followups.module.js.map