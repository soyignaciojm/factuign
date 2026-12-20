import { ProspectingService } from '../prospecting.service';
import { ACTOR_MAPS, ACTOR_CONTACTS } from '../apify.client';
import { setSearchCostSink } from '../../costs/track';

/** Base de datos de mentira: guarda lo que se escribe y devuelve lo que se le prepara por tabla. */
function fakeDb(tables: Record<string, any[]>) {
  const writes: { table: string; op: string; rows: any }[] = [];
  const from = (table: string) => {
    let result: any = { data: tables[table] ?? [], error: null };
    const chain: any = {
      select: () => chain, eq: () => chain, in: () => chain, limit: () => chain, order: () => chain, ilike: () => chain,
      maybeSingle: () => chain, single: () => chain,
      update: (rows: any) => { writes.push({ table, op: 'update', rows }); result = { data: null, error: null }; return chain; },
      insert: (rows: any) => { writes.push({ table, op: 'insert', rows }); result = { data: null, error: null }; return chain; },
      upsert: (rows: any[]) => { writes.push({ table, op: 'upsert', rows }); result = { data: rows.map((_, i) => ({ id: String(i) })), error: null }; return chain; },
      then: (ok: any, ko: any) => Promise.resolve(result).then(ok, ko),
    };
    return chain;
  };
  return { sb: { from } as any, writes };
}

const mapsItem = (o: any) => ({ categoryName: 'Peluquería', categories: ['Peluquería'], city: 'Benalmádena', postalCode: '29630', location: { lat: 36.6, lng: -4.5 }, totalScore: 4.6, reviewsCount: 80, url: `https://maps.google.com/?cid=${o.placeId}`, ...o });

