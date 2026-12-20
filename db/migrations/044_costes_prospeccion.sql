-- 044 · Costes de Prospección: cada búsqueda de negocios (Apify) queda apuntada en la tabla de costes, y cada
-- gasto de Prospección dice a qué búsqueda pertenece. Así el coste no se pierde al repetir o borrar una búsqueda
-- y se puede calcular el coste por respuesta y por cliente de cada una.
-- Se puede ejecutar más de una vez.

-- 1) La tabla admite un tercer origen de gasto: las búsquedas de negocios.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'usage_costs'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%source%'
  LOOP EXECUTE format('ALTER TABLE usage_costs DROP CONSTRAINT %I', c.conname); END LOOP;
END $$;
ALTER TABLE usage_costs ADD CONSTRAINT usage_costs_source_check CHECK (source IN ('ai', 'whatsapp', 'apify'));

-- 2) A qué búsqueda pertenece el gasto. Si la búsqueda se borra, el gasto se conserva.
ALTER TABLE usage_costs ADD COLUMN IF NOT EXISTS search_id UUID REFERENCES prospect_campaigns(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS usage_costs_search ON usage_costs (search_id);

-- 3) Lo ya gastado en las búsquedas hechas hasta hoy (una fila por búsqueda; no se duplica si se repite).
INSERT INTO usage_costs (tenant_id, created_at, source, kind, amount, currency, estimated, ref, search_id)
SELECT tenant_id, COALESCE(finished_at, created_at), 'apify', 'prospeccion_busqueda', cost_usd, 'USD', false, 'apify:busqueda:' || id, id
FROM prospect_campaigns c WHERE cost_usd > 0
  AND NOT EXISTS (SELECT 1 FROM usage_costs u WHERE u.search_id = c.id AND u.source = 'apify')
ON CONFLICT (ref) DO NOTHING;

-- 4) La IA ya apuntada: lo consultado mientras duraba una búsqueda es «puntuar negocios» de esa búsqueda…
UPDATE usage_costs u SET search_id = c.id
FROM prospect_campaigns c
WHERE u.source = 'ai' AND u.kind = 'prospeccion' AND u.search_id IS NULL AND u.tenant_id = c.tenant_id
  AND c.started_at IS NOT NULL AND u.created_at >= c.started_at
  AND u.created_at <= COALESCE(c.finished_at, c.started_at + interval '30 minutes') + interval '5 seconds';

-- …y lo consultado fuera de una búsqueda, hasta este cambio, era el asistente de campañas (se apuntaba con el
-- mismo nombre). La fecha fija evita tocar nada posterior si esto se ejecuta otra vez.
UPDATE usage_costs SET kind = 'prospeccion_correos'
WHERE source = 'ai' AND kind = 'prospeccion' AND search_id IS NULL AND created_at < '2026-12-20T17:30:00Z';
