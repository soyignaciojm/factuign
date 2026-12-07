"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReportsModule = void 0;
const common_1 = require("@nestjs/common");
const reports_controller_1 = require("./reports.controller");
const reports_service_1 = require("./reports.service");
const report_pdf_service_1 = require("./report-pdf.service");
const supabase_provider_1 = require("../../config/supabase.provider");
const supabase_service_1 = require("../../common/supabase.service");
const google_calendar_module_1 = require("../google-calendar/google-calendar.module");
let ReportsModule = class ReportsModule {
};
exports.ReportsModule = ReportsModule;
exports.ReportsModule = ReportsModule = __decorate([
    (0, common_1.Module)({
        imports: [google_calendar_module_1.GoogleCalendarModule],
        controllers: [reports_controller_1.ReportsController],
        providers: [reports_service_1.ReportsService, report_pdf_service_1.ReportPdfService, supabase_provider_1.SupabaseAdminProvider, supabase_service_1.SupabaseService],
        exports: [report_pdf_service_1.ReportPdfService, reports_service_1.ReportsService],
    })
], ReportsModule);
//# sourceMappingURL=reports.module.js.map