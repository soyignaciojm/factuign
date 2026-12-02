# =====================================================
# factuIGN-producto — imagen única para todas las instalaciones
#
#   docker build -f docker/Dockerfile -t factuign-producto:<versión> .
#
# La imagen no lleva ningún dato de cliente: cada instalación le pasa su
# configuración por variables de entorno y monta su carpeta de datos en /data.
# =====================================================

FROM node:22-bookworm-slim AS builder
ENV PUPPETEER_SKIP_DOWNLOAD=true CI=true
RUN corepack enable && corepack prepare pnpm@11.8.0 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml .npmrc ./
COPY apps/instance/package.json ./apps/instance/
COPY apps/client/package.json   ./apps/client/
COPY packages ./packages
RUN pnpm install --frozen-lockfile

COPY apps/instance ./apps/instance
COPY apps/client   ./apps/client

# Servidor
RUN cd apps/instance && npx tsc --project tsconfig.build.json --outDir dist --declaration false
# Frontend: sale en apps/instance/client/dist. No lleva la dirección de Supabase dentro:
# la sirve cada instalación en /app-config.js.
RUN cd apps/client && npx vite build

# Dependencias solo de producción del servidor
RUN pnpm --filter nestapp --prod deploy --legacy /out

# =====================================================
FROM node:22-bookworm-slim AS production

RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-core fonts-noto-color-emoji ca-certificates tini \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd -g 10001 app && useradd -u 10001 -g app -d /data -s /usr/sbin/nologin app \
 && mkdir -p /data && chown app:app /data

ENV NODE_ENV=production \
    PORT=4000 \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    HOME=/tmp \
    ENV_FILE=/data/.env

WORKDIR /app/apps/instance
COPY --from=builder /out/node_modules                  ./node_modules
COPY --from=builder /out/package.json                  ./package.json
COPY --from=builder /app/apps/instance/dist            ./dist
COPY --from=builder /app/apps/instance/client/dist     ./client/dist
COPY apps/instance/scripts                             ./scripts
COPY db/factuign-instalacion.sql                       /app/db/factuign-instalacion.sql
COPY db/migrations                                     /app/db/migrations

# La aplicación trabaja en /data: ahí están su .env editable y sus ficheros de configuración.
WORKDIR /data
USER app
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||4000)+'/v1/health', r => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "/app/apps/instance/dist/main.js"]
