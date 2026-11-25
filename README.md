# factuIGN

Sistema de facturación SaaS distribuido: **flota de instancias single-business** gobernadas por un **plano de control central**.

- Cada negocio cliente = una instancia (su Supabase, su subdominio) en VPS propiedad de Ignacio.
- El plano de control (Fase 7) gestiona suscripciones, licencias (corte por impago), aprovisionamiento y auto-update de la flota.

## Estructura

```
apps/
  instance/        # App de facturación (NestJS) + client/ (React+Vite, servido como SPA)
  control-plane/   # Plano de control central (Fase 7)
packages/
  shared/          # Tipos y enums compartidos (@factuign/shared)
db/migrations/     # SQL de Supabase (esquema + RLS + storage)
docker/            # Dockerfile + docker-compose (app + redis)
```

## Desarrollo local

```bash
pnpm install
# Compilar shared (lo necesita la instancia)
( cd packages/shared && ./node_modules/.bin/tsc -p tsconfig.json )
# Backend instancia (requiere apps/instance/.env con Supabase + Redis)
( cd apps/instance && ./node_modules/.bin/nest start --watch )
```

Requisitos en local: Redis en `localhost:6379` (o usar `docker/docker-compose.yml`).

## Stack

NestJS · TypeScript · Supabase (PostgreSQL) · Redis/BullMQ · Stripe · YCloud (WhatsApp) · Systeme.io · React/Vite · Docker.

## Estado

**Fase 0 (andamiaje) — completada**: monorepo, NestJS (config validada con zod, Supabase provider, BullMQ, logging, throttler, helmet, health, auth con guards/roles), migraciones SQL + RLS, Docker, scaffold frontend.

Ver el plan completo en `~/.claude/plans/`.
