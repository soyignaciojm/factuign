-- 036_verifactu.sql — Veri*factu: datos fiscales, emisión de facturas y registros de facturación encadenados.
-- Se puede ejecutar más de una vez. Mientras «tenants.verifactu.enabled» no sea true, el programa
-- factura como siempre: nada de lo que hay aquí cambia su comportamiento.
BEGIN;

-- ── Emisor y cliente ─────────────────────────────────────────
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS country   VARCHAR(2) NOT NULL DEFAULT 'ES';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS verifactu JSONB NOT NULL DEFAULT '{}'::jsonb;  -- { enabled, env: test|prod, … }
-- Identificación de quien no tiene NIF español: 02 NIF-IVA, 03 pasaporte, 04 documento del país,
-- 05 certificado de residencia, 06 otro, 07 no censado. Vacío = NIF español.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS id_type VARCHAR(2);

-- ── Factura ──────────────────────────────────────────────────
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS issued_at            TIMESTAMPTZ;  -- emisión: desde aquí no se toca
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS operation_date       DATE;         -- fecha de la operación, si no es la de emisión
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS invoice_kind         VARCHAR(2);   -- F1 completa, F2 simplificada, R1–R5 rectificativa
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS rectification_type   VARCHAR(1);   -- S sustitución, I por diferencias
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS rectification_reason TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS zero_tax_reason      VARCHAR(2);   -- por qué las líneas sin IVA no lo llevan: E1–E6, N1, N2, S2
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tax_breakdown        JSONB;        -- [{ rate, base, amount, reason }]
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS issue_snapshot       JSONB;        -- datos fiscales de emisor y cliente tal como eran al emitir
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS number_reserved_at   TIMESTAMPTZ;  -- número definitivo ya asignado a un borrador que se está emitiendo
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS annulled_at          TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS issued_pdf_path      TEXT;         -- el PDF de la factura tal como se emitió

-- Las rectificativas pasan a numerarse con su propia secuencia (antes se contaban las existentes).
-- Se arranca cada secuencia en el número más alto que ya haya.
-- («credit_note» no cabía en la columna: se amplía.)
ALTER TABLE invoice_sequences ALTER COLUMN type TYPE VARCHAR(20);
ALTER TABLE invoice_sequences DROP CONSTRAINT IF EXISTS invoice_sequences_type_check;
ALTER TABLE invoice_sequences ADD CONSTRAINT invoice_sequences_type_check CHECK (type IN ('invoice', 'quote', 'credit_note'));
INSERT INTO invoice_sequences (tenant_id, type, year, last_number)
SELECT r.tenant_id, 'credit_note', (substring(r.invoice_number from '-(\d{4})-\d+$'))::smallint, max((substring(r.invoice_number from '-(\d+)$'))::int)
  FROM invoices r JOIN invoices o ON o.id = r.converted_from_id AND o.type = 'invoice'
 WHERE r.type = 'invoice' AND r.invoice_number ~ '-\d{4}-\d+$'
 GROUP BY 1, 3
ON CONFLICT (tenant_id, type, year) DO UPDATE SET last_number = GREATEST(invoice_sequences.last_number, EXCLUDED.last_number);

-- Una factura emitida no se borra ni se le cambia el contenido: solo su estado de cobro y sus enlaces.
CREATE OR REPLACE FUNCTION invoices_issued_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.issued_at IS NOT NULL OR OLD.number_reserved_at IS NOT NULL THEN
      RAISE EXCEPTION 'Una factura emitida no se puede borrar: se rectifica o se anula.' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  -- Una subsanación (registro nuevo que corrige uno rechazado) puede actualizar los datos fiscales
  -- congelados; solo la hace verifactu_append, que lo marca en la transacción.
  IF OLD.issued_at IS NOT NULL AND current_setting('verifactu.subsanacion', true) = '1' THEN
    IF NEW.issued_at IS DISTINCT FROM OLD.issued_at OR NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
       OR NEW.total IS DISTINCT FROM OLD.total OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount OR NEW.items IS DISTINCT FROM OLD.items THEN
      RAISE EXCEPTION 'Una subsanación no cambia el número, la fecha ni los importes de la factura.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.issued_at IS NOT NULL AND (
       NEW.issued_at       IS DISTINCT FROM OLD.issued_at
    OR NEW.invoice_number  IS DISTINCT FROM OLD.invoice_number
    OR NEW.tenant_id       IS DISTINCT FROM OLD.tenant_id
    OR NEW.client_id       IS DISTINCT FROM OLD.client_id
    OR NEW.type            IS DISTINCT FROM OLD.type
    OR NEW.items           IS DISTINCT FROM OLD.items
    OR NEW.subtotal        IS DISTINCT FROM OLD.subtotal
    OR NEW.tax_rate        IS DISTINCT FROM OLD.tax_rate
    OR NEW.tax_amount      IS DISTINCT FROM OLD.tax_amount
    OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
    OR NEW.total           IS DISTINCT FROM OLD.total
    OR NEW.currency        IS DISTINCT FROM OLD.currency
    OR NEW.operation_date  IS DISTINCT FROM OLD.operation_date
    OR NEW.invoice_kind    IS DISTINCT FROM OLD.invoice_kind
    OR NEW.rectification_type   IS DISTINCT FROM OLD.rectification_type
    OR NEW.rectification_reason IS DISTINCT FROM OLD.rectification_reason
    OR NEW.zero_tax_reason IS DISTINCT FROM OLD.zero_tax_reason
    OR NEW.tax_breakdown   IS DISTINCT FROM OLD.tax_breakdown
    OR NEW.issue_snapshot  IS DISTINCT FROM OLD.issue_snapshot
    OR NEW.converted_from_id IS DISTINCT FROM OLD.converted_from_id
    OR NEW.status = 'draft'
  ) THEN
    RAISE EXCEPTION 'Una factura emitida no se puede modificar: se rectifica o se anula.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS invoices_issued_guard ON invoices;
