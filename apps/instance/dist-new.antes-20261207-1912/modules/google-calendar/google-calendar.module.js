"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.GoogleCalendarModule = void 0;
const common_1 = require("@nestjs/common");
const google_calendar_controller_1 = require("./google-calendar.controller");
const google_oauth_service_1 = require("./google-oauth.service");
const google_calendar_service_1 = require("./google-calendar.service");
const appointments_service_1 = require("./appointments.service");
const supabase_provider_1 = require("../../config/supabase.provider");
const whatsapp_module_1 = require("../whatsapp/whatsapp.module");
let GoogleCalendarModule = class GoogleCalendarModule {
};
exports.GoogleCalendarModule = GoogleCalendarModule;
exports.GoogleCalendarModule = GoogleCalendarModule = __decorate([
    (0, common_1.Module)({
        imports: [(0, common_1.forwardRef)(() => whatsapp_module_1.WhatsappModule)],
        controllers: [google_calendar_controller_1.GoogleCalendarController],
        providers: [google_oauth_service_1.GoogleOAuthService, google_calendar_service_1.GoogleCalendarService, appointments_service_1.AppointmentsService, supabase_provider_1.SupabaseAdminProvider],
        exports: [appointments_service_1.AppointmentsService, google_calendar_service_1.GoogleCalendarService, google_oauth_service_1.GoogleOAuthService],
    })
], GoogleCalendarModule);
//# sourceMappingURL=google-calendar.module.js.map