import { Module } from '@nestjs/common';
import { InstancesController } from './instances.controller';
import { InstancesService } from './instances.service';
import { LicensesModule } from '../licenses/licenses.module';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { CpSupabaseProvider } from '../../config/supabase';

@Module({
  imports: [LicensesModule],
  controllers: [InstancesController],
  providers: [InstancesService, SubscriptionsService, CpSupabaseProvider],
})
export class InstancesModule {}
