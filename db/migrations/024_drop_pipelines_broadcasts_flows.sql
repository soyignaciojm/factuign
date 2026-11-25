-- 024 — Elimina Pipelines, Broadcasts y Flows (retirados del producto el 25-nov-2026).
-- IRREVERSIBLE: borra las tablas y sus datos. El código ya no las usa.

DROP TABLE IF EXISTS flow_run_events CASCADE;
DROP TABLE IF EXISTS flow_runs CASCADE;
DROP TABLE IF EXISTS flow_nodes CASCADE;
DROP TABLE IF EXISTS flows CASCADE;
DROP FUNCTION IF EXISTS increment_flow_execution_count(UUID);

DROP TABLE IF EXISTS broadcast_recipients CASCADE;
DROP TABLE IF EXISTS broadcasts CASCADE;
DROP FUNCTION IF EXISTS broadcast_recipient_aggregate_trigger() CASCADE;
DROP FUNCTION IF EXISTS recompute_broadcast_counts(UUID);
DROP FUNCTION IF EXISTS _bcast_cols_for_status(TEXT);
DROP FUNCTION IF EXISTS _bcast_bump(UUID, TEXT, INT);

DROP TABLE IF EXISTS crm_deals CASCADE;
DROP TABLE IF EXISTS crm_pipeline_stages CASCADE;
DROP TABLE IF EXISTS crm_pipelines CASCADE;

