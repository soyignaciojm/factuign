"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProjectsModule = void 0;
const common_1 = require("@nestjs/common");
const projects_controller_1 = require("./projects.controller");
const projects_service_1 = require("./projects.service");
const training_access_service_1 = require("./training-access.service");
const supabase_service_1 = require("../../common/supabase.service");
const supabase_provider_1 = require("../../config/supabase.provider");
const systeme_module_1 = require("../systeme/systeme.module");
const whatsapp_module_1 = require("../whatsapp/whatsapp.module");
let ProjectsModule = class ProjectsModule {
};
exports.ProjectsModule = ProjectsModule;
exports.ProjectsModule = ProjectsModule = __decorate([
    (0, common_1.Module)({
        imports: [systeme_module_1.SystemeModule, whatsapp_module_1.WhatsappModule],
        controllers: [projects_controller_1.ProjectsController],
        providers: [projects_service_1.ProjectsService, training_access_service_1.TrainingAccessService, supabase_service_1.SupabaseService, supabase_provider_1.SupabaseAdminProvider],
    })
], ProjectsModule);
//# sourceMappingURL=projects.module.js.map