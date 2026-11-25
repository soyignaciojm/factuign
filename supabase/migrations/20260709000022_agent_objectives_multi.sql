-- El agente puede tener varios objetivos a la vez (calificar + seguimiento + reservar, etc.).
-- Se sustituye el objetivo único por una lista; se backfillea desde el valor previo.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_agent_objectives JSONB NOT NULL DEFAULT '["qualify"]';
UPDATE tenants
  SET ai_agent_objectives = jsonb_build_array(COALESCE(ai_agent_objective, 'qualify'))
  WHERE ai_agent_objectives = '["qualify"]'::jsonb AND ai_agent_objective IS DISTINCT FROM 'qualify';
