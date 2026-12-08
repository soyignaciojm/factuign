import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Límite de peticiones por dirección IP en toda la aplicación.
 * La IP es la del visitante (`req.ip`, con «trust proxy» puesto en main.ts), no una cabecera que
 * pueda escribir quien llama. Los avisos de otros servicios (YCloud, Stripe, Systeme.io) no cuentan:
 * llegan en ráfagas desde pocas direcciones y ya se comprueban por su firma.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    return String(req.ip ?? req.socket?.remoteAddress ?? 'desconocida');
  }

  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest();
    const path = String(req.originalUrl || req.url || '').split('?')[0];
    return /\/webhooks?(\/|$)/.test(path) || /^\/v1\/whatsapp\/status$/.test(path) || /^\/(v1\/)?health(\/|$)/.test(path);
  }
}