CREATE TRIGGER invoices_issued_guard BEFORE UPDATE OR DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION invoices_issued_guard();

-- ── Registros de facturación ─────────────────────────────────
-- Uno de alta por factura emitida y uno de anulación por factura anulada, encadenados por su huella.
CREATE TABLE IF NOT EXISTS verifactu_records (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  seq            BIGINT NOT NULL,                      -- posición en la cadena de esta instalación
  kind           VARCHAR(10) NOT NULL CHECK (kind IN ('alta', 'anulacion')),
  invoice_id     UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  emitter_nif    VARCHAR(20) NOT NULL,
  invoice_number VARCHAR(60) NOT NULL,
  invoice_date   VARCHAR(10) NOT NULL,                 -- DD-MM-AAAA, tal como va en el registro
  invoice_kind   VARCHAR(2),
  tax_total      VARCHAR(20),
  total          VARCHAR(20),
  prev_huella    VARCHAR(64),
  huella         VARCHAR(64) NOT NULL,
  generated_at   VARCHAR(25) NOT NULL,                 -- FechaHoraHusoGenRegistro
  payload        JSONB NOT NULL,                       -- todo lo necesario para montar el XML del registro
  env            VARCHAR(4) NOT NULL DEFAULT 'test',
  -- Envío a la Agencia Tributaria (lo único que cambia después de crear el registro)
  status         VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'accepted_with_errors', 'rejected')),
  superseded     BOOLEAN NOT NULL DEFAULT FALSE,       -- un registro posterior lo ha subsanado
  tries          INT NOT NULL DEFAULT 0,
  next_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at        TIMESTAMPTZ,
  last_error     TEXT,
  aeat_csv       TEXT,
  aeat_response  JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, seq),
  UNIQUE (tenant_id, huella)
);
CREATE INDEX IF NOT EXISTS verifactu_records_invoice ON verifactu_records (invoice_id);
CREATE INDEX IF NOT EXISTS verifactu_records_queue   ON verifactu_records (tenant_id, seq) WHERE status = 'pending';

-- Cabeza de la cadena de cada instalación.
CREATE TABLE IF NOT EXISTS verifactu_chain (
  tenant_id   UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
  last_seq    BIGINT NOT NULL DEFAULT 0,
  last_huella VARCHAR(64),
  -- Control de flujo: la Agencia Tributaria indica cuánto esperar entre envíos.
  wait_seconds INT NOT NULL DEFAULT 60,
  last_send_at TIMESTAMPTZ
);

-- Un registro no se borra ni se le cambia el contenido; solo avanza el estado de su envío.
CREATE OR REPLACE FUNCTION verifactu_records_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Los registros de facturación no se pueden borrar.' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.seq IS DISTINCT FROM OLD.seq OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id OR NEW.emitter_nif IS DISTINCT FROM OLD.emitter_nif
     OR NEW.invoice_number IS DISTINCT FROM OLD.invoice_number OR NEW.invoice_date IS DISTINCT FROM OLD.invoice_date
     OR NEW.invoice_kind IS DISTINCT FROM OLD.invoice_kind OR NEW.tax_total IS DISTINCT FROM OLD.tax_total
     OR NEW.total IS DISTINCT FROM OLD.total OR NEW.prev_huella IS DISTINCT FROM OLD.prev_huella
     OR NEW.huella IS DISTINCT FROM OLD.huella OR NEW.generated_at IS DISTINCT FROM OLD.generated_at
     OR NEW.payload IS DISTINCT FROM OLD.payload OR NEW.env IS DISTINCT FROM OLD.env OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Los registros de facturación no se pueden modificar.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS verifactu_records_guard ON verifactu_records;
CREATE TRIGGER verifactu_records_guard BEFORE UPDATE OR DELETE ON verifactu_records FOR EACH ROW EXECUTE FUNCTION verifactu_records_guard();

