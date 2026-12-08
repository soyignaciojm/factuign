import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { UserRole } from '../types';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const req = context.switchToHttp().getRequest();
    const { user } = req;
    if (!required?.length) {
      // Sin roles declarados entra cualquier usuario con sesión, pero el de consulta («viewer») solo lee.
      if (user?.role === UserRole.VIEWER && !['GET', 'HEAD', 'OPTIONS'].includes(String(req.method).toUpperCase())) {
        throw new ForbiddenException('Tu usuario es de solo consulta.');
      }
      return true;
    }
    return required.includes(user?.role);
  }
}
