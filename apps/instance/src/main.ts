import { NestFactory } from '@nestjs/core';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import { existsSync, readFileSync } from 'fs';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/filters/http-exception.filter';
import { RequestIdInterceptor } from './common/interceptors/request-id.interceptor';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });

  // Las transcripciones de reuniones superan el límite por defecto (100 kB).
  app.useBodyParser('json', { limit: '2mb' });

  const config  = app.get(ConfigService);
  const port    = config.get<number>('PORT', 4000);
  const origins = config.get<string>('ALLOWED_ORIGINS', '').split(',');
  const isProd  = config.get('NODE_ENV') === 'production';

  app.useLogger(app.get(Logger));

  // La IP del visitante es la que añade nuestro proxy (nginx, Traefik), que llega desde una red privada.
  // Lo que escriba en X-Forwarded-For alguien de fuera no se tiene en cuenta.
  app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']);

  // Seguridad HTTP
  app.use(helmet({
    contentSecurityPolicy: false,  // CSP gestionado por Nginx si se necesita
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));
  app.enableCors({ origin: origins, credentials: true });

  // Versionado API
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  // Validación global de DTOs
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
    stopAtFirstError: false,
  }));

  // Filtro global de excepciones — sanitiza errores en producción
  app.useGlobalFilters(new GlobalExceptionFilter());

  // Request ID en todas las respuestas
  app.useGlobalInterceptors(new RequestIdInterceptor());

  // Configuración que el navegador necesita y que depende de cada instalación. Así el mismo
  // build del frontend sirve para todas: no lleva la dirección de Supabase grabada dentro.
  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.get('/app-config.js', (_req: any, res: any) => {
    const appConfig = {
      supabaseUrl: process.env.SUPABASE_PUBLIC_URL || config.get<string>('SUPABASE_URL') || '',
      supabaseAnonKey: config.get<string>('SUPABASE_ANON_KEY') || '',
    };
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(`window.__APP_CONFIG__=${JSON.stringify(appConfig).replace(/</g, '\\u003c')};`);
  });

  // Servir React SPA (dist-new es la carpeta de la instalación original; dist, la del build normal)
  const spaPath = [join(__dirname, '..', 'client', 'dist-new'), join(__dirname, '..', 'client', 'dist')]
    .find((p) => existsSync(join(p, 'index.html'))) ?? '';
  if (spaPath) {
    app.useStaticAssets(spaPath);
    const indexFile = join(spaPath, 'index.html');
    // Cachear el index.html al arrancar para evitar lecturas repetidas
    const indexHtml = existsSync(indexFile) ? readFileSync(indexFile, 'utf-8') : null;

    expressApp.use((_req: any, res: any, next: any) => {
      // Solo aplicar SPA fallback a rutas que NO son API ni webhooks
      if (_req.path.startsWith('/v1/') || _req.path.startsWith('/webhooks/') || _req.path.startsWith('/license') || _req.path.startsWith('/api/') || _req.path.startsWith('/wa/') || _req.path.startsWith('/webchat/') || _req.path === '/app-config.js') {
        return next();
      }
      if (indexHtml) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(indexHtml);
      } else {
        next();
      }
    });
  }

  // Con LISTEN_HOST=127.0.0.1 solo atiende a su propio servidor (nginx); vacío, a todas las interfaces
  // (lo que hace falta dentro de un contenedor).
  const host = String(process.env.LISTEN_HOST || config.get<string>('LISTEN_HOST') || '').trim();
  if (host) await app.listen(port, host); else await app.listen(port);
  app.get(Logger).log(`OneWay [${config.get('NODE_ENV')}] on port ${port}`);
}
bootstrap();
