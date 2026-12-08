import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LicenseService } from './license.service';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';

/** Bloquea TODO el API si la licencia está vencida (excepto rutas públicas y health) */
@Injectable()
export class LicenseGuard implements CanActivate {
  constructor(
    private license: LicenseService,
    private reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    // Las rutas públicas y health no se bloquean
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(), context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    // Solo la ruta, sin parámetros: antes bastaba añadir «?x=/health» a cualquier dirección para saltarse la licencia.
    const path = String(req.originalUrl || req.url || '').split('?')[0];
    if (/^\/(v1\/)?(health|license)(\/|$)/.test(path)) return true;

    if (this.license.isBlocked()) {
      throw new ForbiddenException({
        code: 'LICENSE_EXPIRED',
        message: 'Tu suscripción ha vencido. Renueva en factuign.com para continuar.',
        status: this.license.getStatus(),
      });
    }
    return true;
  }
}
