"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiKnowledgeModule = void 0;
const common_1 = require("@nestjs/common");
const ai_knowledge_controller_1 = require("./ai-knowledge.controller");
const ai_knowledge_service_1 = require("./ai-knowledge.service");
const supabase_provider_1 = require("../../config/supabase.provider");
let AiKnowledgeModule = class AiKnowledgeModule {
};
exports.AiKnowledgeModule = AiKnowledgeModule;
exports.AiKnowledgeModule = AiKnowledgeModule = __decorate([
    (0, common_1.Module)({
        controllers: [ai_knowledge_controller_1.AiKnowledgeController],
        providers: [ai_knowledge_service_1.AiKnowledgeService, supabase_provider_1.SupabaseAdminProvider],
        exports: [ai_knowledge_service_1.AiKnowledgeService],
    })
], AiKnowledgeModule);
//# sourceMappingURL=ai-knowledge.module.js.map