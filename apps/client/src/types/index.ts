export type UserRole = 'admin' | 'user' | 'viewer';
export type InvoiceType = 'invoice' | 'quote';
export type Currency = 'EUR' | 'USD' | 'GBP';

export type InvoiceStatus =
  | 'draft' | 'sent' | 'viewed' | 'paid'
  | 'partially_paid' | 'refunded' | 'overdue' | 'cancelled' | 'converted';

export type ProjectStatus = 'draft' | 'active' | 'completed' | 'cancelled';
export type YCloudStatus  = 'pending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface Tenant {
  id: string; name: string; logo_url?: string; nif_cif?: string;
  business_address?: string; phone?: string; email?: string;
  bank_info?: Record<string, string>; primary_color: string;
  secondary_color: string; invoice_prefix: string; quote_prefix: string;
  currency: Currency; tax_rate: number; payment_terms: number;
  footer_text?: string; created_at: string; updated_at: string;
}

export interface Client {
  id: string; tenant_id: string; name: string; email: string;
  phone_whatsapp?: string; company?: string; nif_cif?: string;
  address?: string; city?: string; postal_code?: string; country: string;
  custom_data?: Record<string, unknown>; source: string;
  systeme_io_id?: string; created_at: string; updated_at: string;
}

export interface ProjectSection {
  id: string; name: string; description?: string;
  amount: number; due_date?: string; status: string;
}

export interface Project {
  id: string; tenant_id: string; client_id: string; name: string;
  description?: string; status: ProjectStatus; total_amount: number;
  currency: Currency; sections: ProjectSection[];
  source: 'systeme_io' | 'manual' | 'email';
  systeme_io_lead_id?: string; notes?: string;
  created_at: string; updated_at: string;
  client?: Client;
}

export interface InvoiceItem {
  id: string; description: string; quantity: number;
  unit_price: number; tax_rate: number; subtotal: number;
}

export interface Invoice {
  id: string; tenant_id: string; project_id?: string; client_id: string;
  invoice_number: string; type: InvoiceType; status: InvoiceStatus;
  subtotal: number; tax_rate: number; tax_amount: number;
  discount_amount: number; total: number; currency: Currency;
  items: InvoiceItem[]; notes?: string; terms?: string; due_date?: string;
  template_id?: string; pdf_url?: string;
  stripe_payment_intent_id?: string; stripe_payment_link?: string;
  payment_link?: string;
  ycloud_template_name?: string; ycloud_message_id?: string;
  ycloud_status?: YCloudStatus;
  converted_from_id?: string;
  sent_at?: string; viewed_at?: string; paid_at?: string;
  created_at: string; updated_at: string;
  client?: Client; project?: Project;
}

export interface WorkSection { name: string; hours: number; description: string; }

export interface DesignReport {
  id: string; tenant_id: string; client_id?: string; project_id?: string;
  transcription: string;
  ai_summary?: string; ai_scope?: string;
  ai_deliverables: string[]; ai_complexity?: 'low' | 'medium' | 'high';
  ai_complexity_reason?: string; estimated_hours?: number;
  work_sections: WorkSection[]; hourly_rate?: number; estimated_cost?: number;
  status: 'draft' | 'saved' | 'converted';
  converted_quote_id?: string;
  created_at: string; updated_at: string;
  client?: Client; project?: Project;
}

export interface DashboardStats {
  revenue_this_month: number; revenue_received: number;
  invoices_pending: number; conversion_rate: number;
  invoices_overdue: number; invoices_total: number;
}

export interface PaginatedResponse<T> {
  data: T[]; total: number; page: number; limit: number;
}
