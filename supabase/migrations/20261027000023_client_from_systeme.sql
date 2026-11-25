-- Marca manual en la ficha del cliente para indicar que proviene de Systeme.io
-- (lo marca el usuario a mano; distinto del campo `source` que setea la integración automática).
ALTER TABLE clients ADD COLUMN IF NOT EXISTS from_systeme BOOLEAN NOT NULL DEFAULT false;
