import { Global, Module, Logger } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PdfProcessor } from './processors/pdf.processor';
import { WhatsappProcessor } from './processors/whatsapp.processor';
import { WebhookProcessor } from './processors/webhook.processor';
import { PdfModule } from '../pdf/pdf.module';
import { YCloudProviderService } from '../whatsapp/ycloud-provider.service';

export const QUEUE_SEND_INVOICE    = 'send-invoice';
export const QUEUE_PROCESS_WEBHOOK = 'process-webhook';
export const QUEUE_GENERATE_PDF    = 'generate-pdf';

const logger = new Logger('QueueModule');

@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.get('REDIS_HOST', 'localhost'),
          port: config.get<number>('REDIS_PORT', 6379),
          // Opciones para no bloquear el arranque si Redis no está disponible
          lazyConnect:            true,
          enableOfflineQueue:     false,
          maxRetriesPerRequest:   0,
          retryStrategy: (times: number) => {
            if (times === 1) logger.warn('Redis no disponible — colas desactivadas (instalar Redis para activarlas)');
            return Math.min(times * 2000, 30000); // reintenta silenciosamente
          },
          reconnectOnError: () => false,
        },
      }),
    }),
    BullModule.registerQueue(
      { name: QUEUE_SEND_INVOICE },
      { name: QUEUE_PROCESS_WEBHOOK },
      { name: QUEUE_GENERATE_PDF },
    ),
    PdfModule,
  ],
  providers: [PdfProcessor, WhatsappProcessor, WebhookProcessor, YCloudProviderService],
  exports: [BullModule],
})
export class QueueModule {}
