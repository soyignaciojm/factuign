-- Licencias de más de un producto (OneWay y Wayp) en el mismo panel.
-- Cada instalación dice de qué producto es; Wayp lleva además el tope de usuarios de su licencia.
-- Se puede ejecutar las veces que haga falta.

ALTER TABLE saas_instances ADD COLUMN IF NOT EXISTS product TEXT NOT NULL DEFAULT 'oneway';
ALTER TABLE saas_instances ADD COLUMN IF NOT EXISTS max_users INT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'saas_instances_product_check') THEN
    ALTER TABLE saas_instances ADD CONSTRAINT saas_instances_product_check CHECK (product IN ('oneway', 'wayp'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'saas_instances_max_users_check') THEN
    ALTER TABLE saas_instances ADD CONSTRAINT saas_instances_max_users_check CHECK (max_users IS NULL OR max_users BETWEEN 1 AND 500);
  END IF;
END $$;

-- El mismo titular puede tener una instalación de cada producto, y cada servidor de instalaciones
-- lleva sus propios nombres: el correo y el nombre son únicos por producto, no en total.
ALTER TABLE saas_instances DROP CONSTRAINT IF EXISTS saas_instances_email_hash_key;
ALTER TABLE saas_instances DROP CONSTRAINT IF EXISTS saas_instances_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS saas_instances_product_email ON saas_instances (product, email_hash);
CREATE UNIQUE INDEX IF NOT EXISTS saas_instances_product_slug ON saas_instances (product, slug);
CREATE INDEX IF NOT EXISTS saas_instances_product ON saas_instances (product, status);
