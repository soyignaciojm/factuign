import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { LicenseService } from './license.service';

/** Rutas que siguen respondiendo con la licencia bloqueada: salud, estado de la licencia y sesión. */
const ALWAYS_OPEN = /^\/v1\/(health|license|auth)(\/|$|\?)/;

/**
 * Bloquea toda la aplicación si la licencia no está en vigor, incluidas las rutas
 * públicas (portal, webhooks, chat): una instalación caducada no sigue atendiendo.
 */
@Injectable()
export class LicenseGuard implements CanActivate {
  constructor(private license: LicenseService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const url: string = req.originalUrl || req.url || '';
    if (ALWAYS_OPEN.test(url)) return true;

    const v = this.license.view();
    if (v.status !== 'expired') return true;

    throw new ForbiddenException({
      code: 'LICENSE_EXPIRED',
      reason: v.reason,
      message: v.reason === 'trial_ended'
        ? 'El periodo de prueba ha terminado.'
        : 'El acceso está suspendido hasta regularizar la licencia.',
      status: v.status,
    });
  }
}
