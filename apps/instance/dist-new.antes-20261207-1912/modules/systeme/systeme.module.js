"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SystemeModule = void 0;
const common_1 = require("@nestjs/common");
const systeme_controller_1 = require("./systeme.controller");
const systeme_service_1 = require("./systeme.service");
const systeme_mcp_service_1 = require("./systeme-mcp.service");
const supabase_provider_1 = require("../../config/supabase.provider");
let SystemeModule = class SystemeModule {
};
exports.SystemeModule = SystemeModule;
exports.SystemeModule = SystemeModule = __decorate([
    (0, common_1.Module)({
        controllers: [systeme_controller_1.SystemeController],
        providers: [systeme_service_1.SystemeService, systeme_mcp_service_1.SystemeMcpService, supabase_provider_1.SupabaseAdminProvider],
        exports: [systeme_mcp_service_1.SystemeMcpService],
    })
], SystemeModule);
//# sourceMappingURL=systeme.module.js.map