-- 030 — Dos tipos de proyecto: para un cliente, o formación propia (con costes, precio por asistente y contexto para el agente).
ALTER TABLE projects ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'client';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS training JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE projects ALTER COLUMN client_id DROP NOT NULL;
