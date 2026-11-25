import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QUEUE_SEND_INVOICE } from '../queue.module';
import { YCloudProviderService } from '../../whatsapp/ycloud-provider.service';

@Processor(QUEUE_SEND_INVOICE)
export class WhatsappProcessor extends WorkerHost {
  private readonly logger = new Logger(WhatsappProcessor.name);

  constructor(private config: ConfigService, private ycloud: YCloudProviderService) { super(); }

  async process(job: Job<{ phone: string; message: string; pdfUrl?: string; templateName?: string; templateParams?: string[] }>) {
    const { phone, message, templateName, templateParams } = job.data;
    const apiKey = process.env.YCLOUD_API_KEY || this.config.get<string>('YCLOUD_API_KEY');
    const from   = process.env.YCLOUD_PHONE_NUMBER_ID || this.config.get<string>('YCLOUD_PHONE_NUMBER_ID') || '';

    if (!apiKey || !from) {
      this.logger.warn('YCloud not configured — skipping WhatsApp send');
      return;
    }

    if (templateName) {
      await this.ycloud.sendTemplate(phone, templateName, templateParams ?? [], 'es_ES', from);
    } else {
      await this.ycloud.sendText(phone, message, from);
    }

    this.logger.log(`WhatsApp sent to ${phone}`);
  }
}
