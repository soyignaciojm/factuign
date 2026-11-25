-- Design Reports: AI-generated cost estimation reports from meeting transcriptions
CREATE TABLE IF NOT EXISTS design_reports (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id            UUID        REFERENCES clients(id) ON DELETE SET NULL,
  project_id           UUID        REFERENCES projects(id) ON DELETE SET NULL,
  transcription        TEXT        NOT NULL,

  -- AI analysis output
  ai_summary           TEXT,
  ai_scope             TEXT,
  ai_deliverables      JSONB       NOT NULL DEFAULT '[]',
  ai_complexity        TEXT        CHECK (ai_complexity IN ('low','medium','high')),
  ai_complexity_reason TEXT,
  estimated_hours      NUMERIC(10,2),
  work_sections        JSONB       NOT NULL DEFAULT '[]',

  -- Cost calculation
  hourly_rate          NUMERIC(10,2),
  estimated_cost       NUMERIC(10,2),

  -- Lifecycle
  status               TEXT        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','saved','converted')),
  converted_quote_id   UUID        REFERENCES invoices(id) ON DELETE SET NULL,

  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS: tenants only see their own reports
ALTER TABLE design_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY design_reports_tenant ON design_reports
  USING (tenant_id = current_tenant_id());

CREATE INDEX idx_design_reports_tenant ON design_reports(tenant_id);
CREATE INDEX idx_design_reports_client ON design_reports(client_id);