describe('búsqueda completa de una campaña (Apify simulado, sin IA)', () => {
  const campaign = { id: 'c1', name: 'Prueba', product: 'Agenda', sectors: ['peluquería'], zone: 'Benalmádena', max_leads: 10, min_score: 50, max_cost_usd: 3, requirements: { cita_previa: true, telefono: true, excluir_cadenas: true }, signals: '', exclusions: '', success_case: '' };
  const items = [
    mapsItem({ placeId: 'ok1', title: 'Peluquería Marta', phoneUnformatted: '+34612000001', website: 'https://peluqueriamarta.es', reviews: [{ text: 'Nunca cogen el teléfono', stars: 2 }] }),
    mapsItem({ placeId: 'ok1', title: 'Peluquería Marta', phoneUnformatted: '+34612000001', website: 'https://peluqueriamarta.es' }),          // repetido
    mapsItem({ placeId: 'ok2', title: 'Barbería Paco', phoneUnformatted: '+34952000002', website: 'https://www.facebook.com/barberiapaco' }),
    mapsItem({ placeId: 'sintel', title: 'Estética Luna' }),                                                                                // sin teléfono
    mapsItem({ placeId: 'ferr', title: 'Ferretería Sol', categoryName: 'Ferretería', categories: ['Ferretería'], phoneUnformatted: '+34952000004' }), // no trabaja con cita
    mapsItem({ placeId: 'cli', title: 'Peluquería Cliente', phoneUnformatted: '+34612000005' }),                                            // ya es cliente
    mapsItem({ placeId: 'supr', title: 'Peluquería No Quiere', phoneUnformatted: '+34612000006' }),                                         // no molestar
    mapsItem({ placeId: 'ya', title: 'Peluquería Guardada', phoneUnformatted: '+34612000007' }),                                            // ya guardada
    mapsItem({ placeId: 'cerr', title: 'Peluquería Cerrada', phoneUnformatted: '+34612000008', permanentlyClosed: true }),
    mapsItem({ placeId: 'ch1', title: 'Rizos Benalmádena', phoneUnformatted: '+34612000011' }),
    mapsItem({ placeId: 'ch2', title: 'Rizos - Arroyo', phoneUnformatted: '+34612000012' }),
    mapsItem({ placeId: 'ch3', title: 'Peluquería Rizos', phoneUnformatted: '+34612000013' }),
  ];

  it('guarda solo los que encajan, con evidencia, sin repetir y sin molestar a quien no se debe', async () => {
    const { sb, writes } = fakeDb({
      prospect_leads: [{ place_id: 'ya', phone_e164: '+34612000007', domain: '' }],
      prospect_suppression: [{ place_id: 'supr', reason: 'no_interesado' }],
      clients: [{ email: 'x@y.es', phone: '612 000 005', phone_whatsapp: null, website: null }],
    });
    const calls: any[] = [];
    const apify = { run: jest.fn(async (actor: string, input: any, o: any) => {
      calls.push({ actor, input, o });
      if (actor === ACTOR_MAPS) return { items, costUsd: 0.4, status: 'SUCCEEDED', runId: 'r1' };
      return { items: [{ domain: 'peluqueriamarta.es', emails: ['hola@peluqueriamarta.es', 'foto@2x.png'], whatsapps: ['https://wa.me/34612000001'] }], costUsd: 0.1, status: 'SUCCEEDED', runId: 'r2' };
    }) };
    delete process.env.OPENAI_API_KEY;
    const svc = new ProspectingService(sb, {} as any, {} as any, {} as any);
    const stats = await svc.run('t1', campaign, apify as any);

    const saved = writes.find(w => w.op === 'upsert')!.rows as any[];
    expect(saved.map(r => r.place_id).sort()).toEqual(['ok1', 'ok2']);
    const marta = saved.find(r => r.place_id === 'ok1');
    expect(marta.whatsapp_status).toBe('confirmado');
    expect(marta.emails).toEqual(['hola@peluqueriamarta.es']);
    expect(marta.evidence.map((e: any) => e.signal)).toEqual(expect.arrayContaining(['cita_previa', 'whatsapp', 'no_cogen_telefono', 'volumen', 'email']));
    expect(marta.stage).toBe('nuevo');
    expect(marta.score).toBeGreaterThan(saved.find(r => r.place_id === 'ok2').score);
    expect(saved.find(r => r.place_id === 'ok2').whatsapp_status).toBe('no_detectado');

    expect(stats).toMatchObject({ found: 12, repeated: 1, already: 1, saved: 2, ai_scored: 0, without_email: 1 });
    const why = Object.fromEntries(stats.discards.map((d: any) => [d.reason, d.n]));
    expect(why['Ya es cliente']).toBe(1);
    expect(why['Está en la lista de no molestar']).toBe(1);
    expect(why['No publica teléfono']).toBe(1);
    expect(why['No consta que trabaje con cita previa']).toBe(1);
    expect(why['Google lo marca como cerrado']).toBe(1);
    expect(why['Parece una cadena o franquicia (varios locales con la misma marca)']).toBe(3);

    // Solo se lee la web propia (no Facebook) y nunca se pasa del tope de gasto.
    const web = calls.find(c => c.actor === ACTOR_CONTACTS);
    expect(web.input.startUrls).toEqual([{ url: 'https://peluqueriamarta.es' }]);
    expect(calls[0].o.maxUsd).toBeCloseTo(2.25);   // tres cuartos del tope para Google Maps
    expect(web.o.maxUsd).toBeCloseTo(2.6);          // y para las webs, solo lo que queda tras lo gastado de verdad
    const done = writes.filter(w => w.table === 'prospect_campaigns' && w.op === 'update').pop()!.rows;
    expect(done).toMatchObject({ status: 'lista', cost_usd: 0.5 });

    // «Buscar más» en la misma búsqueda: lo ya gastado no se pierde, se suma; y cada ejecución de Apify se apunta en costes.
    const paid: any[] = [];
    setSearchCostSink(e => paid.push(e));
    const again = fakeDb({ prospect_leads: [], prospect_suppression: [], clients: [] });
    await new ProspectingService(again.sb, {} as any, {} as any, {} as any).run('t1', { ...campaign, cost_usd: 0.5 }, apify as any);
    setSearchCostSink(null);
    expect(again.writes.filter(w => w.table === 'prospect_campaigns').pop()!.rows).toMatchObject({ cost_usd: 1 });
    expect(paid).toEqual([{ tenantId: 't1', searchId: 'c1', runId: 'r1', usd: 0.4 }, { tenantId: 't1', searchId: 'c1', runId: 'r2', usd: 0.1 }]);
  });

  it('si la lectura de webs falla, la búsqueda termina igual (salvo que el correo sea obligatorio)', async () => {
    const mk = () => ({ run: jest.fn(async (actor: string) => { if (actor === ACTOR_MAPS) return { items, costUsd: 0.4, status: 'SUCCEEDED', runId: 'r1' }; throw new Error('Apify: caído'); }) });
    const a = fakeDb({});
    const stats = await new ProspectingService(a.sb, {} as any, {} as any, {} as any).run('t1', campaign, mk() as any);
    expect(stats.saved).toBeGreaterThan(0);
    const b = fakeDb({});
    await expect(new ProspectingService(b.sb, {} as any, {} as any, {} as any).run('t1', { ...campaign, requirements: { email: true } }, mk() as any)).rejects.toThrow('caído');
  });
});