-- Añade un registro al final de la cadena y, en la misma operación, deja la factura emitida o anulada.
-- Con p_record.subsanacion = true es un registro que corrige a otro de la misma factura que la
-- Agencia Tributaria rechazó o aceptó con errores: no emite de nuevo, solo actualiza los datos
-- fiscales congelados de la factura y marca el anterior como subsanado.
-- El programa calcula la huella a partir de la del último registro que ha leído (p_expected_seq): si
-- entretanto la cadena ha avanzado, se rechaza (CHAIN_MOVED) y el programa lo reintenta.
CREATE OR REPLACE FUNCTION verifactu_append(p_tenant UUID, p_expected_seq BIGINT, p_record JSONB, p_invoice JSONB)
RETURNS verifactu_records AS $$
DECLARE
  v_seq BIGINT;
  v_rec verifactu_records;
  v_inv UUID := (p_record->>'invoice_id')::uuid;
  v_fix BOOLEAN := COALESCE((p_record->>'subsanacion')::boolean, FALSE);
BEGIN
  INSERT INTO verifactu_chain (tenant_id) VALUES (p_tenant) ON CONFLICT (tenant_id) DO NOTHING;
  SELECT last_seq INTO v_seq FROM verifactu_chain WHERE tenant_id = p_tenant FOR UPDATE;
  IF v_seq <> p_expected_seq THEN
    RAISE EXCEPTION 'CHAIN_MOVED' USING ERRCODE = '40001';
  END IF;
  PERFORM 1 FROM invoices WHERE id = v_inv AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La factura no existe.' USING ERRCODE = 'P0002'; END IF;
  IF v_fix THEN
    IF NOT EXISTS (SELECT 1 FROM verifactu_records WHERE invoice_id = v_inv AND kind = p_record->>'kind' AND NOT superseded AND status IN ('rejected', 'accepted_with_errors')) THEN
      RAISE EXCEPTION 'NOTHING_TO_FIX' USING ERRCODE = 'P0001';
    END IF;
    UPDATE verifactu_records SET superseded = TRUE WHERE invoice_id = v_inv AND kind = p_record->>'kind' AND NOT superseded;
  ELSIF EXISTS (SELECT 1 FROM verifactu_records WHERE invoice_id = v_inv AND kind = p_record->>'kind') THEN
    RAISE EXCEPTION 'ALREADY_REGISTERED' USING ERRCODE = '23505';
  END IF;

  INSERT INTO verifactu_records (tenant_id, seq, kind, invoice_id, emitter_nif, invoice_number, invoice_date, invoice_kind,
                                 tax_total, total, prev_huella, huella, generated_at, payload, env)
  VALUES (p_tenant, v_seq + 1, p_record->>'kind', v_inv, p_record->>'emitter_nif', p_record->>'invoice_number', p_record->>'invoice_date',
          p_record->>'invoice_kind', p_record->>'tax_total', p_record->>'total', NULLIF(p_record->>'prev_huella', ''), p_record->>'huella',
          p_record->>'generated_at', p_record->'payload', COALESCE(p_record->>'env', 'test'))
  RETURNING * INTO v_rec;
  UPDATE verifactu_chain SET last_seq = v_seq + 1, last_huella = v_rec.huella WHERE tenant_id = p_tenant;

  IF v_fix THEN
    IF p_record->>'kind' = 'alta' THEN
      PERFORM set_config('verifactu.subsanacion', '1', true);
      UPDATE invoices SET issue_snapshot = p_invoice->'issue_snapshot', issued_pdf_path = NULL, updated_at = NOW() WHERE id = v_inv AND tenant_id = p_tenant;
      PERFORM set_config('verifactu.subsanacion', '0', true);
    END IF;
  ELSIF p_record->>'kind' = 'alta' THEN
    UPDATE invoices SET
      status = COALESCE(p_invoice->>'status', status), issued_at = (p_invoice->>'issued_at')::timestamptz,
      sent_at = COALESCE(sent_at, (p_invoice->>'issued_at')::timestamptz),
      operation_date = (p_invoice->>'operation_date')::date, invoice_kind = p_invoice->>'invoice_kind',
      tax_breakdown = p_invoice->'tax_breakdown', issue_snapshot = p_invoice->'issue_snapshot', updated_at = NOW()
    WHERE id = v_inv AND tenant_id = p_tenant AND issued_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'La factura ya estaba emitida.' USING ERRCODE = '23505'; END IF;
  ELSE
    UPDATE invoices SET status = 'cancelled', annulled_at = NOW(), updated_at = NOW() WHERE id = v_inv AND tenant_id = p_tenant AND issued_at IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Solo se anula una factura emitida.' USING ERRCODE = 'P0001'; END IF;
  END IF;
  RETURN v_rec;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE verifactu_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE verifactu_chain   ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON verifactu_records, verifactu_chain FROM anon, authenticated;
REVOKE ALL ON FUNCTION verifactu_append(UUID, BIGINT, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT ALL ON verifactu_records, verifactu_chain TO service_role;
GRANT EXECUTE ON FUNCTION verifactu_append(UUID, BIGINT, JSONB, JSONB) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
