"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var WhatsappProcessor_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.WhatsappProcessor = void 0;
const bullmq_1 = require("@nestjs/bullmq");
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const queue_module_1 = require("../queue.module");
const ycloud_provider_service_1 = require("../../whatsapp/ycloud-provider.service");
let WhatsappProcessor = WhatsappProcessor_1 = class WhatsappProcessor extends bullmq_1.WorkerHost {
    config;
    ycloud;
    logger = new common_1.Logger(WhatsappProcessor_1.name);
    constructor(config, ycloud) {
        super();
        this.config = config;
        this.ycloud = ycloud;
    }
    async process(job) {
        const { phone, message, templateName, templateParams } = job.data;
        const apiKey = process.env.YCLOUD_API_KEY || this.config.get('YCLOUD_API_KEY');
        const from = process.env.YCLOUD_PHONE_NUMBER_ID || this.config.get('YCLOUD_PHONE_NUMBER_ID') || '';
        if (!apiKey || !from) {
            this.logger.warn('YCloud not configured — skipping WhatsApp send');
            return;
        }
        if (templateName) {
            await this.ycloud.sendTemplate(phone, templateName, templateParams ?? [], 'es_ES', from);
        }
        else {
            await this.ycloud.sendText(phone, message, from);
        }
        this.logger.log(`WhatsApp sent to ${phone}`);
    }
};
exports.WhatsappProcessor = WhatsappProcessor;
exports.WhatsappProcessor = WhatsappProcessor = WhatsappProcessor_1 = __decorate([
    (0, bullmq_1.Processor)(queue_module_1.QUEUE_SEND_INVOICE),
    __metadata("design:paramtypes", [config_1.ConfigService, ycloud_provider_service_1.YCloudProviderService])
], WhatsappProcessor);
//# sourceMappingURL=whatsapp.processor.js.map