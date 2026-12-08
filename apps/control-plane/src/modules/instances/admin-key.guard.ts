import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';

/**
 * Las rutas de administración (crear instalaciones, renovar o suspender licencias) solo responden a quien
 * envía la clave `CP_ADMIN_KEY` en la cabecera `x-admin-key`. Sin clave configurada quedan cerradas:
 * antes cualquiera que llegara al puerto podía usarlas.
 */
@Injectable()
export class AdminKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = String(process.env.CP_ADMIN_KEY ?? '');
    const given = String(context.switchToHttp().getRequest().headers?.['x-admin-key'] ?? '');
    const a = Buffer.from(given), b = Buffer.from(expected);
    if (expected.length < 24 || a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException('No autorizado');
    return true;
  }
}
