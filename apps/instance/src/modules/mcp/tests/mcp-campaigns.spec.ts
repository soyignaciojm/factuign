import { McpService } from '../mcp.service';
import { CampaignsService } from '../../whatsapp/campaigns.service';
import { fakeSupabase } from '../../whatsapp/tests/fake-supabase';

const T = 'empresa-1';

/** Conexión de Claude con campañas y agente: todo con datos en memoria, sin llamar a ningún servicio. */
function setup() {
  const sb: any = fakeSupabase({
    tenants: [{ id: T, name: 'Academia Norte', google_calendar_refresh_token: null }],
    wa_campaigns: [], wa_campaign_contacts: [], whatsapp_conversations: [], whatsapp_messages: [],
  });
  const ycloud = { createTemplate: jest.fn(async () => ({})), deleteTemplate: jest.fn(async () => ({})) };
  const inbox: any = { inboundHooks: [], statusHooks: [], bookingHooks: [], ycloud, windowOpen: jest.fn(async () => false) };
  const campaigns = new CampaignsService(sb, inbox, { configured: false } as any);
  campaigns.onModuleInit();
  const knowledge: any = {
    getAgentSettings: jest.fn(async () => ({ ai_agent_custom_prompt: 'Eres el asistente de Academia Norte.', ai_agent_objectives: ['sell'], ai_agent_capture_fields: ['name'] })),
    updateAgentSettings: jest.fn(async () => ({})),
    list: jest.fn(async () => [{ id: 'd1', title: 'Precios' }]),
    create: jest.fn(async () => ({ id: 'd2' })), update: jest.fn(async () => ({ id: 'd1' })), remove: jest.fn(async () => undefined),
  };
  const mcp = new McpService(sb, { get: () => '' } as any, {} as any, campaigns, knowledge);
  const call = async (name: string, args: any = {}) => {
    const r = await mcp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    return { text: r.result.content[0].text as string, isError: !!r.result.isError };
  };
  return { sb, mcp, call, ycloud, knowledge };
}

describe('Claude por MCP: campañas y agente', () => {
  it('ofrece las herramientas nuevas sin perder las de facturación, y ninguna pone en marcha una campaña', async () => {
    const { mcp } = setup();
    const r = await mcp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const names: string[] = r.result.tools.map((t: any) => t.name);
    for (const n of ['buscar_clientes', 'crear_presupuesto', 'listar_facturas', 'guia_crear_campana', 'crear_campana', 'resultados_campana', 'pausar_campana',
      'guia_configurar_agente', 'ver_agente', 'configurar_agente', 'guardar_documento_conocimiento', 'borrar_documento_conocimiento']) expect(names).toContain(n);
    expect(new Set(names).size).toBe(names.length);
    expect(names.some(n => /activar|cambiar_estado/.test(n))).toBe(false);
  });

  it('las guías y los textos hablan de factuIGN, nunca de otra marca', async () => {
    const { mcp, call } = setup();
    const init = await mcp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    const tools = await mcp.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const all = [JSON.stringify(init), JSON.stringify(tools), (await call('guia_crear_campana')).text, (await call('guia_configurar_agente')).text].join('\n');
    expect(all).toContain('factuIGN');
    expect(all).not.toMatch(/wayp|oneway|departamento/i);
  });

  it('crear_campana guarda la estructura en borrador, con su objetivo, y no crea plantillas en WhatsApp', async () => {
    const { sb, call, ycloud } = setup();
    const r = await call('crear_campana', {
      nombre: 'Curso de enero', objetivo_tipo: 'purchase', objetivo_nombre: 'Matrícula', valor_venta: 490,
      mensajes: [{ texto: 'Hola {{nombre}}, aquí tienes la guía del curso. ¿Te cuento cómo funciona?', botones: ['Me interesa'] }, { espera: { modo: 'minutos', minutos: 1440 }, texto: 'Mañana cerramos la matrícula del curso, {{nombre}}. ¿Te reservo plaza?' }],
    });
    expect(r.isError).toBe(false);
    expect(r.text).toContain('creada en borrador con 2 mensajes');
    const camp = sb.db.wa_campaigns[0];
    expect(camp).toMatchObject({ name: 'Curso de enero', status: 'draft' });
    expect(camp.steps).toHaveLength(2);
    expect(camp.steps.every((s: any) => !s.tpl)).toBe(true);
    expect(camp.goal).toMatchObject({ type: 'purchase', label: 'Matrícula', value: 490 });
    expect(ycloud.createTemplate).not.toHaveBeenCalled();

    const res = await call('resultados_campana', { campana_id: camp.id });
    expect(res.isError).toBe(false);
    expect(res.text).toContain('Objetivo: Matrícula');
    expect((await call('cambiar_estado_campana', { campana_id: camp.id, estado: 'active' })).text).toContain('la activa el usuario');
    expect(sb.db.wa_campaigns[0].status).toBe('draft');
  });

  it('ver_agente y configurar_agente leen y guardan la configuración del agente', async () => {
    const { call, knowledge } = setup();
    const v = await call('ver_agente');
    expect(v.text).toContain('Academia Norte');
    expect(v.text).toContain('Precios (id d1)');
    expect((await call('configurar_agente', { instrucciones: 'corto' })).isError).toBe(true);
    const ok = await call('configurar_agente', { instrucciones: 'Eres el asistente de Academia Norte y atiendes a quien pregunta por los cursos.', objetivos: ['sell', 'book', 'otro'] });
    expect(ok.isError).toBe(false);
    expect(knowledge.updateAgentSettings).toHaveBeenCalledWith(T, expect.objectContaining({ ai_agent_objectives: ['sell', 'book'], ai_agent_setup_completed: true }));
    expect(ok.text).toContain('Configuración → «Agenda»');
  });
});
