// Tipos de entidades — espejo del esquema de BD (PRD §9)
import {
  ProjectStatus, ProjectSource, DocumentType, InvoiceStatus,
  YcloudStatus, WebhookSource, WebhookStatus, UserRole,
} from './enums';

export interface BankInfo {
  iban?: string;
  bic?: string;
  bank_name?: string;
}

export interface BrandColors {
  primary?: string;
  secondary?: string;
  accent?: string;
}

/** El "negocio" de esta instancia (una sola fila por instancia). */
export interface Tenant {
  id: string;
  name: string;
  logo_url: string | null;
  nif_cif: string | null;
  business_address: string | null;
  bank_info: BankInfo | null;
  primary_color: string;
  secondary_color: string | null;
  created_at: string;
  updated_at: string;
}

export interface Client {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  phone_whatsapp: string | null;
  company: string | null;
  nif_cif: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  custom_data: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectSection {
  id: string;
  name: string;
  description?: string;
  amount: number;
  due_date?: string;
}

export interface Project {
  id: string;
  tenant_id: string;
  client_id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  total_amount: number;
  currency: string;
  sections: ProjectSection[];
  source: ProjectSource;
  systeme_io_lead_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Invoice {
  id: string;
  tenant_id: string;
  project_id: string | null;
  client_id: string;
  invoice_number: string;
  type: DocumentType;
  status: InvoiceStatus;
  amount: number;
  currency: string;
  stripe_payment_intent_id: string | null;
  pdf_url: string | null;
  template_id: string | null;
  ycloud_template_id: string | null;
  ycloud_message_id: string | null;
  ycloud_status: YcloudStatus | null;
  sent_at: string | null;
  paid_at: string | null;
  viewed_at: string | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface TemplateVariable {
  key: string;
  label: string;
  required: boolean;
}

export interface Template {
  id: string;
  tenant_id: string;
  name: string;
  type: DocumentType;
  html_content: string;
  ycloud_id: string | null;
  ycloud_name: string | null;
  logo_url: string | null;
  colors: BrandColors | null;
  variables: TemplateVariable[];
  version: number;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface WebhookLog {
  id: string;
  tenant_id: string | null;
  source: WebhookSource;
  webhook_type: string;
  payload: Record<string, unknown>;
  signature: string | null;
  is_valid_signature: boolean;
  status: WebhookStatus;
  error_message: string | null;
  retries: number;
  next_retry_at: string | null;
  created_at: string;
  processed_at: string | null;
}

export interface AppUser {
  id: string;
  tenant_id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
