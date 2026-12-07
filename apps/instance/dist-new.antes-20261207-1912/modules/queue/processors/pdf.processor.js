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
var PdfProcessor_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.PdfProcessor = void 0;
const bullmq_1 = require("@nestjs/bullmq");
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const config_1 = require("@nestjs/config");
const pdf_service_1 = require("../../pdf/pdf.service");
const queue_module_1 = require("../queue.module");
let PdfProcessor = PdfProcessor_1 = class PdfProcessor extends bullmq_1.WorkerHost {
    pdf;
    config;
    logger = new common_1.Logger(PdfProcessor_1.name);
    constructor(pdf, config) {
        super();
        this.pdf = pdf;
        this.config = config;
    }
    async process(job) {
        const { invoiceId, tenantId } = job.data;
        this.logger.log(`Generating PDF for invoice ${invoiceId}`);
        const sb = (0, supabase_js_1.createClient)(this.config.get('SUPABASE_URL'), this.config.get('SUPABASE_SERVICE_KEY'), { auth: { autoRefreshToken: false, persistSession: false } });
        const { data: invoice } = await sb.from('invoices')
            .select('*, client:clients(*)').eq('id', invoiceId).single();
        const { data: tenant } = await sb.from('tenants').select('*').eq('id', tenantId).single();
        if (!invoice || !tenant)
            throw new Error('Invoice or tenant not found');
        await this.pdf.generateAndStore(invoice, tenant);
        this.logger.log(`PDF generated for ${invoiceId}`);
    }
};
exports.PdfProcessor = PdfProcessor;
exports.PdfProcessor = PdfProcessor = PdfProcessor_1 = __decorate([
    (0, bullmq_1.Processor)(queue_module_1.QUEUE_GENERATE_PDF),
    __metadata("design:paramtypes", [pdf_service_1.PdfService,
        config_1.ConfigService])
], PdfProcessor);
//# sourceMappingURL=pdf.processor.js.map