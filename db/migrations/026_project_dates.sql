-- 026 — Fecha de inicio y de fin en los proyectos.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS end_date   DATE;
