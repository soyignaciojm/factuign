# =====================================================
# factuIGN — Multi-stage Dockerfile
# =====================================================

FROM node:22-alpine AS builder
RUN npm install -g pnpm
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/instance/package.json ./apps/instance/
RUN pnpm install --frozen-lockfile --ignore-scripts

COPY apps/instance ./apps/instance
WORKDIR /app/apps/instance
RUN pnpm build

# =====================================================
FROM node:22-alpine AS production

RUN npm install -g pnpm \
  && apk add --no-cache chromium \
  && addgroup -g 1001 -S nodejs \
  && adduser -S nestjs -u 1001

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser \
    NODE_ENV=production

WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/instance/package.json ./apps/instance/
RUN pnpm install --frozen-lockfile --prod --ignore-scripts

COPY --from=builder /app/apps/instance/dist ./apps/instance/dist

WORKDIR /app/apps/instance
USER nestjs
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD node -e "require('http').get('http://localhost:4000/v1/health', r => process.exit(r.statusCode === 200 ? 0 : 1))"

CMD ["node", "dist/main.js"]
