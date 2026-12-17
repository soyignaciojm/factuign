import { callProspectTool, PROSPECT_TOOLS } from '../mcp-prospecting';

describe('herramientas de prospección para Claude', () => {
  const preview = { campaign: 'C', will: 1, people: [{ id: 'l1', name: 'Clínica A', to: 'a@a.es' }], excluded: [{ name: 'B', reason: 'No tiene correo' }], preview_for: 'Clínica A', preview: [{ n: 1, channel: 'email', when: 'Al entrar', cond: '', subject: 'Hola Clínica A', text: 'Texto' }], daily_limit: 20, paused: false, done: false, note: 'Nota.' };
  const make = (on = true) => {
    const prospecting: any = { enabled: () => on, updateLead: jest.fn(async () => ({ stage: 'interesado' })) };
    const sequence: any = {
      enroll: jest.fn(async (_t: string, _c: string, dto: any) => ({ ...preview, done: !!dto.confirm })),
      save: jest.fn(async (_t: string, _c: string, dto: any) => ({ sequence: { steps: dto.steps.map((s: any) => ({ ...s, params: s.params ?? [] })) } })),
      setWaConsent: jest.fn(async () => ({})), stop: jest.fn(async () => ({ changed: true })), pause: jest.fn(async (_t: string, _c: string, p: boolean) => ({ paused: p })),
    };
    return { prospecting, sequence };
  };

  it('no hace nada si la prospección está apagada, y no se mete con otras herramientas', async () => {
    const { prospecting, sequence } = make(false);
    expect(await callProspectTool('iniciar_secuencia_prospeccion', { busqueda_id: 'c', confirmar: true }, 't', prospecting, sequence)).toMatch(/no está activada/);
    expect(sequence.enroll).not.toHaveBeenCalled();
    expect(await callProspectTool('buscar_clientes', {}, 't', prospecting, sequence)).toBeUndefined();
  });

  it('sin «confirmar» solo enseña la vista previa; solo confirmar=true envía', async () => {
    const { prospecting, sequence } = make();
    const a = await callProspectTool('iniciar_secuencia_prospeccion', { busqueda_id: 'c', fase: 'interesado', confirmar: 'true' }, 't', prospecting, sequence);
    expect(sequence.enroll.mock.calls[0][2]).toEqual({ ids: undefined, stage: 'interesado', confirm: false });
    expect(a).toMatch(/VISTA PREVIA — todavía no se ha enviado nada/);
    expect(a).toMatch(/Hola Clínica A/);
    expect(a).toMatch(/B: No tiene correo/);
    const b = await callProspectTool('iniciar_secuencia_prospeccion', { busqueda_id: 'c', fase: 'interesado', confirmar: true }, 't', prospecting, sequence);
    expect(sequence.enroll.mock.calls[1][2].confirm).toBe(true);
    expect(b).toMatch(/^Hecho: 1 negocios han entrado/);
  });

  it('traduce los mensajes y las condiciones al guardar', async () => {
    const { prospecting, sequence } = make();
    await callProspectTool('guardar_secuencia_prospeccion', { busqueda_id: 'c', enlace: 'https://x.es', mensajes: [{ asunto: 'Hola', texto: 'Un texto con {{enlace}}' }, { dias_espera: 3, condicion: 'si_no_pulso_enlace', asunto: 'Otra', texto: 'Segundo texto' }, { canal: 'whatsapp', condicion: 'si_pulso_enlace', plantilla: 'hola', variables: ['{{negocio}}'] }] }, 't', prospecting, sequence);
    const dto = sequence.save.mock.calls[0][2];
    expect(dto.steps.map((s: any) => [s.channel, s.when])).toEqual([['email', 'siempre'], ['email', 'sin_clic'], ['whatsapp', 'clic']]);
    expect(dto.link).toBe('https://x.es');
  });

  it('el permiso de WhatsApp solo cambia con un sí o un no explícito', async () => {
    const { prospecting, sequence } = make();
    await callProspectTool('actualizar_negocio_prospeccion', { negocio_id: 'l1', fase: 'interesado', permiso_whatsapp: 'sí' }, 't', prospecting, sequence);
    expect(sequence.setWaConsent).not.toHaveBeenCalled();
    await callProspectTool('actualizar_negocio_prospeccion', { negocio_id: 'l1', permiso_whatsapp: true }, 't', prospecting, sequence);
    expect(sequence.setWaConsent).toHaveBeenCalledWith('t', 'l1', true, 'Claude (MCP)');
  });

  it('todas las herramientas anunciadas tienen descripción y esquema', () => {
    expect(PROSPECT_TOOLS).toHaveLength(10);
    for (const t of PROSPECT_TOOLS) { expect(t.description.length).toBeGreaterThan(30); expect(t.inputSchema.type).toBe('object'); }
  });
});
