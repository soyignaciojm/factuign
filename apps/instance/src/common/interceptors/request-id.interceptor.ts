import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { randomUUID } from 'crypto';

@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const given = String(req.headers['x-request-id'] ?? '');
    const id  = /^[A-Za-z0-9._-]{8,64}$/.test(given) ? given : randomUUID();

    req.requestId = id;
    res.setHeader('X-Request-Id', id);

    return next.handle();
  }
}
