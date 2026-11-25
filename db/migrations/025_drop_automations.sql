-- 025 — Elimina Automatizaciones (retiradas del producto el 25-nov-2026).
-- IRREVERSIBLE: borra las tablas y sus datos. El código ya no las usa.
DROP TABLE IF EXISTS automation_pending_executions CASCADE;
DROP TABLE IF EXISTS automation_logs CASCADE;
DROP TABLE IF EXISTS automation_steps CASCADE;
DROP TABLE IF EXISTS automations CASCADE;
DROP FUNCTION IF EXISTS increment_automation_execution_count(UUID);
