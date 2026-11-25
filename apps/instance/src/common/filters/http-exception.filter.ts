import {
  ExceptionFilter, Catch, ArgumentsHost,
  HttpException, HttpStatus, Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx  = host.switchToHttp();
    const res  = ctx.getResponse<Response>();
    const req  = ctx.getRequest<Request>();

    const isHttp   = exception instanceof HttpException;
    const status   = isHttp ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const isProd   = process.env.NODE_ENV === 'production';

    // Loggear todos los errores 5xx
    if (status >= 500) {
      this.logger.error(
        `${req.method} ${req.url} → ${status}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const message = isHttp
      ? (exception.getResponse() as any)?.message ?? exception.message
      : isProd ? 'Internal server error' : String(exception); // No exponer stack en prod

    res.status(status).json({
      statusCode: status,
      timestamp:  new Date().toISOString(),
      path:       req.url,
      message,
      ...(process.env.NODE_ENV !== 'production' && !isHttp && exception instanceof Error
        ? { stack: exception.stack?.split('\n').slice(0, 5) } // Solo primeras 5 líneas en dev
        : {}),
    });
  }
}
