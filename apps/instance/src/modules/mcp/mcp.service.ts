import { Injectable, Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { ReportsService } from '../reports/reports.service';
import { randomUUID } from 'crypto';

@Injectable()
export class McpService {
  private readonly logger = new Logger(McpService.name);
  private tenantId: string | null = null;

  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    private readonly config: ConfigService,
    private readonly reportsService: ReportsService,
  ) {}

  private async getTenantId(): Promise<string> {
    if (this.tenantId) return this.tenantId;
    const { data } = await this.sb.from('tenants').select('id').limit(1).single();
    this.tenantId = data?.id ?? null;
    if (!this.tenantId) throw new Error('No tenant found');
    return this.tenantId;
  }

  async handleMessage(msg: any): Promise<any> {
    const { method, id, params } = msg ?? {};

    switch (method) {
      case 'initialize':
        return {
          jsonrpc: '2.0', id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'factuIGN', version: '1.0.0' },
          },
        };

      case 'notifications/initialized':
      case 'ping':
        return method === 'ping' ? { jsonrpc: '2.0', id, result: {} } : undefined;

      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools: this.getToolDefinitions() } };

      case 'tools/call': {
        try {
          const result = await this.callTool(params?.name, params?.arguments ?? {});
          return {
            jsonrpc: '2.0', id,
            result: { content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }] },
          };
        } catch (err: any) {
          return {
            jsonrpc: '2.0', id,
            result: { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true },
          };
        }
      }

      default:
        return {
          jsonrpc: '2.0', id: id ?? null,
          error: { code: -32601, message: `Method not found: ${method}` },
        };
    }
  }

  private getToolDefinitions() {
    return [
      {
        name: 'buscar_clientes',
        description: 'Busca y lista clientes en factuIGN por nombre o email.',
        inputSchema: {
          type: 'object',
          properties: {
            search: { type: 'string', description: 'Término de búsqueda por nombre o email (opcional)' },
          },
        },
      },
      {
        name: 'crear_cliente',
        description: 'Crea un nuevo cliente en factuIGN. Si el email ya existe devuelve el cliente existente.',
        inputSchema: {
          type: 'object',
          required: ['name', 'email'],
          properties: {
            name:           { type: 'string', description: 'Nombre completo del cliente' },
            email:          { type: 'string', description: 'Email del cliente' },
            phone_whatsapp: { type: 'string', description: 'Teléfono WhatsApp con prefijo (ej: +34600000000)' },
            company:        { type: 'string', description: 'Nombre de la empresa' },
            nif_cif:        { type: 'string', description: 'NIF o CIF de la empresa' },
            address:        { type: 'string', description: 'Dirección postal' },
            city:           { type: 'string', description: 'Ciudad' },
          },
        },
      },
      {
        name: 'crear_presupuesto',
        description: 'Crea un presupuesto en borrador para un cliente existente. Usa el email para identificar al cliente.',
        inputSchema: {
          type: 'object',
          required: ['client_email', 'items'],
          properties: {
            client_email: { type: 'string', description: 'Email del cliente al que va dirigido el presupuesto' },
            items: {
              type: 'array',
              description: 'Líneas del presupuesto',
              items: {
                type: 'object',
                required: ['description', 'quantity', 'unit_price'],
                properties: {
                  description: { type: 'string',  description: 'Descripción del servicio o producto' },
                  quantity:    { type: 'number',  description: 'Cantidad' },
                  unit_price:  { type: 'number',  description: 'Precio unitario en euros sin IVA' },
                },
              },
            },
            notes:    { type: 'string', description: 'Notas o condiciones del presupuesto (opcional)' },
            tax_rate: { type: 'number', description: 'Porcentaje de IVA. Por defecto 0 (sin IVA): el negocio factura desde EE. UU. Indícalo solo si el usuario pide expresamente aplicar IVA.' },
          },
        },
      },
      {
        name: 'listar_presupuestos',
        description: 'Lista los últimos presupuestos con su estado. Se puede filtrar por cliente o estado.',
        inputSchema: {
          type: 'object',
          properties: {
            client_email: { type: 'string', description: 'Filtrar por email del cliente (opcional)' },
            status: {
              type: 'string',
              enum: ['draft', 'sent', 'accepted', 'converted'],
              description: 'Filtrar por estado (opcional)',
            },
          },
        },
      },
      {
        name: 'listar_facturas',
        description: 'Lista las últimas facturas con su estado y total. Se puede filtrar por cliente o estado.',
        inputSchema: {
          type: 'object',
          properties: {
            client_email: { type: 'string', description: 'Filtrar por email del cliente (opcional)' },
            status: {
              type: 'string',
              enum: ['draft', 'sent', 'viewed', 'paid', 'overdue', 'refunded'],
              description: 'Filtrar por estado (opcional)',
            },
          },
        },
      },
      {
        name: 'analizar_proyecto',
        description: 'Genera un informe ejecutivo IA completo a partir de un briefing o transcripción del cliente. Crea el informe en la BD y devuelve un resumen con el enlace. Úsalo cuando el cliente describa su proyecto y quieras generar una propuesta.',
        inputSchema: {
          type: 'object',
          required: ['transcripcion'],
          properties: {
            transcripcion: {
              type: 'string',
              description: 'Briefing completo del proyecto: descripción, objetivos, funcionalidades requeridas, plazos, etc. Cuanto más detallado, mejor será el informe.',
            },
            client_email: {
              type: 'string',
              description: 'Email del cliente para vincular el informe (opcional). Si se proporciona, el informe quedará asociado a ese cliente.',
            },
            tarifa_hora: {
              type: 'number',
              description: 'Tarifa por hora en euros para calcular el coste del proyecto (opcional, por defecto 0).',
            },
          },
        },
      },
      {
        name: 'listar_informes',
        description: 'Lista los informes ejecutivos IA generados, con el cliente, fecha y resumen.',
        inputSchema: {
          type: 'object',
          properties: {
            client_email: { type: 'string', description: 'Filtrar por email del cliente (opcional)' },
          },
        },
      },
    ];
  }

  private async callTool(name: string, args: Record<string, any>): Promise<string> {
    const tenantId = await this.getTenantId();
    this.logger.log(`MCP tool: ${name}`);

    switch (name) {
      case 'buscar_clientes': {
        let q = this.sb
          .from('clients')
          .select('id, name, email, company, phone_whatsapp, city')
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false })
          .limit(25);
        if (args.search) {
          const s = args.search.replace(/'/g, "''");
          q = q.or(`name.ilike.%${s}%,email.ilike.%${s}%,company.ilike.%${s}%`);
        }
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        if (!data?.length) return 'No se encontraron clientes' + (args.search ? ` para "${args.search}"` : '') + '.';
        return data.map(c =>
          `• ${c.name} (${c.email})` +
          (c.company ? ` — ${c.company}` : '') +
          (c.city ? ` — ${c.city}` : '') +
          `\n  ID: ${c.id}`
        ).join('\n\n');
      }

      case 'crear_cliente': {
        const { data: existing } = await this.sb
          .from('clients').select('id, name').eq('tenant_id', tenantId).eq('email', args.email).single();
        if (existing) {
          return `El cliente ya existe:\n• Nombre: ${existing.name}\n• Email: ${args.email}\n• ID: ${existing.id}`;
        }
        const { data, error } = await this.sb.from('clients').insert({
          tenant_id:      tenantId,
          name:           args.name,
          email:          args.email,
          phone_whatsapp: args.phone_whatsapp ?? null,
          company:        args.company ?? null,
          nif_cif:        args.nif_cif ?? null,
          address:        args.address ?? null,
          city:           args.city ?? null,
          country:        'ES',
          source:         'mcp',
        }).select('id, name, email').single();
        if (error) throw new Error(error.message);
        return `Cliente creado correctamente:\n• Nombre: ${data.name}\n• Email: ${data.email}\n• ID: ${data.id}`;
      }

      case 'crear_presupuesto': {
        const { data: client } = await this.sb
          .from('clients').select('id, name').eq('tenant_id', tenantId).eq('email', args.client_email).single();
        if (!client) {
          return `No se encontró ningún cliente con email "${args.client_email}".\nCréalo primero con la herramienta crear_cliente.`;
        }

        const year = new Date().getFullYear();
        const { data: seqNum, error: seqErr } = await this.sb.rpc('next_invoice_number', {
          p_tenant_id: tenantId, p_type: 'quote', p_year: year,
        });
        if (seqErr) throw new Error(seqErr.message);

        const { data: tenant } = await this.sb.from('tenants').select('quote_prefix, currency').eq('id', tenantId).single();
        const prefix   = (tenant as any)?.quote_prefix ?? 'PRE';
        const currency = (tenant as any)?.currency ?? 'EUR';
        const invoiceNumber = `${prefix}-${year}-${String(seqNum).padStart(4, '0')}`;
        const taxRate  = args.tax_rate ?? 0;

        const items = (args.items as any[]).map(i => ({
          id:          randomUUID(),
          description: i.description,
          quantity:    Number(i.quantity),
          unit_price:  Number(i.unit_price),
          subtotal:    +(Number(i.quantity) * Number(i.unit_price)).toFixed(2),
        }));
        const subtotal   = +items.reduce((a, i) => a + i.subtotal, 0).toFixed(2);
        const tax_amount = +(subtotal * taxRate / 100).toFixed(2);
        const total      = +(subtotal + tax_amount).toFixed(2);

        const { data: quote, error } = await this.sb.from('invoices').insert({
          tenant_id:       tenantId,
          client_id:       client.id,
          type:            'quote',
          status:          'draft',
          invoice_number:  invoiceNumber,
          items,
          subtotal,
          tax_rate:        taxRate,
          tax_amount,
          discount_amount: 0,
          total,
          currency,
          notes:           args.notes ?? null,
        }).select('id').single();
        if (error) throw new Error(error.message);

        const appUrl = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
        return [
          `Presupuesto creado correctamente:`,
          `• Número: ${invoiceNumber}`,
          `• Cliente: ${client.name}`,
          `• Subtotal: ${subtotal} ${currency}`,
          taxRate > 0 ? `• IVA (${taxRate}%): ${tax_amount} ${currency}` : '• Sin IVA',
          `• Total: ${total} ${currency}`,
          `• Estado: borrador`,
          ``,
          `Para enviarlo al cliente: ${appUrl}/quotes`,
        ].join('\n');
      }

      case 'listar_presupuestos':
      case 'listar_facturas': {
        const type = name === 'listar_facturas' ? 'invoice' : 'quote';
        let q = this.sb
          .from('invoices')
          .select('invoice_number, status, total, currency, created_at, client:clients(name, email)')
          .eq('tenant_id', tenantId)
          .eq('type', type)
          .order('created_at', { ascending: false })
          .limit(30);
        if (args.status) q = q.eq('status', args.status);

        const { data, error } = await q;
        if (error) throw new Error(error.message);
        if (!data?.length) return `No hay ${type === 'quote' ? 'presupuestos' : 'facturas'}.`;

        const statusLabel: Record<string, string> = {
          draft: 'Borrador', sent: 'Enviado/a', viewed: 'Visto', paid: 'Pagado/a',
          accepted: 'Aceptado', converted: 'Convertido', overdue: 'Vencido/a', refunded: 'Rectificado/a',
        };

        let results = data as any[];
        if (args.client_email) {
          results = results.filter(r => r.client?.email === args.client_email);
        }
        if (!results.length) return `No se encontraron resultados para ese filtro.`;

        return results.map(r =>
          `• ${r.invoice_number} — ${r.client?.name ?? '?'} — ${r.total} ${r.currency} — ${statusLabel[r.status] ?? r.status} — ${new Date(r.created_at).toLocaleDateString('es-ES')}`
        ).join('\n');
      }

      case 'analizar_proyecto': {
        if (!args.transcripcion) throw new Error('El campo transcripcion es obligatorio.');

        // Buscar cliente por email si se proporcionó
        let clientId: string | undefined;
        let clientName: string | undefined;
        if (args.client_email) {
          const { data: client } = await this.sb
            .from('clients').select('id, name').eq('tenant_id', tenantId).eq('email', args.client_email).single();
          if (client) { clientId = client.id; clientName = client.name; }
        }

        // Llamar al servicio de análisis IA (puede tardar 15-30 segundos)
        const analysis = await this.reportsService.analyze(tenantId, {
          transcription: args.transcripcion,
          client_id: clientId,
          hourly_rate: args.tarifa_hora ?? 0,
        });

        // Guardar el informe en BD
        const { data: saved } = await this.sb.from('design_reports').insert({
          tenant_id:     tenantId,
          client_id:     clientId ?? null,
          transcription: args.transcripcion,
          full_analysis: analysis,
          hourly_rate:   args.tarifa_hora ?? 0,
        }).select('id').single();

        const appUrl  = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
        const reportId = (saved as any)?.id;
        const summary  = (analysis as any).project_summary ?? '';

        return [
          `Informe generado correctamente${clientName ? ` para ${clientName}` : ''}:`,
          ``,
          `📋 Resumen: ${typeof summary === 'string' ? summary.slice(0, 300) : JSON.stringify(summary).slice(0, 300)}…`,
          ``,
          `🔗 Ver y editar informe: ${appUrl}/quotes/report/${reportId}`,
          ``,
          `Desde esa página puedes ajustar las secciones, la tarifa y descargar el PDF o crear el presupuesto para enviárselo al cliente.`,
        ].join('\n');
      }

      case 'listar_informes': {
        let q = this.sb
          .from('design_reports')
          .select('id, created_at, hourly_rate, client:clients(name, email), full_analysis')
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false })
          .limit(20);

        const { data, error } = await q;
        if (error) throw new Error(error.message);
        if (!data?.length) return 'No hay informes generados aún.';

        let results = data as any[];
        if (args.client_email) {
          results = results.filter(r => r.client?.email === args.client_email);
        }
        if (!results.length) return 'No se encontraron informes para ese cliente.';

        const appUrl = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
        return results.map(r => {
          const title = r.full_analysis?.project_name ?? r.full_analysis?.project_summary?.slice?.(0, 60) ?? 'Sin título';
          return `• ${new Date(r.created_at).toLocaleDateString('es-ES')} — ${r.client?.name ?? 'Sin cliente'} — ${typeof title === 'string' ? title : 'Informe'}\n  ${appUrl}/quotes/report/${r.id}`;
        }).join('\n\n');
      }

      default:
        throw new Error(`Herramienta desconocida: ${name}`);
    }
  }
}
