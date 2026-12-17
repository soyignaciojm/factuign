import axios from 'axios';

const API = 'https://api.apify.com/v2';
/** Buscador de Google Maps y extractor de contactos de una web (identificadores comprobados en Apify el 17-dic-2026). */
export const ACTOR_MAPS = 'compass~crawler-google-places';
export const ACTOR_CONTACTS = 'vdrmota~contact-info-scraper';

export interface ApifyRun { items: any[]; costUsd: number; status: string; runId: string }

/**
 * Cliente mínimo de Apify: lanza un actor con un tope de gasto, espera a que termine y devuelve sus resultados
 * y lo que ha costado. La clave nunca sale en los mensajes de error.
 */
export class ApifyClient {
  constructor(private readonly token: string, private readonly http = axios) {}

  private headers() { return { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' }; }
  private fail(e: any): never {
    const msg = String(e?.response?.data?.error?.message ?? e?.message ?? 'error').split(this.token).join('…').slice(0, 300);
    throw new Error(`Apify: ${msg}`);
  }

  /** Comprueba la clave. Devuelve el nombre de la cuenta. */
  async whoAmI(): Promise<string> {
    try {
      const r = await this.http.get(`${API}/users/me`, { headers: this.headers(), timeout: 15000 });
      return String(r.data?.data?.username ?? r.data?.data?.email ?? 'cuenta de Apify');
    } catch (e) { this.fail(e); }
  }

  /**
   * Ejecuta un actor. `maxUsd` es el máximo que Apify puede cobrar por esta ejecución (lo corta él);
   * `maxMinutes`, lo que esperamos antes de darla por perdida (y pedir que se pare).
   */
  async run(actor: string, input: unknown, o: { maxUsd: number; maxMinutes?: number }): Promise<ApifyRun> {
    const maxMinutes = o.maxMinutes ?? 12;
    let run: any;
    try {
      const r = await this.http.post(`${API}/acts/${actor}/runs`, input, {
        headers: this.headers(), timeout: 30000,
        params: { maxTotalChargeUsd: Math.max(0.05, Math.round(o.maxUsd * 100) / 100), timeout: maxMinutes * 60 },
      });
      run = r.data?.data;
    } catch (e) { this.fail(e); }
    if (!run?.id) throw new Error('Apify: no ha devuelto la ejecución');

    const until = Date.now() + (maxMinutes + 1) * 60_000;
    while (!['SUCCEEDED', 'FAILED', 'TIMED-OUT', 'ABORTED'].includes(run.status)) {
      if (Date.now() > until) {
        await this.http.post(`${API}/actor-runs/${run.id}/abort`, null, { headers: this.headers(), timeout: 15000 }).catch(() => undefined);
        throw new Error('Apify: la búsqueda ha tardado demasiado y se ha parado');
      }
      try {
        const r = await this.http.get(`${API}/actor-runs/${run.id}`, { headers: this.headers(), params: { waitForFinish: 30 }, timeout: 45000 });
        run = r.data?.data ?? run;
      } catch (e: any) {
        // Un corte pasajero al consultar no invalida la ejecución: se vuelve a preguntar.
        if (Number(e?.response?.status) === 401) this.fail(e);
        await new Promise(r => setTimeout(r, 3000));
      }
    }
    if (run.status === 'FAILED' || run.status === 'ABORTED') throw new Error(`Apify: la búsqueda no ha terminado bien (${run.status})`);

    let items: any[] = [];
    try {
      const r = await this.http.get(`${API}/datasets/${run.defaultDatasetId}/items`, { headers: this.headers(), params: { clean: true, format: 'json', limit: 2000 }, timeout: 60000 });
      items = Array.isArray(r.data) ? r.data : [];
    } catch (e) { this.fail(e); }

    // El coste definitivo tarda unos segundos en fijarse tras terminar.
    let costUsd = Number(run.usageTotalUsd) || 0;
    try {
      await new Promise(r => setTimeout(r, 8000));
      const r = await this.http.get(`${API}/actor-runs/${run.id}`, { headers: this.headers(), timeout: 15000 });
      costUsd = Number(r.data?.data?.usageTotalUsd) || costUsd;
    } catch { /* se queda con el coste preliminar */ }
    return { items, costUsd: Math.round(costUsd * 10000) / 10000, status: run.status, runId: run.id };
  }
}
