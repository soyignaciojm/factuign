import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger, Inject } from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';
import { ConfigService } from '@nestjs/config';
import { PdfService } from '../../pdf/pdf.service';
import { QUEUE_GENERATE_PDF } from '../queue.module';

@Processor(QUEUE_GENERATE_PDF)
export class PdfProcessor extends WorkerHost {
  private readonly logger = new Logger(PdfProcessor.name);

  constructor(
    private pdf: PdfService,
    private config: ConfigService,
  ) { super(); }

  async process(job: Job<{ invoiceId: string; tenantId: string }>) {
    const { invoiceId, tenantId } = job.data;
    this.logger.log(`Generating PDF for invoice ${invoiceId}`);

    const sb = createClient(
      this.config.get('SUPABASE_URL')!,
      this.config.get('SUPABASE_SERVICE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );

    const { data: invoice } = await sb.from('invoices')
      .select('*, client:clients(*)').eq('id', invoiceId).single();
    const { data: tenant } = await sb.from('tenants').select('*').eq('id', tenantId).single();

    if (!invoice || !tenant) throw new Error('Invoice or tenant not found');
    await this.pdf.generateAndStore(invoice, tenant);
    this.logger.log(`PDF generated for ${invoiceId}`);
  }
}
