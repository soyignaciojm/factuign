import { Controller, Get } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

@Controller('dashboard')
export class DashboardController {
  constructor(private svc: DashboardService) {}
  @Get('overview') overview(@CurrentUser() u: AuthUser) { return this.svc.overview(u.tenantId); }
  @Get('agenda')   agenda(@CurrentUser() u: AuthUser)   { return this.svc.agenda(u.tenantId);   }
  @Get('whatsapp') whatsapp(@CurrentUser() u: AuthUser) { return this.svc.whatsappAlerts(u.tenantId); }
  @Get('revenue')  revenue(@CurrentUser() u: AuthUser)  { return this.svc.revenue(u.tenantId);  }
}
