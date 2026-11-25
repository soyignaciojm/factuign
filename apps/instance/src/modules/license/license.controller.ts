import { Controller, Get } from '@nestjs/common';
import { LicenseService } from './license.service';
import { Public } from '../auth/decorators/public.decorator';

@Controller('license')
export class LicenseController {
  constructor(private svc: LicenseService) {}

  @Public()
  @Get('status')
  status() {
    const payload = this.svc.getPayload();
    return {
      status:      this.svc.getStatus(),
      plan:        payload?.plan ?? null,
      valid_until: payload?.valid_until ?? null,
      tenant:      payload?.tenant_name ?? null,
    };
  }
}
