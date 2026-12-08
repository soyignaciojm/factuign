import { GoogleCalendarService } from '../google-calendar.service';

/** La hora de una cita llega en un botón: solo vale si es un hueco que el negocio ofrece. */
describe('GoogleCalendarService.isOfferedSlot', () => {
  const availability = { timezone: 'Europe/Madrid', slot_minutes: 30, hours: { mon: ['09:00', '18:00'], tue: ['09:00', '18:00'], wed: ['09:00', '18:00'], thu: ['09:00', '18:00'], fri: ['09:00', '18:00'] } };
  const sb: any = { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { agent_availability: availability, google_calendar_id: 'primary' } }) }) }) }) };
  let svc: GoogleCalendarService;
  let busy: { start: Date; end: Date }[];
  beforeEach(() => {
    busy = [];
    svc = new GoogleCalendarService(sb, {} as any);
    jest.spyOn(svc, 'getFreeBusy').mockImplementation(async () => busy as any);
  });

  /** Próximo día laborable (o festivo) a las HH:MM de Madrid, con al menos dos días de margen. */
  const next = (weekday: number, hh: number, mm = 0) => {
    const d = new Date(Date.now() + 2 * 86_400_000);
    while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
    const ymd = d.toISOString().slice(0, 10);
    // Se busca el instante cuyo reloj en Madrid marca esa hora (el desfase es de 1 o 2 horas).
    for (const off of [1, 2]) {
      const t = new Date(`${ymd}T${String(hh - off).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`);
      const shown = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(t);
      if (shown === `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`) return t;
    }
    throw new Error('sin hora');
  };

  it('acepta un hueco dentro del horario, futuro y libre', async () => {
    expect(await svc.isOfferedSlot('t1', next(3, 10))).toBe(true);
  });
  it('rechaza fuera de horario, en fin de semana, en el pasado o a deshora', async () => {
    expect(await svc.isOfferedSlot('t1', next(3, 23))).toBe(false);
    expect(await svc.isOfferedSlot('t1', next(0, 10))).toBe(false);
    expect(await svc.isOfferedSlot('t1', new Date(Date.now() - 3_600_000))).toBe(false);
    expect(await svc.isOfferedSlot('t1', next(3, 10, 7))).toBe(false);
    expect(await svc.isOfferedSlot('t1', new Date('no es fecha'))).toBe(false);
  });
  it('rechaza un hueco ocupado en la agenda', async () => {
    const start = next(3, 10);
    busy = [{ start, end: new Date(start.getTime() + 30 * 60_000) }];
    expect(await svc.isOfferedSlot('t1', start)).toBe(false);
  });
});
