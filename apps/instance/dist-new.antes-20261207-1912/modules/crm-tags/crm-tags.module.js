"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CrmTagsModule = void 0;
const common_1 = require("@nestjs/common");
const crm_tags_controller_1 = require("./crm-tags.controller");
const crm_tags_service_1 = require("./crm-tags.service");
const supabase_provider_1 = require("../../config/supabase.provider");
let CrmTagsModule = class CrmTagsModule {
};
exports.CrmTagsModule = CrmTagsModule;
exports.CrmTagsModule = CrmTagsModule = __decorate([
    (0, common_1.Module)({
        controllers: [crm_tags_controller_1.CrmTagsController],
        providers: [crm_tags_service_1.CrmTagsService, supabase_provider_1.SupabaseAdminProvider],
        exports: [crm_tags_service_1.CrmTagsService],
    })
], CrmTagsModule);
//# sourceMappingURL=crm-tags.module.js.map