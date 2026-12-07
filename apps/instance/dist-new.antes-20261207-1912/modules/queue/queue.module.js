"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.QueueModule = exports.QUEUE_GENERATE_PDF = exports.QUEUE_PROCESS_WEBHOOK = exports.QUEUE_SEND_INVOICE = void 0;
const common_1 = require("@nestjs/common");
const bullmq_1 = require("@nestjs/bullmq");
const config_1 = require("@nestjs/config");
const pdf_processor_1 = require("./processors/pdf.processor");
const whatsapp_processor_1 = require("./processors/whatsapp.processor");
const webhook_processor_1 = require("./processors/webhook.processor");
const pdf_module_1 = require("../pdf/pdf.module");
const ycloud_provider_service_1 = require("../whatsapp/ycloud-provider.service");
exports.QUEUE_SEND_INVOICE = 'send-invoice';
exports.QUEUE_PROCESS_WEBHOOK = 'process-webhook';
exports.QUEUE_GENERATE_PDF = 'generate-pdf';
const logger = new common_1.Logger('QueueModule');
let QueueModule = class QueueModule {
};
exports.QueueModule = QueueModule;
exports.QueueModule = QueueModule = __decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({
        imports: [
            bullmq_1.BullModule.forRootAsync({
                imports: [config_1.ConfigModule],
                inject: [config_1.ConfigService],
                useFactory: (config) => ({
                    connection: {
                        host: config.get('REDIS_HOST', 'localhost'),
                        port: config.get('REDIS_PORT', 6379),
                        lazyConnect: true,
                        enableOfflineQueue: false,
                        maxRetriesPerRequest: 0,
                        retryStrategy: (times) => {
                            if (times === 1)
                                logger.warn('Redis no disponible — colas desactivadas (instalar Redis para activarlas)');
                            return Math.min(times * 2000, 30000);
                        },
                        reconnectOnError: () => false,
                    },
                }),
            }),
            bullmq_1.BullModule.registerQueue({ name: exports.QUEUE_SEND_INVOICE }, { name: exports.QUEUE_PROCESS_WEBHOOK }, { name: exports.QUEUE_GENERATE_PDF }),
            pdf_module_1.PdfModule,
        ],
        providers: [pdf_processor_1.PdfProcessor, whatsapp_processor_1.WhatsappProcessor, webhook_processor_1.WebhookProcessor, ycloud_provider_service_1.YCloudProviderService],
        exports: [bullmq_1.BullModule],
    })
], QueueModule);
//# sourceMappingURL=queue.module.js.map