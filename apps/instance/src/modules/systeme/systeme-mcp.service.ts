import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

/**
 * Cliente del servidor MCP oficial de Systeme.io (https://mcp.systeme.io/mcp).
 * Autenticación con «MCP key» (Systeme.io → Ajustes → MCP & API keys → MCP keys), enviada como ?mcpKey=.
 * Transporte Streamable HTTP: cada operación abre sesión (initialize) y llama a la herramienta.
 */
@Injectable()
export class SystemeMcpService {
  private readonly logger = new Logger(SystemeMcpService.name);
  private readonly ENDPOINT = 'https://mcp.systeme.io/mcp';

  constructor(private readonly config: ConfigService) {}

  private key(override?: string): string {
    return override || process.env.SYSTEME_IO_MCP_KEY || this.config.get<string>('SYSTEME_IO_MCP_KEY') || '';
  }

  get configured(): boolean { return !!this.key(); }

  get leadTag(): string {
    return (process.env.SYSTEME_IO_LEAD_TAG ?? this.config.get<string>('SYSTEME_IO_LEAD_TAG') ?? '').trim();
  }

  /** La respuesta puede llegar como JSON o como flujo SSE (`data: {...}`). */
  private parse(body: unknown): any {
    if (body && typeof body === 'object') return body;
    const text = String(body ?? '');
    const lines = text.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).filter(Boolean);
    for (const l of lines.reverse()) {
      try { const j = JSON.parse(l); if (j && (j.result !== undefined || j.error !== undefined)) return j; } catch { /* siguiente */ }
    }
    try { return JSON.parse(text); } catch { return null; }
  }

  private async rpc(key: string, method: string, params: unknown, sessionId?: string, notification = false) {
    const res = await axios.post(
      this.ENDPOINT,
      notification ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: Date.now(), method, params },
      {
        params: { mcpKey: key },
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
        },
        timeout: 20000,
        responseType: 'text',
        transformResponse: [d => d],
        validateStatus: s => s < 500,
      },
    );
    if (res.status === 401 || res.status === 403) throw new Error('Systeme.io ha rechazado la MCP key (caducada o incorrecta)');
    if (res.status >= 400) throw new Error(`Systeme.io MCP respondió ${res.status}`);
    if (notification) return { session: sessionId, data: null };
    const data = this.parse(res.data);
    if (data?.error) throw new Error(data.error.message ?? 'Error del servidor MCP de Systeme.io');
    return { session: (res.headers['mcp-session-id'] as string | undefined) ?? sessionId, data: data?.result };
  }

  private async open(key: string): Promise<string | undefined> {
    const init = await this.rpc(key, 'initialize', {
      protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'factuign', version: '1.0' },
    });
    await this.rpc(key, 'notifications/initialized', {}, init.session, true).catch(() => undefined);
    return init.session;
  }

  /** Llama a una herramienta y devuelve su resultado ya interpretado (JSON si lo es). */
  private async tool(key: string, session: string | undefined, name: string, args: Record<string, unknown>): Promise<any> {
    const { data } = await this.rpc(key, 'tools/call', { name, arguments: args }, session);
    const text = (data?.content ?? []).filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('\n');
    if (data?.isError) throw new Error(text.slice(0, 300) || `La herramienta ${name} ha fallado`);
    if (data?.structuredContent) return data.structuredContent;
    try { return JSON.parse(text); } catch { return text; }
  }

  private items(result: any): any[] {
    if (Array.isArray(result)) return result;
    return result?.items ?? result?.data ?? result?.results ?? [];
  }

  /** Prueba de conexión: abre sesión y cuenta las herramientas disponibles. */
  async test(keyOverride?: string): Promise<{ ok: boolean; tools?: number; error?: string }> {
    const key = this.key(keyOverride);
    if (!key) return { ok: false, error: 'No hay MCP key configurada. Guárdala primero.' };
    try {
      const session = await this.open(key);
      const { data } = await this.rpc(key, 'tools/list', {}, session);
      return { ok: true, tools: (data?.tools ?? []).length };
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  }

  /**
   * Da de alta (o reutiliza) el contacto en Systeme.io y le pone la etiqueta configurada.
   * No lanza: devuelve el motivo si algo falla, para no romper el flujo que lo llama.
   */
  async pushContact(c: { name?: string; email: string; phone?: string; tags?: string[]; noLeadTag?: boolean }): Promise<{ ok: boolean; contactId?: number; created?: boolean; missingTags?: string[]; error?: string }> {
    const key = this.key();
    if (!key) return { ok: false, error: 'sin MCP key' };
    if (!c.email) return { ok: false, error: 'sin email' };
    try {
      const session = await this.open(key);

      const found = this.items(await this.tool(key, session, 'get_contacts', { data: { email: c.email, limit: 10 } }));
      let contactId: number | undefined = found[0]?.id;
      const created = !contactId;

      if (!contactId) {
        const [first, ...rest] = (c.name ?? '').trim().split(/\s+/);
        const fields = [
          first ? { slug: 'first_name', value: first } : null,
          rest.length ? { slug: 'surname', value: rest.join(' ') } : null,
          c.phone ? { slug: 'phone_number', value: c.phone } : null,
        ].filter(Boolean);
        const res = await this.tool(key, session, 'create_contact', { data: { email: c.email, locale: 'es', fields } });
        contactId = res?.id ?? res?.contact?.id;
      }
      if (!contactId) return { ok: false, error: 'Systeme.io no devolvió el id del contacto' };

      // Etiqueta general (Ajustes) + etiqueta del pipeline asignado.
      const wanted = [...new Set([c.noLeadTag ? '' : this.leadTag, ...(c.tags ?? [])].map(t => (t ?? '').trim()).filter(Boolean))];
      const missingTags: string[] = [];
      for (const tagName of wanted) {
        try {
          const tags = this.items(await this.tool(key, session, 'get_tags', { data: { query: tagName, limit: 100 } }));
          let tagId: number | undefined = tags.find((t: any) => String(t.name).toLowerCase() === tagName.toLowerCase())?.id;
          if (!tagId) {
            const t = await this.tool(key, session, 'create_tag', { data: { name: tagName.slice(0, 64) } });
            tagId = t?.id ?? t?.tag?.id;
          }
          if (!tagId) throw new Error('sin id de etiqueta');
          await this.tool(key, session, 'assign_contact_tag', { contactId, tagId });
        } catch (e: any) {
          // Si ya la tenía, Systeme.io responde con error: no es un fallo del alta.
          if (!/already|ya /i.test(e.message)) missingTags.push(tagName);
          this.logger.warn(`Systeme.io: etiqueta «${tagName}» no asignada (${e.message})`);
        }
      }

      this.logger.log(`Systeme.io MCP: contacto ${created ? 'creado' : 'ya existente'} #${contactId}`);
      return { ok: true, contactId, created, missingTags };
    } catch (e: any) {
      this.logger.error(`Systeme.io MCP: ${e.message}`);
      return { ok: false, error: e.message };
    }
  }

  /* ── Cursos: lista y acceso automático ───────────────────────── */

  /** Cursos de la escuela de Systeme.io (para elegir el de una formación online). */
  async listCourses(): Promise<{ id: number; name: string; active: boolean; url: string }[]> {
    const key = this.key();
    if (!key) throw new Error('No hay MCP key de Systeme.io configurada (Ajustes → Integraciones).');
    const session = await this.open(key);
    const out: { id: number; name: string; active: boolean; url: string }[] = [];
    let startingAfter: number | undefined;
    for (let page = 0; page < 10; page++) {
      const res = await this.tool(key, session, 'get_courses', { data: { limit: 100, order: 'desc', ...(startingAfter ? { startingAfter } : {}) } });
      const items = this.items(res);
      for (const c of items) out.push({
        id: Number(c.id), name: String(c.name ?? `Curso ${c.id}`), active: c.active !== false,
        // Dirección pública del curso en la escuela: https://<dominio>/school/course/<ruta>
        url: c.domainName && c.path ? `https://${c.domainName}/school/course/${c.path}` : '',
      });
      if (!res?.hasMore || !items.length) break;
      startingAfter = Number(items[items.length - 1].id);
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  /** Etiqueta que da acceso a un curso: al ponérsela a un contacto, una regla de Systeme.io lo matricula. */
  courseTagName(courseId: number): string { return `factuign-acceso-curso-${courseId}`; }

  private async ensureCourseTagAndRule(key: string, session: string | undefined, courseId: number): Promise<number> {
    const tagName = this.courseTagName(courseId);
    const tags = this.items(await this.tool(key, session, 'get_tags', { data: { query: tagName, limit: 100 } }));
    let tagId: number | undefined = tags.find((t: any) => String(t.name).toLowerCase() === tagName)?.id;
    if (!tagId) {
      const t = await this.tool(key, session, 'create_tag', { data: { name: tagName } });
      tagId = t?.id ?? t?.tag?.id;
    }
    if (!tagId) throw new Error('Systeme.io no devolvió el id de la etiqueta de acceso');
    const rules = this.items(await this.tool(key, session, 'get_automation_rules', { data: { triggerType: 'tag_added', triggerTagId: tagId, limit: 10 } }));
    if (!rules.length) {
      await this.tool(key, session, 'create_automation_rule', { data: {
        triggers: [{ type: 'tag_added', details: { tagId } }],
        actions: [{ type: 'enroll_in_course', details: { courseId, courseAccessType: 'full_access' } }],
      } });
      this.logger.log(`Systeme.io: creada la regla «etiqueta ${tagName} → acceso al curso ${courseId}»`);
    }
    return tagId;
  }

  /** Deja preparada en Systeme.io la etiqueta y la regla que dan acceso al curso. */
  async prepareCourseAccess(courseId: number): Promise<{ ok: boolean; tag?: string; error?: string }> {
    const key = this.key();
    if (!key) return { ok: false, error: 'sin MCP key' };
    try {
      const session = await this.open(key);
      await this.ensureCourseTagAndRule(key, session, courseId);
      return { ok: true, tag: this.courseTagName(courseId) };
    } catch (e: any) {
      this.logger.error(`Systeme.io prepareCourseAccess: ${e.message}`);
      return { ok: false, error: e.message };
    }
  }

  /** Da acceso a un curso: crea el contacto si no existe y le pone la etiqueta que lo matricula. */
  async grantCourseAccess(c: { name?: string; email: string; phone?: string }, courseId: number): Promise<{ ok: boolean; error?: string }> {
    const key = this.key();
    if (!key) return { ok: false, error: 'sin MCP key' };
    if (!c.email) return { ok: false, error: 'el cliente no tiene email' };
    try {
      const session = await this.open(key);
      const tagId = await this.ensureCourseTagAndRule(key, session, courseId);
      const found = this.items(await this.tool(key, session, 'get_contacts', { data: { email: c.email, limit: 10 } }));
      let contactId: number | undefined = found[0]?.id;
      if (!contactId) {
        const [first, ...rest] = (c.name ?? '').trim().split(/\s+/);
        const fields = [
          first ? { slug: 'first_name', value: first } : null,
          rest.length ? { slug: 'surname', value: rest.join(' ') } : null,
          c.phone ? { slug: 'phone_number', value: c.phone } : null,
        ].filter(Boolean);
        const res = await this.tool(key, session, 'create_contact', { data: { email: c.email, locale: 'es', fields } });
        contactId = res?.id ?? res?.contact?.id;
      }
      if (!contactId) return { ok: false, error: 'Systeme.io no devolvió el id del contacto' };
      try { await this.tool(key, session, 'assign_contact_tag', { contactId, tagId }); }
      catch (e: any) { if (!/already|ya /i.test(e.message)) throw e; }
      this.logger.log(`Systeme.io: acceso al curso ${courseId} para el contacto #${contactId}`);
      return { ok: true };
    } catch (e: any) {
      this.logger.error(`Systeme.io grantCourseAccess: ${e.message}`);
      return { ok: false, error: e.message };
    }
  }
}
