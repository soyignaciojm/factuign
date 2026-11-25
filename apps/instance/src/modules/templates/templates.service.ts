import { Injectable, Inject } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { SupabaseService } from '../../common/supabase.service';
import { CreateTemplateDto, UpdateTemplateDto } from './dto/template.dto';
import axios from 'axios';
import { ConfigService } from '@nestjs/config';

// Variables disponibles para interpolación en plantillas HTML
export const DEFAULT_VARIABLES = [
  { key: '{{cliente_nombre}}',     label: 'Nombre del cliente',    required: true  },
  { key: '{{cliente_email}}',      label: 'Email del cliente',     required: false },
  { key: '{{cliente_empresa}}',    label: 'Empresa del cliente',   required: false },
  { key: '{{cliente_nif}}',        label: 'CIF/NIF del cliente',   required: false },
  { key: '{{numero_factura}}',     label: 'Número de documento',   required: true  },
  { key: '{{monto_total}}',        label: 'Importe total',         required: true  },
  { key: '{{monto_subtotal}}',     label: 'Subtotal sin IVA',      required: false },
  { key: '{{iva_porcentaje}}',     label: 'Porcentaje IVA',        required: false },
  { key: '{{fecha_emision}}',      label: 'Fecha de emisión',      required: false },
  { key: '{{fecha_vencimiento}}',  label: 'Fecha de vencimiento',  required: false },
  { key: '{{proyecto_nombre}}',    label: 'Nombre del proyecto',   required: false },
  { key: '{{link_pago}}',          label: 'Link de pago Stripe',   required: false },
  { key: '{{empresa_nombre}}',     label: 'Nombre de tu empresa',  required: false },
  { key: '{{empresa_nif}}',        label: 'CIF/NIF de tu empresa', required: false },
];

@Injectable()
export class TemplatesService {
  constructor(
    private sb: SupabaseService,
    private config: ConfigService,
    @Inject(SUPABASE_ADMIN) private client: SupabaseClient,
  ) {}

  list(tenantId: string, q: any) {
    return this.sb.paginate('templates', tenantId, { ...q, searchFields: ['name'] },
      '*', (query) => q.type ? query.eq('type', q.type) : query);
  }

  get(tenantId: string, id: string) {
    return this.sb.findOne('templates', id, tenantId);
  }

  async create(tenantId: string, userId: string, dto: CreateTemplateDto) {
    // Si se marca como default, desmarcar los anteriores del mismo tipo
    if (dto.is_default) {
      await this.client.from('templates')
        .update({ is_default: false })
        .eq('tenant_id', tenantId).eq('type', dto.type);
    }
    return this.sb.create('templates', {
      ...dto,
      tenant_id: tenantId,
      created_by: userId,
      version: 1,
      is_active: true,
      variables: dto.variables ?? DEFAULT_VARIABLES,
    });
  }

  async update(tenantId: string, id: string, dto: UpdateTemplateDto) {
    if (dto.is_default && dto.type) {
      await this.client.from('templates')
        .update({ is_default: false })
        .eq('tenant_id', tenantId).eq('type', dto.type).neq('id', id);
    }
    // Incrementar versión si cambia el HTML
    const current = await this.sb.findOne<any>('templates', id, tenantId);
    const versionBump = dto.html_content && dto.html_content !== current.html_content
      ? { version: (current.version ?? 1) + 1 } : {};
    return this.sb.update('templates', id, tenantId, { ...dto, ...versionBump } as any);
  }

  remove(tenantId: string, id: string) {
    return this.sb.remove('templates', id, tenantId);
  }

  /** Plantillas YCloud disponibles para asignar */
  async listYCloud() {
    const key = process.env.YCLOUD_API_KEY || this.config.get<string>('YCLOUD_API_KEY');
    if (!key) return [];
    try {
      const res = await axios.get('https://api.ycloud.com/v2/whatsapp/templates',
        { headers: { 'X-API-Key': key } });
      return (res.data?.items ?? []).filter((t: any) => t.status === 'APPROVED');
    } catch { return []; }
  }

  getDefaultVariables() { return DEFAULT_VARIABLES; }
}
