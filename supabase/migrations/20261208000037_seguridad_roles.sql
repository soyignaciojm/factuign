-- Seguridad (bloque 2, 8-dic-2026). Se puede pasar más de una vez.
-- El programa escribe con la clave de servicio, así que estas reglas solo afectan a quien
-- entre directamente a la base de datos con su sesión de usuario.

-- Esta regla dejaba a un usuario cambiarse a sí mismo de rol (hacerse administrador) y de negocio.
DROP POLICY IF EXISTS "users_update_self" ON users;

-- Plantillas y numeración: leer, cualquiera del negocio; escribir, solo administrador o usuario
-- (antes también el rol de solo consulta).
DROP POLICY IF EXISTS "templates_all" ON templates;
DROP POLICY IF EXISTS "templates_select" ON templates;
DROP POLICY IF EXISTS "templates_write" ON templates;
CREATE POLICY "templates_select" ON templates FOR SELECT
  USING (tenant_id = current_tenant_id());
CREATE POLICY "templates_write" ON templates FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'))
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));

DROP POLICY IF EXISTS "invoice_sequences_all" ON invoice_sequences;
DROP POLICY IF EXISTS "invoice_sequences_select" ON invoice_sequences;
DROP POLICY IF EXISTS "invoice_sequences_write" ON invoice_sequences;
CREATE POLICY "invoice_sequences_select" ON invoice_sequences FOR SELECT
  USING (tenant_id = current_tenant_id());
CREATE POLICY "invoice_sequences_write" ON invoice_sequences FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'))
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_role() IN ('admin', 'user'));
