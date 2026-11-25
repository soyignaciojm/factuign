// Enums compartidos entre instancia, frontend y control-plane

export enum ProjectStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

export enum ProjectSource {
  SYSTEME_IO = 'systeme_io',
  MANUAL = 'manual',
  EMAIL = 'email',
}

export enum DocumentType {
  INVOICE = 'invoice',
  PRESUPUESTO = 'presupuesto',
}

export enum InvoiceStatus {
  DRAFT = 'draft',
  SENT = 'sent',
  VIEWED = 'viewed',
  PAID = 'paid',
  PARTIALLY_PAID = 'partially_paid',
  REFUNDED = 'refunded',
  OVERDUE = 'overdue',
  CANCELLED = 'cancelled',
}

export enum YcloudStatus {
  PENDING = 'pending',
  SENT = 'sent',
  DELIVERED = 'delivered',
  READ = 'read',
  FAILED = 'failed',
}

export enum WebhookSource {
  SYSTEME_IO = 'systeme_io',
  STRIPE = 'stripe',
  YCLOUD = 'ycloud',
}

export enum WebhookStatus {
  PENDING = 'pending',
  SUCCESS = 'success',
  FAILED = 'failed',
}

export enum UserRole {
  ADMIN = 'admin',
  USER = 'user',
  VIEWER = 'viewer',
}

export enum AuditAction {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  VIEW = 'view',
}
