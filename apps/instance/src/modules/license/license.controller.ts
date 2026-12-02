import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LicenseService } from './license.service';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';

@Controller('license')
export class LicenseController {
  constructor(private svc: LicenseService, private config: ConfigService) {}

  /** Estado de la licencia: lo usa la aplicación para el aviso de días restantes y la pantalla de bloqueo. */
  @Public()
  @Get('status')
  status() {
    return {
      ...this.svc.view(),
      provider: {
        name:  process.env.PROVIDER_NAME  || this.config.get<string>('PROVIDER_NAME')  || '',
        email: process.env.PROVIDER_EMAIL || this.config.get<string>('PROVIDER_EMAIL') || '',
      },
    };
  }

  /** Dirección de pago para contratar o ponerse al día. Solo el administrador de la instalación. */
  @Roles(UserRole.ADMIN)
  @Get('checkout')
  async checkout() {
    const url = await this.svc.checkoutUrl();
    if (!url) throw new ServiceUnavailableException('No se ha podido preparar el pago. Inténtalo de nuevo en unos minutos.');
    return { url };
  }
}
