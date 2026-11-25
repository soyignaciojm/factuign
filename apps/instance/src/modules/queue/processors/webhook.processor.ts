import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { QUEUE_PROCESS_WEBHOOK } from '../queue.module';

@Processor(QUEUE_PROCESS_WEBHOOK)
export class WebhookProcessor extends WorkerHost {
  private readonly logger = new Logger(WebhookProcessor.name);

  async process(job: Job<{ source: string; payload: any; tenantId: string }>) {
    const { source, payload, tenantId } = job.data;
    this.logger.log(`Processing ${source} webhook for tenant ${tenantId}`);
    // Los webhooks de Stripe y Systeme.io ya se procesan síncronamente en sus controllers,
    // pero los que fallen pueden ser re-encolados aquí con backoff automático de BullMQ
  }
}
