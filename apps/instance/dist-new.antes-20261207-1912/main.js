"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const core_1 = require("@nestjs/core");
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const path_1 = require("path");
const fs_1 = require("fs");
const helmet_1 = __importDefault(require("helmet"));
const nestjs_pino_1 = require("nestjs-pino");
const app_module_1 = require("./app.module");
const http_exception_filter_1 = require("./common/filters/http-exception.filter");
const request_id_interceptor_1 = require("./common/interceptors/request-id.interceptor");
async function bootstrap() {
    const app = await core_1.NestFactory.create(app_module_1.AppModule, {
        bufferLogs: true,
        rawBody: true,
    });
    app.useBodyParser('json', { limit: '2mb' });
    const config = app.get(config_1.ConfigService);
    const port = config.get('PORT', 4000);
    const origins = config.get('ALLOWED_ORIGINS', '').split(',');
    const isProd = config.get('NODE_ENV') === 'production';
    app.useLogger(app.get(nestjs_pino_1.Logger));
    app.use((0, helmet_1.default)({
        contentSecurityPolicy: false,
        crossOriginResourcePolicy: { policy: 'cross-origin' },
    }));
    app.enableCors({ origin: origins, credentials: true });
    app.enableVersioning({ type: common_1.VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new common_1.ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        stopAtFirstError: false,
    }));
    app.useGlobalFilters(new http_exception_filter_1.GlobalExceptionFilter());
    app.useGlobalInterceptors(new request_id_interceptor_1.RequestIdInterceptor());
    const spaPath = (0, path_1.join)(__dirname, '..', 'client', 'dist-new');
    if ((0, fs_1.existsSync)(spaPath)) {
        app.useStaticAssets(spaPath);
        const indexFile = (0, path_1.join)(spaPath, 'index.html');
        const indexHtml = (0, fs_1.existsSync)(indexFile) ? (0, fs_1.readFileSync)(indexFile, 'utf-8') : null;
        const expressApp = app.getHttpAdapter().getInstance();
        expressApp.use((_req, res, next) => {
            if (_req.path.startsWith('/v1/') || _req.path.startsWith('/webhooks/') || _req.path.startsWith('/license') || _req.path.startsWith('/api/') || _req.path.startsWith('/wa/') || _req.path.startsWith('/webchat/')) {
                return next();
            }
            if (indexHtml) {
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.end(indexHtml);
            }
            else {
                next();
            }
        });
    }
    await app.listen(port);
    app.get(nestjs_pino_1.Logger).log(`✅ factuIGN [${config.get('NODE_ENV')}] on port ${port}`);
}
bootstrap();
//# sourceMappingURL=main.js.map