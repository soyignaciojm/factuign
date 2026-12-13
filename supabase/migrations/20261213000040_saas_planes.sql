-- Planes dentro de un producto del panel de licencias: Wayp (agente y campañas) y Wayp Pedidos
-- (además pedidos por WhatsApp, catálogo, portal del cliente y usuarios de comerciales y almacén).
-- El plan va firmado dentro de la licencia de cada instalación. Se puede ejecutar las veces que haga falta.

ALTER TABLE saas_instances ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'base';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'saas_instances_plan_check') THEN
    ALTER TABLE saas_instances ADD CONSTRAINT saas_instances_plan_check CHECK (plan IN ('base', 'pedidos'));
  END IF;
END $$;
